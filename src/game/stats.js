// Statistiques, progression et formule de combat (sections 2, 3 et 4 des règles).

/**
 * XP cumulée nécessaire pour atteindre le niveau n : 100 × (n − 1)² jusqu'au niveau 20,
 * puis + lateCoefficient × (n − 20)^lateExponent (progression longue jusqu'au niveau 60).
 */
export function xpForLevel(n, rules) {
  const P = rules?.progression ?? {};
  const coef = P.xpCoefficient ?? 100;
  const late = P.lateFrom ?? Infinity;
  if (n <= late) return coef * (n - 1) ** 2;
  return coef * (late - 1) ** 2 + Math.round((P.lateCoefficient ?? 4000) * (n - late) ** (P.lateExponent ?? 1.5));
}

export function levelForXp(xp, rules) {
  const max = rules.progression.maxLevel;
  let lvl = 1;
  while (lvl < max && xp >= xpForLevel(lvl + 1, rules)) lvl++;
  return lvl;
}

/** Statistiques de classe au niveau n : base + croissance × (n − 1), arrondi à l'entier inférieur. */
export function classStatsAtLevel(classDef, level) {
  const k = level - 1;
  return {
    pv: Math.floor(classDef.base.pv + classDef.growth.pv * k),
    attaque: Math.floor(classDef.base.attaque + classDef.growth.attaque * k),
    defense: Math.floor(classDef.base.defense + classDef.growth.defense * k),
  };
}

/** Statistiques effectives d'un joueur : classe + arme + armure. */
export function playerStats(data, cls, level, equipment = {}) {
  const base = classStatsAtLevel(data.classes[cls], level);
  // changement de classe (niveaux 8 et 15) : bonus de PV et d'attaque de base
  const tier = (data.rules.progression.evolutionLevels ?? []).filter((l) => level >= l).length;
  const bonus0 = data.rules.progression.evolutionStatBonus?.[tier] ?? 0;
  if (bonus0) { base.pv = Math.floor(base.pv * (1 + bonus0)); base.attaque = Math.floor(base.attaque * (1 + bonus0)); }
  const weapon = equipment.weapon ? data.itemsById.get(equipment.weapon) : null;
  const armor = equipment.armor ? data.itemsById.get(equipment.armor) : null;
  const bonus = (it, key) => (it?.bonus?.[key] ?? 0);
  return {
    maxHp: base.pv + bonus(armor, 'pv'),
    attack: base.attaque + bonus(weapon, 'attaque') + bonus(armor, 'attaque'),
    defense: base.defense + bonus(armor, 'defense'),
  };
}

/**
 * dégâts = max(1, arrondi(attaque × multiplicateur × 100 ÷ (100 + 5 × défense)))
 * `globalMult` porte le paramètre d'équilibrage multiplicateurDegats (dégâts des joueurs).
 */
export function computeDamage(attack, multiplier, defense, rules, globalMult = 1) {
  const f = rules?.combat?.defenseFactor ?? 5;
  const min = rules?.combat?.minDamage ?? 1;
  return Math.max(min, Math.round((attack * multiplier * globalMult * 100) / (100 + f * defense)));
}

/** Facteur de difficulté d'une salle (index 0 = salle 1) : 1 + 0,3 × (salle − 1). */
export function roomFactor(roomIndex, data) {
  return 1 + data.enemies.roomFactor.perRoom * roomIndex;
}

/** Facteur de PV coopératif : 1 + 0,5 × (joueurs − 1), le 0,5 étant réglable. */
export function coopHpFactor(nPlayers, balance) {
  return 1 + balance.pvEnnemisParJoueurSupp * (nPlayers - 1);
}

/** score = ennemis × 10 + salles × 100 + boss × 500 − durée(s) ÷ 2, minimum 0 */
export function computeScore({ kills, roomsCleared, bossKilled, durationSeconds }, rules) {
  const s = rules.score;
  const raw = kills * s.perKill + roomsCleared * s.perRoom + (bossKilled ? s.boss : 0) - durationSeconds / s.durationDivisor;
  return Math.max(0, Math.floor(raw));
}
