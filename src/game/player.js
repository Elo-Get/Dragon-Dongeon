// Personnage persistant : opérations pures sur le document joueur
// (inventaire, équipement, marchand, application des gains de fin de salle).
// Le service appelle ces fonctions puis écrit le résultat avec verrouillage optimiste (champ version).
import { GameError } from './errors.js';
import { addItem, removeFromSlot, consumeItem, sellValue, countItem } from './loot.js';
import { levelForXp } from './stats.js';
import { normalizeRanks, upgradeRanks, emptyRanks, pointsAvailable, skinAllowed, defaultSkin, characterRanks, evolutionTitle } from './skills.js';
import { effectiveStats, normalizePaths, choosePath as choosePathRule, pendingPathChoices, EQUIP_TYPES } from './mods.js';

export const CLASSES = ['guerrier', 'mage', 'archer', 'assassin', 'necromancien'];

function newCharacter(cls, data) {
  return {
    xp: 0, level: 1, equipment: { ...data.rules.starter.equipment[cls] },
    skillRanks: { ...emptyRanks(), q: 1 }, skin: defaultSkin(data.classes[cls]), paths: [null, null],
  };
}

/** Compte créé avant l'ajout d'une classe : le personnage manquant est créé au niveau 1. */
export function ensureCharacters(p, data) {
  if (!p || Object.keys(data.classes).every((c) => p.characters?.[c])) return p;
  const out = { ...p, characters: { ...p.characters } };
  for (const cls of Object.keys(data.classes)) out.characters[cls] ??= newCharacter(cls, data);
  return out;
}

export function newPlayerDoc({ id, pseudo, passwordHash, role = 'player', now = new Date() }, data) {
  const s = data.rules.starter;
  const characters = {};
  for (const cls of Object.keys(data.classes)) characters[cls] = newCharacter(cls, data);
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
      equipment: { weapon: null, armor: null, relic: null, ...c.equipment },
      skillRanks,
      paths,
      pathChoices: pendingPathChoices(data.classes[cls], paths, c.level, data.rules),
      skillPoints: pointsAvailable(skillRanks, c.level),
      skin: c.skin ?? defaultSkin(data.classes[cls]),
      stats: effectiveStats(data, cls, c.level, c.equipment, paths),
      title: evolutionTitle(data.classes[cls], c.level, data.rules),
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
  };
}

// ---------- Équipement ----------

export function equip(p, cls, slotIndex, data) {
  assertClass(cls, data);
  const slot = p.inventory[slotIndex];
  if (!slot) throw new GameError('BAD_SLOT', 'Emplacement vide');
  const item = data.itemsById.get(slot.itemId);
  if (!EQUIP_TYPES.includes(item.type)) throw new GameError('NOT_EQUIPABLE', 'Cet objet ne s\'équipe pas');
  if (item.type !== 'relic' && item.class !== cls) throw new GameError('WRONG_CLASS', `Objet non équipable par la classe ${data.classes[cls].name}`);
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
  if (!item || !EQUIP_TYPES.includes(item.type) || (item.type !== 'relic' && item.class !== cls)) return p;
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
  if (items.some((it) => it.type !== 'weapon' && it.type !== 'armor')) throw new GameError('BAD_FUSION', 'Seuls les armes et armures se fusionnent');
  if (items.some((it) => it.class !== a.class || it.type !== a.type || it.rarity !== a.rarity)) {
    throw new GameError('BAD_FUSION', 'Les objets doivent être de même classe, même type et même rareté');
  }
  const order = data.items.rarityOrder;
  const next = order[order.indexOf(a.rarity) + 1];
  const cost = data.rules.crafting.costs[a.rarity];
  if (!next || !cost) throw new GameError('MAX_RARITY', 'Rareté maximale : fusion impossible');
  const result = data.equipmentBy[a.class][a.type][next];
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
  let convertedGold = 0;
  for (const itemId of [...(rewards.loot ?? []), ...(rewards.materials ?? [])]) {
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
  return finishRewards(out, rewards, convertedGold, levelBefore);
}

function finishRewards(next, rewards, convertedGold, levelBefore) {
  const ch = next.characters[rewards.cls];
  if (rewards.score !== undefined) next.bestScore = Math.max(next.bestScore ?? 0, rewards.score);
  if (rewards.gameEnded) next.gamesPlayed = (next.gamesPlayed ?? 0) + 1;
  next.appliedSaves = [...(next.appliedSaves ?? []), rewards.saveId].slice(-30);
  return { player: next, convertedGold, levelBefore, levelAfter: ch.level };
}
