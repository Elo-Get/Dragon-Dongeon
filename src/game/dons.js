// Dons : un passif unique tiré pour chaque personnage (rules.dons). Il oriente la façon de jouer
// (loup solitaire, vampire, berserk…) et grandit avec la « résonance » gagnée en terminant des salles
// et des boss : rang 1 à 10, sur des centaines d'heures. Une Pierre du destin permet d'en tirer un autre.
import { GameError } from './errors.js';
import { createRng, hashString } from './rng.js';

export function donDef(rules, id) {
  return rules.dons?.list.find((d) => d.id === id) ?? null;
}

/** Tire un don : d'abord la rareté (60 / 30 / 10), puis un don de cette rareté (différent de `exclude`). */
export function rollDon(rules, rng, exclude = null) {
  const D = rules.dons;
  const weights = Object.fromEntries(Object.entries(D.rarityWeights).filter(([r]) => D.list.some((d) => d.rarity === r && d.id !== exclude)));
  const rarity = rng.weighted(weights);
  return rng.pick(D.list.filter((d) => d.rarity === rarity && d.id !== exclude)).id;
}

/** Don de départ, déterministe pour un compte et une classe (aucun hasard caché côté serveur). */
export function initialDon(rules, seedStr) {
  return { id: rollDon(rules, createRng(hashString(`don:${seedStr}`))), res: 0 };
}

/** Don normalisé (ancien personnage sans don : tirage déterministe). */
export function normalizeDon(rules, don, seedStr) {
  if (!rules.dons) return null;
  if (don && donDef(rules, don.id)) return { id: don.id, res: Math.max(0, Math.floor(don.res ?? 0)) };
  return initialDon(rules, seedStr);
}

/** Résonance cumulée nécessaire pour atteindre un rang : base × (rang − 1)^exposant. */
export function resonanceFor(rules, rank) {
  const R = rules.dons.resonance;
  return Math.round(R.base * (rank - 1) ** R.exponent);
}

export function donRank(rules, res = 0) {
  const max = rules.dons?.maxRank ?? 1;
  let r = 1;
  while (r < max && res >= resonanceFor(rules, r + 1)) r++;
  return r;
}

/** Bonus du don au rang atteint : +15 % de puissance par rang (les bonus entiers restent fixes). */
export function donMods(rules, don) {
  const def = don && donDef(rules, don.id);
  if (!def) return {};
  const k = 1 + (rules.dons.perRank ?? 0) * (donRank(rules, don.res) - 1);
  const flat = new Set(rules.mods?.flat ?? []);
  return Object.fromEntries(Object.entries(def.mods).map(([key, v]) => [key, flat.has(key) || v < 0 ? v : Math.round(v * k * 1000) / 1000]));
}

/** Vue publique : définition, rang, progression vers le rang suivant. */
export function donView(rules, don) {
  const def = donDef(rules, don?.id);
  if (!def) return null;
  const rank = donRank(rules, don.res);
  const max = rules.dons.maxRank;
  return {
    ...def, res: don.res, rank, maxRank: max,
    from: resonanceFor(rules, rank), next: rank < max ? resonanceFor(rules, rank + 1) : null,
    mods: donMods(rules, don),
  };
}

/** Nouveau tirage avec une Pierre du destin (toujours un don différent ; la résonance est conservée). */
export function rerollDon(rules, don, rng) {
  if (!rules.dons) throw new GameError('NO_DONS', 'Dons indisponibles');
  return { id: rollDon(rules, rng, don?.id), res: don?.res ?? 0 };
}
