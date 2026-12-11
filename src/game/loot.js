// Butin individuel (section 8) et inventaire de 30 emplacements.
import { GameError } from './errors.js';

/**
 * Table de rareté pour un contexte ('salle' ou 'boss').
 * multiplicateurButinRare multiplie les chances rare et supérieures ; le commun prend le reste.
 * Si les chances rare+ dépassent 100 %, elles sont renormalisées (commun = 0).
 */
export function rarityWeights(data, context, rareMult = 1) {
  const key = context === 'boss' ? 'chanceBoss' : 'chanceSalle';
  const w = {};
  let rarePlus = 0;
  for (const r of data.items.rarityOrder) {
    if (r === 'commun') continue;
    w[r] = data.items.rarities[r][key] * rareMult;
    rarePlus += w[r];
  }
  if (rarePlus >= 1) {
    for (const r of Object.keys(w)) w[r] /= rarePlus;
    return { commun: 0, ...w };
  }
  return { commun: 1 - rarePlus, ...w };
}

function rarityAtLeast(data, rarity, min) {
  const order = data.items.rarityOrder;
  return order.indexOf(rarity) >= order.indexOf(min);
}

/** Tire un objet pour un joueur d'une classe donnée. Les consommables sont toujours communs. */
export function rollItem(rng, data, cls, context, rareMult = 1, opts = {}) {
  const gear = Object.fromEntries(Object.entries(data.items.typeWeights).filter(([t]) => t !== 'consumable'));
  const type = opts.forceEquipment ? rng.weighted(gear) : rng.weighted(data.items.typeWeights);
  if (type === 'consumable') {
    return rng.weighted(data.rules.loot.consumableSplit);
  }
  // parfois, un objet d'une autre classe (équipable, mais hors de son domaine)
  if (!opts.ownClass && rng.chance(data.rules.loot.offClassChance ?? 0)) cls = rng.pick(Object.keys(data.classes));
  let weights = rarityWeights(data, context, rareMult);
  if (opts.minRarity) {
    weights = Object.fromEntries(Object.entries(weights).filter(([r]) => rarityAtLeast(data, r, opts.minRarity)));
  }
  const rarity = rng.weighted(weights);
  return pickBand(rng, data.bandsBy?.[cls]?.[type]?.[rarity], opts.level)?.id ?? data.equipmentBy[cls][type][rarity].id;
}

/**
 * Gamme de niveau d'un objet tiré : la meilleure gamme accessible au niveau du joueur
 * (une fois sur quatre, la gamme juste en dessous). Sans niveau : gamme de base.
 */
export function pickBand(rng, list, level) {
  if (!list?.length) return null;
  if (!level) return list[0];
  const ok = list.filter((it) => (it.minLevel ?? 1) <= level);
  if (!ok.length) return list[0];
  const i = ok.length > 1 && rng.chance(0.25) ? ok.length - 2 : ok.length - 1;
  return ok[i];
}

/** Objet unique accessible à la classe et au niveau (null si aucun). */
export function rollUnique(rng, data, cls, level = 1) {
  const pool = (data.uniques ?? []).filter((it) => (it.class === cls || it.type === 'relic') && (it.minLevel ?? 1) <= level);
  return pool.length ? rng.pick(pool).id : null;
}

/**
 * Butin d'un joueur à la fin d'une salle : 2 objets (3 après le boss, dont au moins un rare ou mieux).
 */
export function rollLoot(rng, data, cls, context, rareMult = 1, level = 0) {
  const n = context === 'boss' ? data.rules.loot.boss : data.rules.loot.perRoom;
  // le butin est rare : chaque tirage n'a qu'une chance de donner quelque chose (rules.loot.itemChance)
  const chance = Math.min(1, (data.rules.loot.itemChance?.[context] ?? 1) * Math.sqrt(Math.max(1, rareMult)));
  const items = [];
  for (let i = 0; i < n; i++) if (context === 'boss' || rng.chance(chance)) items.push(rollItem(rng, data, cls, context, rareMult, { level }));
  if (context === 'boss' && items.length) {
    const min = data.rules.loot.bossMinRarity;
    const ok = items.some((id) => {
      const it = data.itemsById.get(id);
      return it.type !== 'consumable' && rarityAtLeast(data, it.rarity, min);
    });
    if (!ok) {
      items[items.length - 1] = rollItem(rng, data, cls, context, rareMult, { forceEquipment: true, minRarity: min, level, ownClass: true });
    }
  }
  return items;
}

/**
 * Relique (objet de tout porteur, effets passifs) d'au moins la rareté minRarity.
 * Mêmes chances relatives que l'équipement, multipliées par rareMult.
 */
export function rollRelic(rng, data, minRarity = 'commun', rareMult = 1) {
  const weights = Object.fromEntries(Object.entries(rarityWeights(data, 'salle', rareMult))
    .filter(([r, w]) => w > 0 && rarityAtLeast(data, r, minRarity) && data.relicsBy[r]?.length));
  const rarity = Object.keys(weights).length ? rng.weighted(weights) : minRarity;
  const list = data.relicsBy[rarity] ?? data.relicsBy.commun;
  return rng.pick(list).id;
}

/**
 * Matériaux de fusion gagnés en fin de salle (en plus des objets) :
 * [min, max] = quantité aléatoire, nombre < 1 = probabilité d'en obtenir un.
 */
export function rollMaterials(rng, data, context, mult = 1, tier = 1) {
  const table = { ...(data.rules.loot.materials?.[context] ?? {}) };
  // matériaux des paliers supérieurs (pierre d'éveil…)
  for (const [id, spec] of Object.entries(data.rules.loot.tierMaterials ?? {})) {
    if (tier < spec.from || spec[context] === undefined) continue;
    const v = spec[context];
    table[id] = Array.isArray(v) ? v : Math.min(1, v + (spec.perTier ?? 0) * (tier - spec.from));
  }
  const out = [];
  for (const [id, spec] of Object.entries(table)) {
    let n;
    if (Array.isArray(spec)) n = Math.max(spec[0] > 0 ? 1 : 0, Math.round((spec[0] + Math.floor(rng.next() * (spec[1] - spec[0] + 1))) * mult));
    else n = rng.next() < Math.min(1, spec * mult) ? 1 : 0;
    for (let i = 0; i < n; i++) out.push(id);
  }
  return out;
}

// ---------- Inventaire ----------

export function stackMax(item, data) {
  return item.type === 'consumable' || item.type === 'material' ? data.rules.inventory.stackMax : 1;
}

export function sellValue(item, data) {
  return Math.floor(item.value * data.rules.economy.sellRatio);
}

export function countItem(inventory, itemId) {
  return inventory.filter((s) => s.itemId === itemId).reduce((s, x) => s + x.qty, 0);
}

/**
 * Ajoute qty exemplaires. Retourne un nouvel inventaire, la quantité ajoutée
 * et la monnaie obtenue par conversion de ce qui ne rentre pas (valeur de rachat).
 */
export function addItem(inventory, itemId, qty, data, { convertOverflow = true } = {}) {
  const item = data.itemsById.get(itemId);
  if (!item) throw new GameError('UNKNOWN_ITEM', `Objet inconnu : ${itemId}`);
  const inv = inventory.map((s) => ({ ...s }));
  const max = stackMax(item, data);
  let left = qty;
  if (max > 1) {
    for (const slot of inv) {
      if (left === 0) break;
      if (slot.itemId === itemId && slot.qty < max) {
        const add = Math.min(max - slot.qty, left);
        slot.qty += add;
        left -= add;
      }
    }
  }
  while (left > 0 && inv.length < data.rules.inventory.slots) {
    const add = Math.min(max, left);
    inv.push({ itemId, qty: add });
    left -= add;
  }
  if (left > 0 && !convertOverflow) {
    throw new GameError('INVENTORY_FULL', 'Inventaire plein', 409);
  }
  return { inventory: inv, added: qty - left, convertedGold: left * sellValue(item, data), overflow: left };
}

export function removeFromSlot(inventory, slotIndex, qty = 1) {
  const slot = inventory[slotIndex];
  if (!slot) throw new GameError('BAD_SLOT', 'Emplacement vide ou inexistant');
  if (!Number.isInteger(qty) || qty < 1 || qty > slot.qty) throw new GameError('BAD_QTY', 'Quantité invalide');
  const inv = inventory.map((s) => ({ ...s }));
  inv[slotIndex].qty -= qty;
  if (inv[slotIndex].qty === 0) inv.splice(slotIndex, 1);
  return { inventory: inv, itemId: slot.itemId };
}

/** Retire qty exemplaires d'un objet, où qu'ils soient. */
export function consumeItem(inventory, itemId, qty) {
  if (countItem(inventory, itemId) < qty) throw new GameError('NOT_ENOUGH', 'Quantité insuffisante');
  const inv = inventory.map((s) => ({ ...s }));
  let left = qty;
  for (let i = inv.length - 1; i >= 0 && left > 0; i--) {
    if (inv[i].itemId !== itemId) continue;
    const take = Math.min(inv[i].qty, left);
    inv[i].qty -= take;
    left -= take;
    if (inv[i].qty === 0) inv.splice(i, 1);
  }
  return inv;
}
