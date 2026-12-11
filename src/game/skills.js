// Sorts à rangs (façon MOBA) : 1 point de compétence par niveau de personnage.
// - sorts de base (q, w, e) : 5 rangs, rang maximal = arrondi supérieur de niveau ÷ 2 ;
// - ultime (r) : 3 rangs, débloqués aux niveaux 6, 11 et 16.
// Chaque rang augmente la puissance et réduit le temps de recharge (valeurs en tableau dans classes.json).
import { GameError } from './errors.js';

export const SLOTS = ['q', 'w', 'e', 'r'];

export function emptyRanks() {
  return { q: 0, w: 0, e: 0, r: 0 };
}

/** Rangs normalisés (document ancien ou incomplet). */
export function normalizeRanks(ranks) {
  const out = emptyRanks();
  for (const s of SLOTS) out[s] = Math.max(0, Math.floor(ranks?.[s] ?? 0));
  return out;
}

/** Rangs d'un personnage ; un personnage antérieur aux sorts à rangs commence avec le rang 1 en q. */
export function characterRanks(ch) {
  return ch?.skillRanks ? normalizeRanks(ch.skillRanks) : { ...emptyRanks(), q: 1 };
}

export function spentPoints(ranks) {
  return SLOTS.reduce((s, k) => s + (ranks?.[k] ?? 0), 0);
}

export function pointsAvailable(ranks, level) {
  return Math.max(0, level - spentPoints(ranks));
}

export function skillBySlot(classDef, slot) {
  return classDef.skills.find((s) => s.slot === slot);
}

/** Valeur d'un paramètre au rang donné : les tableaux sont indexés par rang (1 = premier élément). */
export function skillValue(skill, key, rank) {
  const v = skill[key];
  if (!Array.isArray(v)) return v;
  return v[Math.min(v.length, Math.max(1, rank)) - 1];
}

/** Rang maximal autorisé pour un emplacement à ce niveau. */
export function maxRankAt(skill, level, rules) {
  if (skill.slot === 'r') {
    const lv = rules.progression.ultimateLevels;
    return Math.min(skill.maxRank, lv.filter((l) => level >= l).length);
  }
  return Math.min(skill.maxRank, Math.ceil(level / 2));
}

export function canUpgrade(ranks, slot, level, classDef, rules) {
  const skill = skillBySlot(classDef, slot);
  if (!skill) return false;
  if (pointsAvailable(ranks, level) <= 0) return false;
  return (ranks[slot] ?? 0) < maxRankAt(skill, level, rules);
}

export function upgradeRanks(ranks, slot, level, classDef, rules) {
  const r = normalizeRanks(ranks);
  if (!SLOTS.includes(slot)) throw new GameError('BAD_SLOT', 'Sort inconnu');
  if (pointsAvailable(r, level) <= 0) throw new GameError('NO_POINTS', 'Aucun point de compétence disponible', 409);
  if (!canUpgrade(r, slot, level, classDef, rules)) {
    throw new GameError('RANK_LOCKED', slot === 'r'
      ? `Ultime : rang suivant au niveau ${rules.progression.ultimateLevels[r.r] ?? '—'}`
      : 'Rang maximal atteint pour ce niveau (niveau ÷ 2, arrondi supérieur)', 409);
  }
  r[slot]++;
  return r;
}

/**
 * Répartition automatique (bots, tests) : ultime dès que possible, puis q > e > w.
 */
export function autoRanks(level, classDef, rules, order = ['r', 'q', 'e', 'w']) {
  let r = emptyRanks();
  for (let lv = 1; lv <= level; lv++) {
    for (const slot of order) {
      if (canUpgrade(r, slot, lv, classDef, rules)) { r = upgradeRanks(r, slot, lv, classDef, rules); break; }
    }
  }
  return r;
}

/** Apparence : skin connu de la classe et débloqué au niveau du personnage. */
export function skinAllowed(classDef, skinId, level) {
  const s = classDef.skins?.find((k) => k.id === skinId);
  return !!s && level >= s.level;
}

export function defaultSkin(classDef) {
  return classDef.skins?.[0]?.id ?? null;
}

// ---------- Évolutions : aux niveaux 8 (Éveil) et 15 (Ascension), chaque sort devient une version supérieure.
const SCALED = ['multiplier', 'damageReduction', 'absorbRatio'];
const CAPS = { damageReduction: 0.6, absorbRatio: 0.7 };
const scale = (v, f, cap) => (Array.isArray(v) ? v.map((x) => scale(x, f, cap)) : Math.min(cap ?? Infinity, Math.round(v * f * 1000) / 1000));

/** Palier d'évolution du personnage : 0, 1 (Éveil) ou 2 (Ascension). */
export function evolutionTier(level, rules) {
  return (rules.progression.evolutionLevels ?? []).filter((l) => level >= l).length;
}

/** Sort effectif au niveau donné : paramètres remplacés, puissance augmentée, recharge réduite. */
export function resolveSkill(skill, level) {
  let out = { ...skill, tier: 0, baseName: skill.name };
  for (const ev of skill.evolutions ?? []) {
    if (level < ev.level) break;
    out = { ...out, ...(ev.set ?? {}), name: ev.name ?? out.name, icon: ev.icon ?? out.icon, desc: ev.desc ?? out.desc, tier: out.tier + 1 };
    if (ev.power) for (const k of SCALED) if (out[k] !== undefined) out[k] = scale(out[k], ev.power, CAPS[k]);
    if (ev.cdr) out.cooldown = scale(out.cooldown, ev.cdr);
  }
  delete out.evolutions;
  return out;
}

export function resolveSkills(classDef, level) {
  return classDef.skills.map((s) => resolveSkill(s, level));
}

/** Titre de classe selon le palier d'évolution (changement de classe aux niveaux 8 et 15). */
export function evolutionTitle(classDef, level, rules) {
  const t = classDef.titles ?? [classDef.name];
  return t[Math.min(t.length - 1, evolutionTier(level, rules))];
}

/**
 * Compétence d'arme : une arme principale ou secondaire d'une autre classe donne la
 * compétence du domaine de cette classe (emplacement « x »). Rang = rareté (unique : 5).
 */
export function weaponSkill(data, cls, equipment) {
  const A = data.rules.affinity;
  if (!A?.weaponSkills) return null;
  const order = data.items.rarityOrder ?? [];
  for (const type of ['weapon', 'offhand']) {
    const ref = equipment?.[type];
    const it = typeof ref === 'string' ? data.itemsById?.get(ref) : ref;
    if (!it || !it.class || it.class === cls) continue;
    const ws = A.weaponSkills[it.class];
    if (!ws) continue;
    const rank = it.unique ? 5 : Math.max(1, Math.min(5, order.indexOf(it.rarity) + 1));
    return { ...ws, tier: 0, baseName: ws.name, rank, itemId: it.id, domain: it.class };
  }
  return null;
}
