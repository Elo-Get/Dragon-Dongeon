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
  const GEAR = ['weapon', 'offhand', 'helmet', 'armor', 'legs'];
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
  const ranks = rules.gates.ranks;
  for (const [id, t] of Object.entries(enemies.types)) {
    assert(ranks.includes(t.minRank) && t.family && t.behavior, `monstre ${id} incomplet`);
    if (t.biome) assert(enemies.biomes[t.biome], `monstre ${id} : biome inconnu ${t.biome}`);
    if (t.summonType) assert(enemies.types[t.summonType], `monstre ${id} : invocation inconnue`);
  }
  for (const [id, b] of Object.entries(enemies.biomes)) {
    assert(Object.values(enemies.types).some((t) => t.biome === id && t.minRank === 'E'), `biome ${id} : il faut un monstre de rang E`);
  }
  const maxRooms = Math.max(rules.dungeon.rooms, ...Object.values(rules.dungeon.roomsByParty ?? {}));
  assert(enemies.budget.length >= maxRooms, 'budget de monstres : une valeur par salle (taille de groupe maximale comprise)');
  for (const [id, b] of Object.entries(enemies.bosses)) {
    if (b.uniqueDrop) assert(items.items.some((i) => i.id === b.uniqueDrop.item && i.unique), `boss ${id} : objet unique inconnu ${b.uniqueDrop.item}`);
  }
  for (const it of items.items) {
    assert(items.rarities[it.rarity], `objet ${it.id} : rareté inconnue ${it.rarity}`);
    if (it.unique) assert(it.rarity === 'unique', `objet ${it.id} : un objet unique a la rareté « unique »`);
    if (it.minLevel !== undefined) assert(Number.isInteger(it.minLevel) && it.minLevel >= 1 && it.minLevel <= rules.progression.maxLevel, `objet ${it.id} : minLevel invalide`);
    if (it.icon) assert(Array.isArray(it.icon) && typeof it.icon[0] === 'string', `objet ${it.id} : icon = [forme, couleurs]`);
  }
  for (const n of rules.mastery?.nodes ?? []) assert(n.id && n.max > 0 && Object.keys(n.mods).length, `maîtrise : nœud ${n.id} incomplet`);
  for (const [id, ev] of Object.entries(rules.mystery?.events ?? {})) assert(ev.name && ev.weight > 0, `événement mystère ${id} incomplet`);
  if (rules.enchant) assert(rules.enchant.chance.length === rules.enchant.max, 'enchant.chance : une valeur par niveau');
  for (const [k, w] of Object.entries(items.typeWeights)) assert(k === 'consumable' || GEAR.includes(k), `typeWeights : type inconnu ${k}`);
  if (rules.affinity) {
    for (const cls of Object.keys(classes)) {
      assert(Object.values(rules.affinity.families).some((l) => l.includes(cls)), `affinité : classe ${cls} sans famille`);
      assert(rules.affinity.domains[cls] && rules.affinity.weaponSkills[cls], `affinité : domaine ou compétence d'arme manquant pour ${cls}`);
      const ws = rules.affinity.weaponSkills[cls];
      for (const [k, v] of Object.entries(ws)) if (Array.isArray(v)) assert(v.length === ws.maxRank, `compétence d'arme ${ws.id} : ${k} doit avoir ${ws.maxRank} valeurs`);
    }
  }
  for (const d of rules.dons?.list ?? []) {
    assert(d.id && d.name && rules.dons.rarityWeights[d.rarity] !== undefined, `don ${d.id} incomplet`);
    for (const k of Object.keys(d.mods)) assert(rules.mods.names[k], `don ${d.id} : bonus sans libellé ${k}`);
  }
  for (const it of items.items) for (const k of Object.keys(it.mods ?? {})) assert(rules.mods.names[k], `objet ${it.id} : bonus sans libellé ${k}`);
  if (rules.dons) assert(items.items.some((i) => i.id === rules.dons.rerollItem), 'dons : objet de nouveau tirage inconnu');
  for (const [id, b] of Object.entries(enemies.bosses)) {
    assert(enemies.bossRarities.order.includes(b.rarity) && ranks.includes(b.minRank), `boss ${id} : rareté ou rang invalide`);
    for (const ph of ['1', '2']) {
      for (const a of b.phases[ph] ?? []) if (a.id === 'invocation') assert(enemies.types[a.type], `boss ${id} : invocation inconnue ${a.type}`);
    }
  }
  for (const r of ranks) assert(Object.values(enemies.bosses).some((b) => b.minRank === 'E' || ranks.indexOf(b.minRank) <= ranks.indexOf(r)), `aucun boss pour le rang ${r}`);
  for (const c of Object.values(classes)) {
    assert(typeof c.speed === 'number', 'vitesse de classe manquante');
    assert(Array.isArray(c.paths) && c.paths.length === 2 && c.paths.every((t) => t.length === 2), 'deux voies par palier d\'évolution');
  }
  const sumSalle = Object.values(items.rarities).reduce((s, r) => s + r.chanceSalle, 0);
  const sumBoss = Object.values(items.rarities).reduce((s, r) => s + r.chanceBoss, 0);
  assert(Math.abs(sumSalle - 1) < 1e-9 && Math.abs(sumBoss - 1) < 1e-9, 'les chances de rareté doivent sommer à 100 %');
  const equip = items.items.filter((i) => GEAR.includes(i.type));
  for (const r of items.rarityOrder) assert(items.items.some((i) => i.type === 'relic' && i.rarity === r), `relique manquante de rareté ${r}`);
  const cons = items.items.filter((i) => i.type === 'consumable');
  assert(cons.length === 2, '2 consommables attendus');
  assert(new Set(items.items.map((i) => i.id)).size === items.items.length, 'identifiants d\'objets en double');
  for (const [r, c] of Object.entries(rules.crafting?.costs ?? {})) {
    assert(items.rarityOrder.indexOf(r) >= 0 && items.rarityOrder.indexOf(r) < items.rarityOrder.length - 1, `fusion : rareté ${r} sans rareté supérieure`);
    for (const k of Object.keys(c)) assert(k === 'gold' || items.items.some((i) => i.id === k && i.type === 'material'), `fusion : matériau inconnu ${k}`);
  }
  for (const cls of Object.keys(classes)) {
    for (const type of GEAR) {
      for (const r of items.rarityOrder) {
        assert(equip.some((i) => i.class === cls && i.type === type && i.rarity === r), `objet manquant ${cls}/${type}/${r}`);
      }
    }
  }
  return true;
}

export function buildIndexes(raw) {
  const itemsById = new Map(raw.items.items.map((i) => [i.id, i]));
  const equipmentBy = {}; // equipmentBy[cls][type][rarity] = objet de base (niveau 1)
  const bandsBy = {}; // bandsBy[cls][type][rarity] = objets de toutes les gammes de niveau, triés par niveau requis
  const GEAR = ['weapon', 'offhand', 'helmet', 'armor', 'legs'];
  for (const it of raw.items.items) {
    if (!GEAR.includes(it.type) || it.unique) continue;
    ((bandsBy[it.class] ??= {})[it.type] ??= {});
    (bandsBy[it.class][it.type][it.rarity] ??= []).push(it);
    if ((it.minLevel ?? 1) > 1) continue;
    equipmentBy[it.class] ??= {};
    equipmentBy[it.class][it.type] ??= {};
    equipmentBy[it.class][it.type][it.rarity] = it;
  }
  for (const byType of Object.values(bandsBy)) for (const byR of Object.values(byType)) for (const l of Object.values(byR)) l.sort((a, b) => (a.minLevel ?? 1) - (b.minLevel ?? 1));
  const uniques = raw.items.items.filter((i) => i.unique);
  const relicsBy = {};
  for (const it of raw.items.items) if (it.type === 'relic' && !it.unique) (relicsBy[it.rarity] ??= []).push(it);
  return { ...raw, itemsById, equipmentBy, bandsBy, relicsBy, uniques };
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
    enemies: {
      types: data.enemies.types,
      biomes: data.enemies.biomes,
      elites: { affixes: data.enemies.elites.affixes },
      bossRarities: { names: data.enemies.bossRarities.names, colors: data.enemies.bossRarities.colors, order: data.enemies.bossRarities.order },
      bosses: Object.fromEntries(Object.entries(data.enemies.bosses).map(([id, b]) => [id, { name: b.name, title: b.title, rarity: b.rarity, sprite: b.sprite, palette: b.palette, radius: b.radius, minRank: b.minRank }])),
    },
    items: { rarities: data.items.rarities, rarityOrder: data.items.rarityOrder, items: data.items.items },
    rules: {
      crafting: data.rules.crafting,
      chests: { kinds: Object.fromEntries(Object.entries(data.rules.chests.kinds).map(([k, v]) => [k, { name: v.name }])) },
      mods: { names: data.rules.mods.names, flat: data.rules.mods.flat, respecCost: data.rules.mods.respecCost },
      tiers: data.rules.tiers,
      party: data.rules.party,
      mastery: data.rules.mastery,
      enchant: data.rules.enchant,
      mystery: data.rules.mystery,
      dons: data.rules.dons,
      affinity: data.rules.affinity,
      backpack: data.rules.backpack,
      ai: { names: data.rules.ai?.names },
      blessings: data.rules.blessings,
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
