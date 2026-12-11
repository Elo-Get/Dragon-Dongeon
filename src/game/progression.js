// Progression à long terme (règles dans data/rules.json) :
// - paliers de donjon (tiers) : puissance des monstres et récompenses, débloqués en battant un boss ;
// - nombre de salles selon la taille du groupe (solo plus court, groupe plus long et plus dur) ;
// - maîtrise : 1 point par niveau au-delà du niveau 20, réparti dans des nœuds de bonus passifs ;
// - enchantement des emplacements d'équipement (+1 à +15) : bonus par niveau et paliers +5/+10/+15.
// Fonctions pures : le service les appelle puis écrit le document joueur.
import { GameError } from './errors.js';
import { addMods } from './mods.js';

export const ENCHANT_SLOTS = ['weapon', 'offhand', 'helmet', 'armor', 'legs', 'relic'];

// ------------------------------------------------------------------ paliers et groupe

/** Multiplicateurs d'un palier (1 = palier de base). */
export function tierScaling(rules, tier = 1) {
  const T = rules.tiers ?? {};
  const k = Math.max(1, Math.min(T.max ?? 1, Math.floor(tier) || 1)) - 1;
  return {
    hp: 1 + (T.hpPerTier ?? 0) * k,
    attack: 1 + (T.attackPerTier ?? 0) * k,
    reward: 1 + (T.rewardPerTier ?? 0) * k,
    loot: 1 + (T.lootPerTier ?? 0) * k,
  };
}

/** Niveau conseillé pour un palier (indicatif, affiché dans le salon). */
export function recommendedLevel(rules, tier) {
  const r = rules.tiers?.recommendedLevel ?? { base: 1, perTier: 2.5 };
  return Math.min(rules.progression.maxLevel, Math.round(r.base + r.perTier * (Math.max(1, tier) - 1)));
}

/** Palier maximal accessible à un compte (1 au départ, +1 par palier terminé). */
export function unlockedTier(doc, rules) {
  return Math.max(1, Math.min(rules.tiers?.max ?? 1, doc?.maxTier ?? 1));
}

/** Nombre de salles avant le boss selon la taille du groupe. */
export function roomsForParty(rules, nPlayers) {
  return rules.dungeon.roomsByParty?.[nPlayers] ?? rules.dungeon.rooms;
}

/** Bonus de groupe : plus de joueurs = plus d'élites, plus de monstres, meilleur butin et boss plus rares. */
export function partyScaling(rules, nPlayers) {
  const P = rules.party ?? {};
  const extra = Math.max(0, nPlayers - 1);
  return {
    elite: (P.eliteBonusPerPlayer ?? 0) * extra,
    count: 1 + (P.countPerPlayer ?? 0) * extra,
    loot: 1 + (P.lootPerPlayer ?? 0) * extra,
    bossRarity: 1 + (P.bossRarityPerPlayer ?? 0) * extra,
    mystery: (P.mysteryPerPlayer ?? 0) * extra,
  };
}

// ------------------------------------------------------------------ maîtrise

export function masteryPoints(rules, level) {
  const M = rules.mastery;
  if (!M) return 0;
  return Math.max(0, level - M.fromLevel) * (M.pointsPerLevel ?? 1);
}

export function normalizeMastery(rules, m) {
  const out = {};
  for (const n of rules.mastery?.nodes ?? []) {
    const v = Math.floor(m?.[n.id] ?? 0);
    if (v > 0) out[n.id] = Math.min(n.max, v);
  }
  return out;
}

export const masterySpent = (m) => Object.values(m ?? {}).reduce((s, v) => s + v, 0);

export function masteryMods(rules, m) {
  const mods = {};
  for (const n of rules.mastery?.nodes ?? []) {
    const r = m?.[n.id] ?? 0;
    if (r > 0) addMods(mods, Object.fromEntries(Object.entries(n.mods).map(([k, v]) => [k, v * r])));
  }
  return mods;
}

/** +1 rang dans un nœud de maîtrise (points = niveau − 20). */
export function upgradeMastery(rules, m0, nodeId, level) {
  const node = rules.mastery?.nodes.find((n) => n.id === nodeId);
  if (!node) throw new GameError('BAD_MASTERY', 'Nœud de maîtrise inconnu');
  const m = normalizeMastery(rules, m0);
  if (masterySpent(m) >= masteryPoints(rules, level)) {
    throw new GameError('NO_MASTERY_POINT', `Aucun point de maîtrise disponible (1 par niveau au-delà du niveau ${rules.mastery.fromLevel})`, 409);
  }
  if ((m[nodeId] ?? 0) >= node.max) throw new GameError('MASTERY_MAX', 'Ce nœud est au maximum', 409);
  return { ...m, [nodeId]: (m[nodeId] ?? 0) + 1 };
}

// ------------------------------------------------------------------ enchantement

export function normalizeEnchant(e) {
  return Object.fromEntries(ENCHANT_SLOTS.map((s) => [s, Math.max(0, Math.floor(e?.[s] ?? 0))]));
}

/** Bonus d'enchantement : par niveau, plus les paliers atteints (+5, +10, +15). */
export function enchantMods(rules, enchant) {
  const E = rules.enchant;
  const mods = {};
  if (!E) return mods;
  for (const slot of ENCHANT_SLOTS) {
    const lvl = Math.min(E.max, enchant?.[slot] ?? 0);
    if (!lvl) continue;
    addMods(mods, Object.fromEntries(Object.entries(E.perLevel[slot] ?? {}).map(([k, v]) => [k, v * lvl])));
    for (const [at, m] of Object.entries(E.milestones?.[slot] ?? {})) if (lvl >= Number(at)) addMods(mods, m);
  }
  return mods;
}

/** Coût du passage au niveau `next` (or et matériaux). */
export function enchantCost(rules, next) {
  const c = rules.enchant.cost;
  const cost = { gold: Math.round(c.goldBase * next ** c.goldExponent), 'eclat-braise': Math.ceil(next * c.braisePerLevel) };
  if (next >= c.stoneFrom) cost['pierre-eveil'] = next - c.stoneFrom + 1;
  if (next >= c.uniqueShardFrom) cost['eclat-unique'] = next - c.uniqueShardFrom + 1;
  return cost;
}

/** Chance de réussite : table des règles + bonus cumulé des échecs précédents (« pitié »). */
export function enchantChance(rules, next, fails = 0) {
  const E = rules.enchant;
  const base = E.chance[next - 1] ?? 0;
  return Math.min(1, base + (E.pityPerFail ?? 0) * fails);
}

// ------------------------------------------------------------------ sac de donjon

/** Capacité du sac de donjon : objets (équipements, reliques) que l'on peut rapporter d'une expédition. */
export function backpackCapacity(rules, level = 0, mods = {}) {
  const B = rules.backpack;
  if (!B) return Infinity;
  return B.base + B.perLevel * Math.min(B.maxLevel, Math.max(0, level)) + Math.floor(mods.backpack ?? 0);
}

/** Coût du passage au niveau de sac `next`. */
export function backpackCost(rules, next) {
  const c = rules.backpack.cost;
  const cost = { gold: Math.round(c.goldBase * next ** c.goldExponent), 'eclat-braise': Math.ceil(next * c.braisePerLevel) };
  if (next >= c.stoneFrom) cost['pierre-eveil'] = (next - c.stoneFrom + 1) * (c.stonePerLevel ?? 1);
  return cost;
}
