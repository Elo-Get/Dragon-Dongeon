// Chargement des données de jeu au démarrage de l'instance (section 13 des règles).
// Toutes les règles chiffrées viennent des fichiers data/*.json : on les modifie sans toucher au code.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');

function readJson(dir, name) {
  return JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Données de jeu invalides : ${msg}`);
}

export function validateGameData(data) {
  const { classes, enemies, items, rules } = data;
  assert(Object.keys(classes).length >= 3, 'au moins 3 classes attendues');
  for (const [id, c] of Object.entries(classes)) {
    assert(c.base && c.growth && c.basicAttack, `classe ${id} incomplète`);
    assert(c.skills.length === 4, `classe ${id} : 4 sorts attendus (q, w, e, r)`);
    assert(['q', 'w', 'e', 'r'].every((s) => c.skills.filter((k) => k.slot === s).length === 1), `classe ${id} : un sort par emplacement q, w, e, r`);
    for (const s of c.skills) {
      for (const [k, v] of Object.entries(s)) {
        if (k !== 'evolutions' && Array.isArray(v)) assert(v.length === s.maxRank, `classe ${id}, sort ${s.id} : ${k} doit avoir ${s.maxRank} valeurs (une par rang)`);
      }
      for (const ev of s.evolutions ?? []) {
        assert(Number.isInteger(ev.level) && ev.name, `classe ${id}, sort ${s.id} : évolution sans niveau ou sans nom`);
        for (const [k, v] of Object.entries(ev.set ?? {})) {
          if (Array.isArray(v)) assert(v.length === s.maxRank, `classe ${id}, évolution ${ev.name} : ${k} doit avoir ${s.maxRank} valeurs`);
        }
      }
    }
    assert(Array.isArray(c.skins) && c.skins.length > 0 && c.skins[0].level <= 1, `classe ${id} : au moins un skin disponible au niveau 1`);
  }
  assert(Array.isArray(rules.progression.ultimateLevels), 'progression.ultimateLevels attendu');
  const g = rules.gates;
  assert(g && g.ranks.every((r) => g.def[r]), 'gates : chaque rang doit être défini');
  assert(g.difficulties[g.default], 'gates : difficulté par défaut inconnue');
  for (const [k, d] of Object.entries(g.difficulties)) {
    assert(g.def[d.start] && Object.keys(d.weights).every((r) => g.def[r]), `gates : difficulté ${k} invalide`);
  }
  for (const cls of Object.keys(classes)) assert(rules.starter.equipment[cls], `équipement de départ manquant pour ${cls}`);
  for (const c of Object.values(classes)) {
    for (const s of c.skills) if (s.type === 'summon' || s.type === 'domain') assert(rules.summons?.[s.kind], `invocation inconnue ${s.kind}`);
  }
  assert(enemies.rooms.length === rules.dungeon.rooms, 'composition des salles != nombre de salles');
  const sumSalle = Object.values(items.rarities).reduce((s, r) => s + r.chanceSalle, 0);
  const sumBoss = Object.values(items.rarities).reduce((s, r) => s + r.chanceBoss, 0);
  assert(Math.abs(sumSalle - 1) < 1e-9 && Math.abs(sumBoss - 1) < 1e-9, 'les chances de rareté doivent sommer à 100 %');
  const equip = items.items.filter((i) => i.type === 'weapon' || i.type === 'armor');
  const cons = items.items.filter((i) => i.type === 'consumable');
  assert(cons.length === 2, '2 consommables attendus');
  assert(new Set(items.items.map((i) => i.id)).size === items.items.length, 'identifiants d\'objets en double');
  for (const [r, c] of Object.entries(rules.crafting?.costs ?? {})) {
    assert(items.rarityOrder.indexOf(r) >= 0 && items.rarityOrder.indexOf(r) < items.rarityOrder.length - 1, `fusion : rareté ${r} sans rareté supérieure`);
    for (const k of Object.keys(c)) assert(k === 'gold' || items.items.some((i) => i.id === k && i.type === 'material'), `fusion : matériau inconnu ${k}`);
  }
  for (const cls of Object.keys(classes)) {
    for (const type of ['weapon', 'armor']) {
      for (const r of items.rarityOrder) {
        assert(equip.some((i) => i.class === cls && i.type === type && i.rarity === r), `objet manquant ${cls}/${type}/${r}`);
      }
    }
  }
  return true;
}

export function buildIndexes(raw) {
  const itemsById = new Map(raw.items.items.map((i) => [i.id, i]));
  const equipmentBy = {}; // equipmentBy[cls][type][rarity] = item
  for (const it of raw.items.items) {
    if (it.type !== 'weapon' && it.type !== 'armor') continue;
    equipmentBy[it.class] ??= {};
    equipmentBy[it.class][it.type] ??= {};
    equipmentBy[it.class][it.type][it.rarity] = it;
  }
  return { ...raw, itemsById, equipmentBy };
}

export function loadGameData(dir = DATA_DIR) {
  const raw = {
    classes: readJson(dir, 'classes.json'),
    enemies: readJson(dir, 'enemies.json'),
    items: readJson(dir, 'items.json'),
    rules: readJson(dir, 'rules.json'),
    balanceDefaults: readJson(dir, 'balance.defaults.json'),
  };
  validateGameData(raw);
  return buildIndexes(raw);
}

let cached = null;
export function getGameData() {
  if (!cached) cached = loadGameData();
  return cached;
}

// Données envoyées au client (affichage uniquement : le serveur reste l'autorité).
export function publicGameData(data) {
  return {
    classes: data.classes,
    enemies: { types: data.enemies.types, boss: { name: data.enemies.boss.name } },
    items: { rarities: data.items.rarities, rarityOrder: data.items.rarityOrder, items: data.items.items },
    rules: {
      crafting: data.rules.crafting,
      gates: data.rules.gates,
      summons: data.rules.summons,
      dungeon: data.rules.dungeon,
      inventory: data.rules.inventory,
      economy: data.rules.economy,
      limits: data.rules.limits,
      progression: data.rules.progression,
      player: data.rules.player,
      simulation: data.rules.simulation,
    },
  };
}
