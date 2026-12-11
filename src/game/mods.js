// Bonus passifs (« singularité » du personnage) : voies d'évolution, effets des objets rares, reliques
// et bénédictions trouvées pendant la partie. Tous s'additionnent puis sont plafonnés (rules.mods.caps).
import { GameError } from './errors.js';
import { evolutionTier } from './skills.js';
import { playerStats } from './stats.js';
import { masteryMods, enchantMods } from './progression.js';

export const MOD_KEYS = ['atk', 'hp', 'def', 'speed', 'cdr', 'crit', 'critDmg', 'lifesteal', 'regen', 'thorns', 'onKillHeal', 'burn',
  'execute', 'atkSpeed', 'dodge', 'bossDmg', 'gold', 'xp', 'summon', 'summonDmg', 'shieldOnRoom', 'uniqueDrop'];

export const EQUIP_TYPES = ['weapon', 'armor', 'relic'];

export function addMods(target, mods) {
  for (const [k, v] of Object.entries(mods ?? {})) target[k] = Math.round(((target[k] ?? 0) + v) * 1000) / 1000;
  return target;
}

export function capMods(mods, rules) {
  const caps = rules.mods?.caps ?? {};
  const out = { ...mods };
  for (const [k, cap] of Object.entries(caps)) if (out[k] > cap) out[k] = cap;
  return out;
}

/** Voies normalisées : [voie de l'Éveil, voie de l'Ascension], null si non choisie. */
export function normalizePaths(classDef, paths) {
  return [0, 1].map((i) => {
    const id = paths?.[i];
    return classDef.paths?.[i]?.some((p) => p.id === id) ? id : null;
  });
}

export function pathDef(classDef, tierIndex, id) {
  return classDef.paths?.[tierIndex]?.find((p) => p.id === id) ?? null;
}

/** Voies effectivement actives : seulement celles des paliers atteints. */
export function activePaths(classDef, paths, level, rules) {
  const tier = evolutionTier(level, rules);
  return normalizePaths(classDef, paths).map((id, i) => (i < tier ? id : null));
}

/** Nombre de choix de voie en attente (palier atteint, voie non choisie). */
export function pendingPathChoices(classDef, paths, level, rules) {
  const tier = evolutionTier(level, rules);
  return normalizePaths(classDef, paths).filter((id, i) => i < tier && !id).length;
}

/** Choisit (ou change) une voie ; le premier choix d'un palier est gratuit, les suivants coûtent de l'or. */
export function choosePath(classDef, paths, tierIndex, id, level, rules) {
  if (![0, 1].includes(tierIndex)) throw new GameError('BAD_PATH', 'Palier d\'évolution invalide');
  if (evolutionTier(level, rules) <= tierIndex) {
    throw new GameError('PATH_LOCKED', `Voie disponible au niveau ${rules.progression.evolutionLevels[tierIndex]}`, 409);
  }
  if (!pathDef(classDef, tierIndex, id)) throw new GameError('BAD_PATH', 'Voie inconnue pour cette classe');
  const out = normalizePaths(classDef, paths);
  out[tierIndex] = id;
  return out;
}

/** Bonus permanents d'un personnage : voies actives + effets de l'équipement (arme, armure, relique). */
export function characterMods(data, cls, level, equipment = {}, paths = []) {
  const classDef = data.classes[cls];
  const mods = {};
  activePaths(classDef, paths, level, data.rules).forEach((id, i) => { if (id) addMods(mods, pathDef(classDef, i, id).mods); });
  for (const type of EQUIP_TYPES) {
    const it = equipment[type] ? data.itemsById.get(equipment[type]) : null;
    if (it?.mods) addMods(mods, it.mods);
  }
  return mods;
}

/**
 * Statistiques complètes : base de classe + équipement, puis bonus en pourcentage (PV, attaque, défense),
 * vitesse de la classe et bonus passifs plafonnés.
 * prog = { mastery, enchant } : maîtrise (au-delà du niveau 20) et enchantement des emplacements.
 */
export function effectiveStats(data, cls, level, equipment = {}, paths = [], extra = [], prog = {}) {
  const base = playerStats(data, cls, level, equipment);
  const raw = characterMods(data, cls, level, equipment, paths);
  for (const m of extra) addMods(raw, m);
  if (prog.mastery) addMods(raw, masteryMods(data.rules, prog.mastery));
  if (prog.enchant) addMods(raw, enchantMods(data.rules, prog.enchant));
  const mods = capMods(raw, data.rules);
  return {
    maxHp: Math.round(base.maxHp * (1 + (mods.hp ?? 0))),
    attack: Math.round(base.attack * (1 + (mods.atk ?? 0)) * 10) / 10,
    defense: Math.round(base.defense * (1 + (mods.def ?? 0)) * 10) / 10,
    speed: Math.round((data.classes[cls].speed ?? data.rules.player.speed) * (1 + (mods.speed ?? 0)) * 100) / 100,
    mods,
  };
}
