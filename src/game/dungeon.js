// Génération du donjon depuis une graine (section 7).
// Une même graine (et le même portail choisi) redonne la même salle : taille, biome, obstacles,
// meutes de monstres, élites, coffres et boss.
import { createRng, deriveSeed } from './rng.js';

export function makeGrid(width, height, obstacles) {
  const blocked = Array.from({ length: height }, () => new Array(width).fill(false));
  for (const o of obstacles) {
    for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) blocked[y][x] = true;
  }
  return blocked;
}

function freeCellsConnected(blocked) {
  const h = blocked.length;
  const w = blocked[0].length;
  let start = null;
  let free = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!blocked[y][x]) { free++; start ??= [x, y]; }
  if (!start) return false;
  const seen = new Set([start[1] * w + start[0]]);
  const queue = [start];
  while (queue.length) {
    const [x, y] = queue.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || blocked[ny][nx]) continue;
      const k = ny * w + nx;
      if (!seen.has(k)) { seen.add(k); queue.push([nx, ny]); }
    }
  }
  return seen.size === free;
}

function overlaps(a, b, margin = 0) {
  return a.x - margin < b.x + b.w && a.x + a.w + margin > b.x && a.y - margin < b.y + b.h && a.y + a.h + margin > b.y;
}

export const rankIndex = (data, r) => data.rules.gates.ranks.indexOf(r);

/** Taille d'une salle : tirée dans les intervalles des règles (salles de boss : taille fixe). */
export function roomSize(seed, index, data, isBoss, rank) {
  const d = data.rules.dungeon;
  if (isBoss) return { width: d.bossRoom.width, height: d.bossRoom.height };
  const rng = createRng(deriveSeed(seed, 'size', index, rank ?? '-'));
  const pick = (v) => (Array.isArray(v) ? rng.int(v[0], v[1]) : v);
  return { width: pick(d.room.width), height: pick(d.room.height) };
}

/**
 * Portails de sortie d'une salle (2 ou 3, classés de E à S). La difficulté du donjon
 * pondère le tirage des rangs ; les portails sont triés du plus facile (en haut) au plus dur.
 */
export function rollDoors(seed, index, data, opts = {}, size = null) {
  const { difficulty, rank } = opts;
  const gates = data.rules.gates;
  const { width, height } = size ?? roomSize(seed, index, data, false, rank);
  const diff = gates.difficulties[difficulty] ?? gates.difficulties[gates.default];
  const rng = createRng(deriveSeed(seed, 'doors', index, rank ?? '-'));
  const n = rng.int(gates.exits[0], gates.exits[1]);
  const weights = Object.fromEntries(Object.entries(diff.weights).filter(([, w]) => w > 0));
  const ranks = [];
  for (let tries = 0; ranks.length < n && tries < 40; tries++) {
    const r = rng.weighted(weights);
    if (!ranks.includes(r) || tries >= 30) ranks.push(r);
  }
  ranks.sort((a, b) => gates.ranks.indexOf(a) - gates.ranks.indexOf(b));
  const toBoss = index + 1 >= (opts.rooms ?? data.rules.dungeon.rooms);
  // portail mystère (jamais vers le boss) : événement à butin unique, placé en bas
  const doors = ranks.map((r) => ({ rank: r }));
  const M = data.rules.mystery;
  if (M && !toBoss && rng.chance(Math.min(0.9, (M.doorChance ?? 0) + (opts.mysteryBonus ?? 0)))) {
    const event = rng.weighted(Object.fromEntries(Object.entries(M.events).map(([id, ev]) => [id, ev.weight])));
    doors.push({ rank: rng.pick(ranks), mystery: event });
  }
  return doors.map((d, i) => {
    const c = Math.floor((height * (i + 1)) / (doors.length + 1));
    return { x: width - 1, y: c - 1, w: 1, h: 2, rank: d.rank, boss: toBoss, ...(d.mystery ? { mystery: d.mystery } : {}) };
  });
}

/** Biome de la salle (décor et famille de monstres), selon le rang du portail. */
export function pickBiome(rng, data, rank) {
  const ri = rankIndex(data, rank ?? 'D');
  const pool = Object.fromEntries(Object.entries(data.enemies.biomes)
    .filter(([, b]) => rankIndex(data, b.minRank) <= Math.max(0, ri))
    .map(([id, b]) => [id, b.weight]));
  return rng.weighted(pool);
}

/**
 * Boss de la salle finale : la rareté est tirée selon le rang du portail (les boss mythiques et la
 * « calamité » légendaire sont rarissimes), puis un boss de cette rareté accessible à ce rang.
 */
export function pickBoss(seed, data, rank, rarityBoost = 1) {
  const rng = createRng(deriveSeed(seed, 'boss', rank ?? '-'));
  const br = data.enemies.bossRarities;
  const ri = rankIndex(data, rank ?? 'D');
  const eligible = (rarity) => Object.entries(data.enemies.bosses).filter(([, b]) => b.rarity === rarity && rankIndex(data, b.minRank) <= ri);
  // en groupe, les raretés supérieures au commun sont plus probables
  const weights = Object.fromEntries(Object.entries(br.weights[rank] ?? br.weights.D)
    .filter(([r, w]) => w > 0 && eligible(r).length)
    .map(([r, w]) => [r, r === 'commun' ? w : w * rarityBoost]));
  const rarity = rng.weighted(weights);
  const list = eligible(rarity);
  return rng.weighted(Object.fromEntries(list.map(([id, b]) => [id, b.weight ?? 1])));
}

/**
 * Monstres d'une salle : budget de la salle × nombre du portail × taille de la salle × taille du groupe,
 * tirés dans le biome selon leur rang minimal.
 */
function composeRoom(rng, data, index, biome, rank, gate, mult = 1) {
  const ri = rankIndex(data, rank ?? 'D');
  const pool = Object.entries(data.enemies.types).filter(([, t]) => t.biome === biome && t.weight > 0 && rankIndex(data, t.minRank) <= Math.max(0, ri));
  const budgetBase = data.enemies.budget[Math.min(index, data.enemies.budget.length - 1)];
  let budget = Math.round(budgetBase * (gate?.count ?? 1) * mult);
  const heavyMax = 1 + Math.floor(ri / 2);
  const out = [];
  let heavy = 0;
  for (let guard = 0; guard < 90 && budget > 0; guard++) {
    const options = pool.filter(([, t]) => t.cost <= budget && (t.cost < 5 || heavy < heavyMax));
    if (!options.length) break;
    const type = rng.weighted(Object.fromEntries(options.map(([id, t]) => [id, t.weight])));
    const t = data.enemies.types[type];
    if (t.cost >= 5) heavy++;
    budget -= t.cost;
    out.push(type);
  }
  return out;
}

export function generateRoom(seed, index, data, isBoss = false, opts = {}) {
  const rules = data.rules.dungeon;
  const rank = opts.rank ?? null;
  const gate = rank ? data.rules.gates.def[rank] : null;
  const { width, height } = roomSize(seed, index, data, isBoss, rank);
  const rng = createRng(rank ? deriveSeed(seed, 'room', index, rank) : deriveSeed(seed, 'room', index));
  const biome = pickBiome(rng, data, rank);
  const event = !isBoss ? opts.event ?? null : null;
  const doors = isBoss ? [] : rollDoors(seed, index, data, opts, { width, height });
  const door = doors[0] ?? { x: width - 1, y: Math.floor(height / 2) - 1, w: 1, h: 2 };
  const approaches = doors.map((d) => ({ x: width - 3, y: d.y - 1, w: 3, h: 4 }));
  const nearDoor = (o) => approaches.some((a) => overlaps(o, a));
  const safe = { x: 0, y: 0, w: rules.safeZoneWidth, h: height };
  const bossZone = isBoss ? { x: Math.floor(width * 0.7) - 3, y: Math.floor(height / 2) - 3, w: 6, h: 6 } : null;

  const area = width * height;
  const per = rules.obstacles.perArea ?? [0.012, 0.022];
  const target = Math.round(area * rng.float(per[0], per[1]));
  const obstacles = [];
  let attempts = 0;
  while (obstacles.length < target && attempts < 800) {
    attempts++;
    const o = { w: rng.int(1, rules.obstacles.maxWidth), h: rng.int(1, rules.obstacles.maxHeight), x: 0, y: 0 };
    o.x = rng.int(1, width - o.w - 1);
    o.y = rng.int(1, height - o.h - 1);
    if (overlaps(o, safe) || nearDoor(o) || (bossZone && overlaps(o, bossZone))) continue;
    if (obstacles.some((p) => overlaps(o, p, 1))) continue;
    const candidate = [...obstacles, o];
    if (!freeCellsConnected(makeGrid(width, height, candidate))) continue;
    obstacles.push(o);
  }
  const blocked = makeGrid(width, height, obstacles);

  const playerSpawns = [
    { x: 1.5, y: height / 2 - 1.5 },
    { x: 1.5, y: height / 2 + 1.5 },
    { x: 2.5, y: height / 2 - 0.5 },
    { x: 2.5, y: height / 2 + 0.5 },
  ];

  const used = new Set();
  const freeCell = (x, y) => x >= 1 && y >= 1 && x < width - 1 && y < height - 1 && !blocked[y][x] && !used.has(`${x},${y}`) && !nearDoor({ x, y, w: 1, h: 1 });
  const areaMult = ((width * height) / (data.enemies.areaRef ?? width * height)) ** 0.6;
  const eliteChance = Math.min(0.6, (data.enemies.elites.chance[rank] ?? 0) + (opts.eliteBonus ?? 0));
  const affixes = Object.keys(data.enemies.elites.affixes);
  /** Place des meutes de monstres dans les deux tiers droits de la salle. */
  const placePacks = (types, { elite = null, packBase = 0 } = {}) => {
    const out = [];
    const centers = [];
    const cells = [];
    for (let y = 2; y < height - 2; y++) for (let x = Math.floor(width * 0.35); x < width - 3; x++) if (freeCell(x, y)) cells.push({ x, y });
    const shuffled = rng.shuffle(cells);
    const nPacks = Math.max(1, Math.min(shuffled.length, Math.ceil(types.length / 4)));
    for (const c of shuffled) {
      if (centers.length >= nPacks) break;
      if (centers.every((o) => Math.hypot(o.x - c.x, o.y - c.y) >= 5)) centers.push(c);
    }
    for (const c of shuffled) { if (centers.length >= nPacks) break; if (!centers.includes(c)) centers.push(c); }
    types.forEach((type, i) => {
      const pack = i % centers.length;
      const c = centers[pack];
      // case libre la plus proche du centre de la meute (en spirale)
      let spot = null;
      for (let r = 0; r <= Math.max(width, height) && !spot; r++) {
        const ring = [];
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r && freeCell(c.x + dx, c.y + dy)) ring.push({ x: c.x + dx, y: c.y + dy });
        if (ring.length) spot = rng.pick(ring);
      }
      if (!spot) return;
      used.add(`${spot.x},${spot.y}`);
      const s = { type, x: spot.x + 0.5, y: spot.y + 0.5, pack: packBase + pack };
      if (elite === true || (elite === null && eliteChance && rng.chance(eliteChance))) s.elite = rng.pick(affixes);
      out.push(s);
    });
    return out;
  };
  let spawns = [];
  let waves = null;
  const mult = areaMult * (opts.countMult ?? 1);
  const M = data.rules.mystery?.events ?? {};
  if (event === 'tresor') {
    // le gobelin du trésor et quelques gardes du biome
    const guards = composeRoom(rng, data, index, biome, rank, gate, 0.5).slice(0, M.tresor.guards ?? 5);
    spawns = placePacks(guards);
    const cx = Math.floor(width * 0.6);
    const cy = Math.floor(height / 2);
    let spot = null;
    for (let r = 0; r < 8 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) if (freeCell(cx + dx, cy + dy)) spot = { x: cx + dx, y: cy + dy };
    if (spot) { used.add(`${spot.x},${spot.y}`); spawns.push({ type: 'gobelinTresor', x: spot.x + 0.5, y: spot.y + 0.5, pack: 99 }); }
  } else if (event === 'arene') {
    // vagues successives : la suivante apparaît quand la précédente est vaincue
    waves = [];
    for (let w = 0; w < (M.arene.waves ?? 3); w++) {
      const types = composeRoom(rng, data, index + w, biome, rank, gate, mult * (M.arene.waveBudget ?? 1) * (0.7 + 0.25 * w));
      waves.push(placePacks(types, { packBase: w * 10 }));
      used.clear();
    }
    spawns = waves[0];
  } else if (event === 'sanctuaire') {
    const types = composeRoom(rng, data, index, biome, rank, gate, 0.6).slice(0, M.sanctuaire.elites ?? 4);
    spawns = placePacks(types, { elite: true });
  } else if (!isBoss) {
    spawns = placePacks(composeRoom(rng, data, index, biome, rank, gate, mult));
  }

  // coffres (parfois des mimiques !)
  const chests = [];
  const cr = data.rules.chests;
  if (event === 'sanctuaire') {
    // coffre mystère scellé : il s'ouvre une fois les gardiens vaincus
    chests.push({ id: `m${index}`, x: width - 4.5, y: Math.floor(height / 2) + 0.5, kind: 'mystere', locked: true });
  } else if (!isBoss && !event && cr && rank) {
    const [cmin, cmax] = cr.perRoom[rank] ?? [0, 1];
    const n = rng.int(cmin, cmax);
    const kinds = Object.entries(cr.kinds).map(([id, k]) => [id, k.weights[rank] ?? 0]).filter(([, w]) => w > 0);
    const spots = rng.shuffle((() => {
      const out = [];
      for (let y = 1; y < height - 1; y++) for (let x = rules.safeZoneWidth; x < width - 3; x++) {
        if (!freeCell(x, y)) continue;
        // de préférence contre un mur ou un obstacle (recoins)
        const walls = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => blocked[y + dy]?.[x + dx] !== false).length;
        if (walls >= 1) out.push({ x, y });
      }
      return out;
    })());
    for (let i = 0; i < n && i < spots.length; i++) {
      const s = spots[i];
      used.add(`${s.x},${s.y}`);
      const kind = rng.weighted(Object.fromEntries(kinds));
      const mimic = kind !== 'systeme' && rng.chance(cr.mimicChance[rank] ?? 0);
      chests.push({ id: `c${index}-${i}`, x: s.x + 0.5, y: s.y + 0.5, kind, ...(mimic ? { mimic: true } : {}) });
    }
  }

  return {
    index,
    isBoss,
    width,
    height,
    biome,
    obstacles,
    blocked,
    door,
    doors,
    rank,
    playerSpawns,
    spawns,
    waves,
    event,
    chests,
    boss: isBoss ? pickBoss(seed, data, rank, opts.bossRarity ?? 1) : null,
    bossSpawn: isBoss ? { x: Math.floor(width * 0.7), y: height / 2 } : null,
  };
}

/** Donjon « en ligne droite » (sans choix de portail) : sert aux tests et aux aperçus. */
export function generateDungeon(seed, data, opts = {}) {
  const rooms = [];
  const n = opts.rooms ?? data.rules.dungeon.rooms;
  for (let i = 0; i < n; i++) rooms.push(generateRoom(seed, i, data, false, opts));
  rooms.push(generateRoom(seed, n, data, true, opts));
  return { seed, rooms };
}

/** Version envoyée au client (sans la grille, qu'il reconstruit depuis les obstacles ; coffres piégés masqués). */
export function publicRoom(room) {
  const { blocked, waves, ...rest } = room;
  return { ...rest, chests: (room.chests ?? []).map(({ mimic, ...c }) => c) };
}
