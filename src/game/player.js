// Personnage persistant : opérations pures sur le document joueur
// (inventaire, équipement, marchand, application des gains de fin de salle).
// Le service appelle ces fonctions puis écrit le résultat avec verrouillage optimiste (champ version).
import { GameError } from './errors.js';
import { addItem, removeFromSlot, consumeItem, sellValue, countItem } from './loot.js';
import { levelForXp } from './stats.js';
import { normalizeRanks, upgradeRanks, emptyRanks, pointsAvailable, skinAllowed, defaultSkin, characterRanks, evolutionTitle } from './skills.js';
import { effectiveStats, normalizePaths, choosePath as choosePathRule, pendingPathChoices, EQUIP_TYPES, affinity } from './mods.js';
import {
  normalizeEnchant, normalizeMastery, masteryPoints, masterySpent, upgradeMastery as upgradeMasteryRule,
  enchantCost, enchantChance, unlockedTier, ENCHANT_SLOTS, backpackCapacity, backpackCost,
} from './progression.js';
import { normalizeDon, donView, rerollDon as rerollDonRule, donRank } from './dons.js';
import { createRng } from './rng.js';

export const CLASSES = ['guerrier', 'mage', 'archer', 'assassin', 'necromancien', 'elementaliste', 'gardien'];

function newCharacter(cls, data, seedStr) {
  return {
    xp: 0, level: 1, equipment: { ...data.rules.starter.equipment[cls] },
    skillRanks: { ...emptyRanks(), q: 1 }, skin: defaultSkin(data.classes[cls]), paths: [null, null],
    enchant: normalizeEnchant(), enchantFails: normalizeEnchant(), mastery: {},
    don: normalizeDon(data.rules, null, seedStr),
  };
}

/**
 * Compte créé avant l'ajout d'une classe ou des dons : le personnage manquant est créé au niveau 1,
 * et chaque personnage sans don en reçoit un (tirage déterministe : compte + classe).
 */
export function ensureCharacters(p, data) {
  if (!p) return p;
  const classes = Object.keys(data.classes);
  if (classes.every((c) => p.characters?.[c]?.don || !data.rules.dons)) return p;
  const out = { ...p, characters: { ...p.characters } };
  for (const cls of classes) {
    const seed = `${p._id}:${cls}`;
    out.characters[cls] ??= newCharacter(cls, data, seed);
    if (!out.characters[cls].don) out.characters[cls] = { ...out.characters[cls], don: normalizeDon(data.rules, null, seed) };
  }
  return out;
}

export function newPlayerDoc({ id, pseudo, passwordHash, role = 'player', now = new Date() }, data) {
  const s = data.rules.starter;
  const characters = {};
  for (const cls of Object.keys(data.classes)) characters[cls] = newCharacter(cls, data, `${id}:${cls}`);
  return {
    _id: id,
    pseudo,
    pseudoLower: pseudo.toLowerCase(),
    passwordHash,
    role,
    suspended: false,
    createdAt: now,
    gold: s.gold,
    inventory: s.inventory.map((x) => ({ ...x })),
    characters,
    bestScore: 0,
    gamesPlayed: 0,
    appliedSaves: [],
    version: 1,
  };
}

function clone(p) {
  return structuredClone(p);
}

function assertClass(cls, data) {
  if (!data.classes[cls]) throw new GameError('BAD_CLASS', 'Classe inconnue');
}

/** Vue publique du joueur (sans mot de passe), avec statistiques calculées par classe. */
export function publicProfile(p0, data) {
  const p = ensureCharacters(p0, data);
  const characters = {};
  for (const [cls, c] of Object.entries(p.characters)) {
    const skillRanks = characterRanks(c);
    const paths = normalizePaths(data.classes[cls], c.paths);
    characters[cls] = {
      ...c,
      equipment: { ...Object.fromEntries(EQUIP_TYPES.map((t) => [t, null])), ...c.equipment },
      skillRanks,
      paths,
      pathChoices: pendingPathChoices(data.classes[cls], paths, c.level, data.rules),
      skillPoints: pointsAvailable(skillRanks, c.level),
      skin: c.skin ?? defaultSkin(data.classes[cls]),
      stats: effectiveStats(data, cls, c.level, c.equipment, paths, [], progOf(c, data)),
      title: evolutionTitle(data.classes[cls], c.level, data.rules),
      enchant: normalizeEnchant(c.enchant),
      enchantFails: normalizeEnchant(c.enchantFails),
      mastery: normalizeMastery(data.rules, c.mastery),
      masteryPoints: masteryPoints(data.rules, c.level) - masterySpent(normalizeMastery(data.rules, c.mastery)),
      don: donView(data.rules, normalizeDon(data.rules, c.don, `${p._id}:${cls}`)),
    };
  }
  return {
    id: p._id,
    pseudo: p.pseudo,
    role: p.role,
    gold: p.gold,
    inventory: p.inventory,
    inventorySlots: data.rules.inventory.slots,
    characters,
    bestScore: p.bestScore,
    gamesPlayed: p.gamesPlayed,
    maxTier: unlockedTier(p, data.rules),
    uniquesFound: p.uniquesFound ?? [],
    backpack: backpackInfo(p, data),
  };
}

/** Sac de donjon : niveau, capacité de base, coût du niveau suivant. */
export function backpackInfo(p, data) {
  const B = data.rules.backpack;
  if (!B) return null;
  const level = Math.min(B.maxLevel, p.backpackLevel ?? 0);
  return { level, maxLevel: B.maxLevel, capacity: backpackCapacity(data.rules, level), next: level < B.maxLevel ? backpackCost(data.rules, level + 1) : null };
}

/** Maîtrise et enchantement d'un personnage, au format attendu par effectiveStats. */
export function progOf(ch, data) {
  return { mastery: normalizeMastery(data.rules, ch?.mastery), enchant: normalizeEnchant(ch?.enchant), don: ch?.don ?? null };
}

/** Le compte possède-t-il déjà cet objet (inventaire ou équipé sur un personnage) ? */
export function ownsItem(p, itemId) {
  if (p.inventory.some((s) => s.itemId === itemId)) return true;
  return Object.values(p.characters ?? {}).some((c) => Object.values(c.equipment ?? {}).includes(itemId));
}

function assertLevel(item, level) {
  if ((item.minLevel ?? 1) > level) throw new GameError('LEVEL_TOO_LOW', `Niveau ${item.minLevel} requis pour ${item.name}`, 409);
}

// ---------- Équipement ----------

export function equip(p, cls, slotIndex, data) {
  assertClass(cls, data);
  const slot = p.inventory[slotIndex];
  if (!slot) throw new GameError('BAD_SLOT', 'Emplacement vide');
  const item = data.itemsById.get(slot.itemId);
  if (!EQUIP_TYPES.includes(item.type)) throw new GameError('NOT_EQUIPABLE', 'Cet objet ne s\'équipe pas');
  // tout objet s'équipe sur toute classe : hors de son domaine, il est simplement moins efficace (affinité)
  assertLevel(item, p.characters[cls].level);
  const next = clone(p);
  const { inventory } = removeFromSlot(next.inventory, slotIndex, 1);
  next.inventory = inventory;
  const previous = next.characters[cls].equipment[item.type];
  next.characters[cls].equipment[item.type] = item.id;
  if (previous) {
    // l'ancien objet reprend la place libérée : jamais de dépassement possible
    next.inventory = addItem(next.inventory, previous, 1, data, { convertOverflow: false }).inventory;
  }
  return next;
}

export function unequip(p, cls, type, data) {
  assertClass(cls, data);
  if (!EQUIP_TYPES.includes(type)) throw new GameError('BAD_SLOT', 'Emplacement d\'équipement invalide');
  const current = p.characters[cls].equipment[type];
  if (!current) throw new GameError('NOTHING_EQUIPPED', 'Rien n\'est équipé ici');
  const next = clone(p);
  next.inventory = addItem(next.inventory, current, 1, data, { convertOverflow: false }).inventory;
  next.characters[cls].equipment[type] = null;
  return next;
}

export function discard(p, slotIndex, qty, data) {
  const next = clone(p);
  next.inventory = removeFromSlot(next.inventory, slotIndex, qty).inventory;
  return next;
}

// ---------- Sorts et apparence ----------

export function upgradeSkill(p, cls, slot, data) {
  assertClass(cls, data);
  const next = clone(p);
  const ch = next.characters[cls];
  ch.skillRanks = upgradeRanks(characterRanks(ch), slot, ch.level, data.classes[cls], data.rules);
  return next;
}

export function resetSkills(p, cls, data) {
  assertClass(cls, data);
  const next = clone(p);
  next.characters[cls].skillRanks = emptyRanks();
  return next;
}

export function setSkin(p, cls, skin, data) {
  assertClass(cls, data);
  const ch = p.characters[cls];
  const def = data.classes[cls].skins.find((k) => k.id === skin);
  if (!def) throw new GameError('BAD_SKIN', 'Apparence inconnue pour cette classe');
  if (!skinAllowed(data.classes[cls], skin, ch.level)) throw new GameError('SKIN_LOCKED', `Apparence débloquée au niveau ${def.level}`, 409);
  const next = clone(p);
  next.characters[cls].skin = skin;
  return next;
}

/** Équipe un objet de l'inventaire désigné par son identifiant (équipement changé en cours de partie). */
function equipById(p, cls, itemId, data) {
  const idx = p.inventory.findIndex((s) => s.itemId === itemId);
  if (idx === -1) return p; // objet converti en or (inventaire plein) : rien à équiper
  const item = data.itemsById.get(itemId);
  if (!item || !EQUIP_TYPES.includes(item.type)) return p;
  if ((item.minLevel ?? 1) > p.characters[cls].level) return p;
  return equip(p, cls, idx, data);
}

/** Voie d'évolution : premier choix d'un palier gratuit, changement payant (rules.mods.respecCost). */
export function choosePath(p, cls, tier, pathId, data) {
  assertClass(cls, data);
  const ch = p.characters[cls];
  const current = normalizePaths(data.classes[cls], ch.paths);
  const paths = choosePathRule(data.classes[cls], current, tier, pathId, ch.level, data.rules);
  const next = clone(p);
  if (current[tier] && current[tier] !== pathId) {
    const cost = data.rules.mods.respecCost ?? 300;
    if (next.gold < cost) throw new GameError('NOT_ENOUGH_GOLD', `Changer de voie coûte ${cost} or`, 409);
    next.gold -= cost;
  }
  next.characters[cls].paths = paths;
  return next;
}

// ---------- Maîtrise (au-delà du niveau 20) ----------

export function upgradeMastery(p, cls, nodeId, data) {
  assertClass(cls, data);
  const next = clone(p);
  const ch = next.characters[cls];
  ch.mastery = upgradeMasteryRule(data.rules, ch.mastery, nodeId, ch.level);
  return next;
}

export function resetMastery(p, cls, data) {
  assertClass(cls, data);
  const cost = data.rules.mastery?.resetCost ?? 500;
  if (!masterySpent(normalizeMastery(data.rules, p.characters[cls].mastery))) throw new GameError('NOTHING_TO_RESET', 'Aucun point de maîtrise dépensé', 409);
  if (p.gold < cost) throw new GameError('NOT_ENOUGH_GOLD', `Réinitialiser la maîtrise coûte ${cost} or`, 409);
  const next = clone(p);
  next.gold -= cost;
  next.characters[cls].mastery = {};
  return next;
}

// ---------- Enchantement des emplacements (+1 à +15) ----------

/** Plan d'enchantement : niveau visé, coût, chance, matériaux manquants. */
export function enchantPlan(p, cls, slot, data) {
  assertClass(cls, data);
  if (!ENCHANT_SLOTS.includes(slot)) throw new GameError('BAD_SLOT', 'Emplacement d\'équipement invalide');
  const ch = p.characters[cls];
  const cur = normalizeEnchant(ch.enchant)[slot];
  const max = data.rules.enchant.max;
  if (cur >= max) throw new GameError('ENCHANT_MAX', `Enchantement maximal (+${max})`, 409);
  const next = cur + 1;
  const cost = enchantCost(data.rules, next);
  const chance = enchantChance(data.rules, next, normalizeEnchant(ch.enchantFails)[slot]);
  const missing = [];
  if (p.gold < cost.gold) missing.push(`${cost.gold} or`);
  for (const [id, q] of Object.entries(cost)) if (id !== 'gold' && countItem(p.inventory, id) < q) missing.push(`${q} × ${data.itemsById.get(id).name}`);
  return { slot, from: cur, to: next, cost, chance, missing };
}

/** Tente l'enchantement : coût payé dans tous les cas ; en cas d'échec le niveau reste, la chance suivante augmente. */
export function enchant(p, cls, slot, data, roll = Math.random()) {
  const plan = enchantPlan(p, cls, slot, data);
  if (plan.missing.length) throw new GameError('NOT_ENOUGH', `Il manque : ${plan.missing.join(', ')}`, 409);
  const next = clone(p);
  const ch = next.characters[cls];
  next.gold -= plan.cost.gold;
  for (const [id, q] of Object.entries(plan.cost)) if (id !== 'gold') next.inventory = consumeItem(next.inventory, id, q);
  ch.enchant = normalizeEnchant(ch.enchant);
  ch.enchantFails = normalizeEnchant(ch.enchantFails);
  const success = roll < plan.chance;
  if (success) { ch.enchant[slot] = plan.to; ch.enchantFails[slot] = 0; } else ch.enchantFails[slot] += 1;
  return { player: next, success, plan, log: { kind: 'enchant', itemId: slot, qty: success ? plan.to : plan.from, gold: -plan.cost.gold } };
}

// ---------- Forge : fusion de 3 objets identiques en rareté ----------

/** Coût et résultat d'une fusion, ou erreur explicite. slots = 3 emplacements d'inventaire. */
export function fusionPlan(p, slots, data) {
  const n = data.rules.crafting.fuseCount;
  if (!Array.isArray(slots) || slots.length !== n || new Set(slots).size !== n) {
    throw new GameError('BAD_FUSION', `Choisissez ${n} objets différents`);
  }
  const items = slots.map((i) => {
    const s = p.inventory[i];
    if (!s) throw new GameError('BAD_SLOT', 'Emplacement vide');
    return data.itemsById.get(s.itemId);
  });
  const [a] = items;
  const fusable = data.rules.crafting.types ?? ['weapon', 'armor'];
  if (items.some((it) => !fusable.includes(it.type))) throw new GameError('BAD_FUSION', 'Seuls les équipements (armes, casques, plastrons, jambières, armes secondaires) se fusionnent');
  if (items.some((it) => it.unique)) throw new GameError('BAD_FUSION', 'Les objets uniques ne se fusionnent pas');
  if (items.some((it) => it.class !== a.class || it.type !== a.type || it.rarity !== a.rarity || (it.minLevel ?? 1) !== (a.minLevel ?? 1))) {
    throw new GameError('BAD_FUSION', 'Les objets doivent être de même classe, même type et même rareté');
  }
  const order = data.items.rarityOrder;
  const next = order[order.indexOf(a.rarity) + 1];
  const cost = data.rules.crafting.costs[a.rarity];
  if (!next || !cost) throw new GameError('MAX_RARITY', 'Rareté maximale : fusion impossible');
  // même gamme de niveau (objets de base, de l'Éveil, des Abysses…)
  const result = data.bandsBy[a.class][a.type][next].find((it) => (it.minLevel ?? 1) === (a.minLevel ?? 1)) ?? data.equipmentBy[a.class][a.type][next];
  const missing = [];
  if (p.gold < (cost.gold ?? 0)) missing.push(`${cost.gold} or`);
  for (const [id, q] of Object.entries(cost)) {
    if (id !== 'gold' && countItem(p.inventory, id) < q) missing.push(`${q} × ${data.itemsById.get(id).name}`);
  }
  return { from: items.map((i) => i.id), result: result.id, cost, missing };
}

export function fuse(p, slots, data) {
  const plan = fusionPlan(p, slots, data);
  if (plan.missing.length) throw new GameError('NOT_ENOUGH', `Il manque : ${plan.missing.join(', ')}`, 409);
  const next = clone(p);
  for (const i of [...slots].sort((x, y) => y - x)) next.inventory = removeFromSlot(next.inventory, i, 1).inventory;
  for (const [id, q] of Object.entries(plan.cost)) {
    if (id === 'gold') next.gold -= q;
    else next.inventory = consumeItem(next.inventory, id, q);
  }
  // 3 emplacements libérés : le résultat rentre toujours
  next.inventory = addItem(next.inventory, plan.result, 1, data, { convertOverflow: false }).inventory;
  return { player: next, log: { kind: 'fuse', from: plan.from, itemId: plan.result, qty: 1, gold: -(plan.cost.gold ?? 0) } };
}

// ---------- Marchand (section 9) ----------

export function merchantStock(data) {
  const allowed = new Set(data.rules.economy.merchantRarities);
  const types = new Set(data.rules.economy.merchantTypes ?? ['weapon', 'armor', 'consumable']);
  return data.items.items
    .filter((i) => types.has(i.type) && (i.type === 'consumable' || allowed.has(i.rarity)))
    .map((i) => ({ itemId: i.id, price: i.value }));
}

export function buy(p, itemId, qty, data) {
  const item = data.itemsById.get(itemId);
  if (!item) throw new GameError('UNKNOWN_ITEM', 'Objet inconnu');
  if (!merchantStock(data).some((s) => s.itemId === itemId)) {
    throw new GameError('NOT_SOLD', 'Cet objet ne s\'obtient qu\'en butin ou à la forge');
  }
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new GameError('BAD_QTY', 'Quantité invalide');
  const cost = item.value * qty;
  if (p.gold < cost) throw new GameError('NOT_ENOUGH_GOLD', 'Monnaie insuffisante', 409);
  const next = clone(p);
  next.inventory = addItem(next.inventory, itemId, qty, data, { convertOverflow: false }).inventory;
  next.gold -= cost;
  return { player: next, log: { kind: 'buy', itemId, qty, gold: -cost } };
}

export function sell(p, slotIndex, qty, data) {
  const slot = p.inventory[slotIndex];
  if (!slot) throw new GameError('BAD_SLOT', 'Emplacement vide');
  const item = data.itemsById.get(slot.itemId);
  const next = clone(p);
  next.inventory = removeFromSlot(next.inventory, slotIndex, qty).inventory;
  const gain = sellValue(item, data) * qty;
  next.gold += gain;
  return { player: next, log: { kind: 'sell', itemId: item.id, qty, gold: gain } };
}

// ---------- Gains de fin de salle / fin de partie ----------

/**
 * rewards = { saveId, cls, xp, gold, loot: [itemId], consumed: { itemId: qty }, score?, gameEnded? }
 * Idempotent : un saveId déjà appliqué est ignoré (rejeu après panne sans double gain).
 */
export function applyRewards(p, rewards, data) {
  if (p.appliedSaves?.includes(rewards.saveId)) return { player: p, alreadyApplied: true };
  const next = clone(p);
  const ch = next.characters[rewards.cls];
  const levelBefore = ch.level;
  ch.xp += rewards.xp;
  ch.level = levelForXp(ch.xp, data.rules);
  next.gold += rewards.gold;

  for (const [itemId, qty] of Object.entries(rewards.consumed ?? {})) {
    const have = countItem(next.inventory, itemId);
    if (have > 0) next.inventory = consumeItem(next.inventory, itemId, Math.min(qty, have));
  }
  // objets abandonnés en cours d'expédition (sac de donjon plein)
  for (const itemId of rewards.discard ?? []) {
    if (countItem(next.inventory, itemId) > 0) next.inventory = consumeItem(next.inventory, itemId, 1);
  }
  // résonance du don (salles, étages, boss, mystères terminés)
  if (rewards.resonance && ch.don) ch.don = { ...ch.don, res: (ch.don.res ?? 0) + rewards.resonance };
  let convertedGold = 0;
  for (let itemId of [...(rewards.loot ?? []), ...(rewards.materials ?? [])]) {
    const it = data.itemsById.get(itemId);
    if (it?.unique) {
      // un seul exemplaire par compte : le double se dissout en éclat d'unique
      if (ownsItem(next, itemId)) itemId = 'eclat-unique';
      else next.uniquesFound = [...new Set([...(next.uniquesFound ?? []), itemId])];
    }
    const r = addItem(next.inventory, itemId, 1, data);
    next.inventory = r.inventory;
    convertedGold += r.convertedGold;
  }
  next.gold += convertedGold;
  // équipement changé pendant la partie (appliqué au début de la salle suivante)
  let out = next;
  for (const itemId of rewards.equip ?? []) out = equipById(out, rewards.cls, itemId, data);
  if (rewards.skillRanks) out.characters[rewards.cls].skillRanks = normalizeRanks(rewards.skillRanks);
  if (rewards.paths) out.characters[rewards.cls].paths = normalizePaths(data.classes[rewards.cls], rewards.paths);
  // palier terminé (boss vaincu) : le palier suivant se débloque
  if (rewards.tierCleared) out.maxTier = Math.min(data.rules.tiers?.max ?? 1, Math.max(out.maxTier ?? 1, rewards.tierCleared + 1));
  return finishRewards(out, rewards, convertedGold, levelBefore);
}

function finishRewards(next, rewards, convertedGold, levelBefore) {
  const ch = next.characters[rewards.cls];
  if (rewards.score !== undefined) next.bestScore = Math.max(next.bestScore ?? 0, rewards.score);
  if (rewards.gameEnded) next.gamesPlayed = (next.gamesPlayed ?? 0) + 1;
  next.appliedSaves = [...(next.appliedSaves ?? []), rewards.saveId].slice(-30);
  return { player: next, convertedGold, levelBefore, levelAfter: ch.level };
}

// ---------- Don : nouveau tirage (Pierre du destin) ----------

export function rerollDon(p, cls, data, rng = createRng((Math.random() * 0xffffffff) >>> 0)) {
  assertClass(cls, data);
  const stone = data.rules.dons.rerollItem;
  if (countItem(p.inventory, stone) < 1) throw new GameError('NOT_ENOUGH', `Il faut une ${data.itemsById.get(stone).name}`, 409);
  const next = clone(p);
  next.inventory = consumeItem(next.inventory, stone, 1);
  const ch = next.characters[cls];
  ch.don = rerollDonRule(data.rules, normalizeDon(data.rules, ch.don, `${p._id}:${cls}`), rng);
  return { player: next, don: ch.don };
}

// ---------- Sac de donjon : amélioration ----------

export function upgradeBackpack(p, data) {
  const B = data.rules.backpack;
  const level = p.backpackLevel ?? 0;
  if (level >= B.maxLevel) throw new GameError('BACKPACK_MAX', 'Sac déjà au niveau maximal', 409);
  const cost = backpackCost(data.rules, level + 1);
  const missing = [];
  if (p.gold < cost.gold) missing.push(`${cost.gold} or`);
  for (const [id, q] of Object.entries(cost)) if (id !== 'gold' && countItem(p.inventory, id) < q) missing.push(`${q} × ${data.itemsById.get(id).name}`);
  if (missing.length) throw new GameError('NOT_ENOUGH', `Il manque : ${missing.join(', ')}`, 409);
  const next = clone(p);
  next.gold -= cost.gold;
  for (const [id, q] of Object.entries(cost)) if (id !== 'gold') next.inventory = consumeItem(next.inventory, id, q);
  next.backpackLevel = level + 1;
  return next;
}

// ---------- Échange entre joueurs ----------

/** Objet échangeable : tout sauf les objets uniques (liés au compte). */
export function tradable(item) {
  return !!item && !item.unique;
}

/** Normalise et vérifie une offre { items: [{ itemId, qty }], gold } face à l'inventaire de son auteur. */
export function checkOffer(p, offer, data) {
  const items = [];
  const totals = new Map();
  for (const e of offer?.items ?? []) {
    const it = data.itemsById.get(e.itemId);
    if (!it) throw new GameError('UNKNOWN_ITEM', 'Objet inconnu');
    if (!tradable(it)) throw new GameError('NOT_TRADABLE', `${it.name} est lié au compte (objet unique)`, 409);
    const qty = Math.max(1, Math.floor(e.qty ?? 1));
    totals.set(it.id, (totals.get(it.id) ?? 0) + qty);
  }
  for (const [itemId, qty] of totals) {
    if (countItem(p.inventory, itemId) < qty) throw new GameError('NOT_ENOUGH', `${p.pseudo} ne possède pas assez de ${data.itemsById.get(itemId).name}`, 409);
    items.push({ itemId, qty });
  }
  const gold = Math.max(0, Math.floor(offer?.gold ?? 0));
  if (gold > p.gold) throw new GameError('NOT_ENOUGH_GOLD', `${p.pseudo} n'a pas ${gold} or`, 409);
  return { items, gold };
}

/**
 * Échange atomique (fonction pure) : chacun cède son offre et reçoit celle de l'autre.
 * Refusé si un inventaire déborderait (aucune conversion en or lors d'un échange).
 */
export function trade(a, b, offerA, offerB, data) {
  const oa = checkOffer(a, offerA, data);
  const ob = checkOffer(b, offerB, data);
  if (!oa.items.length && !ob.items.length && !oa.gold && !ob.gold) throw new GameError('EMPTY_TRADE', 'Échange vide', 400);
  const move = (from, to, give, get) => {
    const n = clone(from);
    for (const { itemId, qty } of give.items) n.inventory = consumeItem(n.inventory, itemId, qty);
    n.gold = n.gold - give.gold + get.gold;
    for (const { itemId, qty } of get.items) {
      try {
        n.inventory = addItem(n.inventory, itemId, qty, data, { convertOverflow: false }).inventory;
      } catch (err) {
        if (err.code === 'INVENTORY_FULL') throw new GameError('INVENTORY_FULL', `Inventaire de ${from.pseudo} plein : échange impossible`, 409);
        throw err;
      }
    }
    return n;
  };
  return { a: move(a, b, oa, ob), b: move(b, a, ob, oa), offerA: oa, offerB: ob };
}

export { affinity, donRank };
