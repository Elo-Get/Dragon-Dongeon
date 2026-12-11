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

/** Nombre d'étages d'une salle (1 à 3) : plus fréquent derrière les portails de haut rang. */
export function rollFloors(seed, index, data, rank) {
  const F = data.rules.dungeon.floors;
  if (!F) return 1;
  const rng = createRng(deriveSeed(seed, 'floors', index, rank ?? '-'));
  if (!rng.chance(F.chance?.[rank] ?? 0)) return 1;
  return rng.chance(F.deep ?? 0) ? Math.min(3, F.max ?? 3) : 2;
}

/**
 * Forme de la salle : grille de cases « vides » (gouffres, murs épais) taillée dans le rectangle.
 * Formes : rect, L, croix, ovale, caverne (automate cellulaire), anneau (fosse centrale), octogone,
 * couloirs (galeries), losange. La zone d'apparition et les abords des portails restent toujours libres.
 */
export function carveShape(rng, shape, width, height) {
  const v = Array.from({ length: height }, () => new Array(width).fill(false));
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const set = (x0, y0, x1, y1) => { for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) v[y][x] = true; };
  switch (shape) {
    case 'L': {
      const cw = Math.round(width * rng.float(0.3, 0.42));
      const ch = Math.round(height * rng.float(0.32, 0.42));
      const top = rng.chance(0.5);
      const right = rng.chance(0.6);
      set(right ? width - cw : 0, top ? 0 : height - ch, right ? width : cw, top ? ch : height);
      break;
    }
    case 'croix': {
      const cw = Math.round(width * rng.float(0.22, 0.3));
      const ch = Math.round(height * rng.float(0.26, 0.33));
      set(0, 0, cw, ch); set(width - cw, 0, width, ch); set(0, height - ch, cw, height); set(width - cw, height - ch, width, height);
      break;
    }
    case 'ovale':
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (((x - cx) / (width / 2)) ** 2 + ((y - cy) / (height / 2)) ** 2 > 1) v[y][x] = true;
      break;
    case 'losange':
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (Math.abs(x - cx) / (width / 2 + 3) + Math.abs(y - cy) / (height / 2 + 3) > 1) v[y][x] = true;
      break;
    case 'octogone': {
      const k = Math.round(Math.min(width, height) * rng.float(0.22, 0.3));
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const dx = Math.min(x, width - 1 - x);
        const dy = Math.min(y, height - 1 - y);
        if (dx + dy < k) v[y][x] = true;
      }
      break;
    }
    case 'anneau': {
      const rx = width * rng.float(0.14, 0.2);
      const ry = height * rng.float(0.16, 0.22);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) v[y][x] = true;
      break;
    }
    case 'couloirs': {
      // deux murs épais horizontaux percés de passages : trois galeries parallèles
      for (const fy of [0.33, 0.66]) {
        const y0 = Math.round(height * fy) - 1;
        const x0 = Math.round(width * 0.18);
        const x1 = Math.round(width * 0.85);
        set(x0, y0, x1, y0 + 2);
        const gaps = rng.int(2, 3);
        for (let g = 0; g < gaps; g++) {
          const gx = rng.int(x0 + 2, x1 - 4);
          for (let y = y0; y < y0 + 2; y++) for (let x = gx; x < gx + 3; x++) v[y][x] = false;
        }
      }
      break;
    }
    case 'caverne': {
      // automate cellulaire : 4 passes de lissage (une case devient roche si 5 voisines au moins le sont)
      let g = v.map((row, y) => row.map((_, x) => x === 0 || y === 0 || x === width - 1 || y === height - 1 || rng.chance(0.4)));
      for (let pass = 0; pass < 4; pass++) {
        g = g.map((row, y) => row.map((_, x) => {
          let n = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (g[y + dy]?.[x + dx] ?? true) n++;
          return n >= 5;
        }));
      }
      // la bordure extérieure reste praticable (les murs de la salle suffisent)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) v[y][x] = g[y][x] && x > 0 && y > 0 && x < width - 1 && y < height - 1;
      break;
    }
    default:
      break;
  }
  return v;
}

/** Fusionne les cases vides en rectangles (lignes, puis empilement vertical des lignes identiques). */
export function voidRects(v) {
  const rows = [];
  for (let y = 0; y < v.length; y++) {
    for (let x = 0; x < v[0].length;) {
      if (!v[y][x]) { x++; continue; }
      let x1 = x;
      while (x1 < v[0].length && v[y][x1]) x1++;
      rows.push({ x, y, w: x1 - x, h: 1 });
      x = x1;
    }
  }
  const out = [];
  const open = new Map();
  for (const r of rows) {
    const key = `${r.x},${r.w}`;
    const prev = open.get(key);
    if (prev && prev.y + prev.h === r.y) prev.h++;
    else { const n = { ...r, v: 1 }; out.push(n); open.set(key, n); }
  }
  return out;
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
  const floor = opts.floor ?? 0;
  const event0 = !isBoss ? opts.event ?? null : null;
  const floors = isBoss || event0 ? 1 : rollFloors(seed, index, data, rank);
  const lastFloor = floor >= floors - 1;
  const size0 = roomSize(seed, index, data, isBoss, rank);
  // les étages inférieurs ont leur propre taille (un peu plus petits ou plus grands)
  const fr = floor ? createRng(deriveSeed(seed, 'fsize', index, floor)) : null;
  const width = fr ? Math.max(28, size0.width + fr.int(-4, 4)) : size0.width;
  const height = fr ? Math.max(20, size0.height + fr.int(-3, 3)) : size0.height;
  const rng = createRng(rank ? deriveSeed(seed, 'room', index, rank, ...(floor ? [floor] : [])) : deriveSeed(seed, 'room', index));
  const biome = floor && opts.biome ? opts.biome : pickBiome(rng, data, rank);
  const event = floor ? null : event0;
  const doors = isBoss || !lastFloor ? [] : rollDoors(seed, index, data, opts, { width, height });
  // forme de la salle (les salles d'événement mystère gardent une forme simple et lisible)
  const S = rules.shapes;
  const shape = S ? (event ? 'rect' : rng.weighted(isBoss ? S.boss : S.weights)) : 'rect';
  const mask = carveShape(rng, shape, width, height);
  const midY = Math.floor(height / 2);
  for (let y = midY - 3; y <= midY + 3; y++) for (let x = 0; x < rules.safeZoneWidth + 1; x++) if (mask[y]) mask[y][x] = false;
  // couloir d'accès à chaque portail : on creuse vers l'intérieur jusqu'à rejoindre la salle
  for (const d of doors) {
    for (let x = width - 1; x >= 0; x--) {
      const inside = x < width - 3 && [d.y, d.y + 1].every((y) => !mask[y]?.[x]);
      for (let y = d.y - 1; y <= d.y + 2; y++) if (mask[y]) mask[y][x] = false;
      if (inside) break;
    }
  }
  if (isBoss) for (let y = midY - 4; y <= midY + 4; y++) for (let x = Math.floor(width * 0.7) - 4; x <= Math.floor(width * 0.7) + 4; x++) if (mask[y]?.[x] !== undefined) mask[y][x] = false;
  // tout ce qui n'est pas relié à la zone d'apparition devient du vide (pas de poche inaccessible)
  {
    const seen = new Set([`1,${midY}`]);
    const q = [[1, midY]];
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || mask[ny][nx] || seen.has(`${nx},${ny}`)) continue;
        seen.add(`${nx},${ny}`);
        q.push([nx, ny]);
      }
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (!mask[y][x] && !seen.has(`${x},${y}`)) mask[y][x] = true;
  }
  const voids = voidRects(mask);
  const door = doors[0] ?? { x: width - 1, y: Math.floor(height / 2) - 1, w: 1, h: 2 };
  const approaches = doors.map((d) => ({ x: width - 3, y: d.y - 1, w: 3, h: 4 }));
  const nearDoor = (o) => approaches.some((a) => overlaps(o, a));
  const safe = { x: 0, y: 0, w: rules.safeZoneWidth, h: height };
  const bossZone = isBoss ? { x: Math.floor(width * 0.7) - 3, y: Math.floor(height / 2) - 3, w: 6, h: 6 } : null;

  let freeArea = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (!mask[y][x]) freeArea++;
  const per = rules.obstacles.perArea ?? [0.012, 0.022];
  const target = Math.round(freeArea * rng.float(per[0], per[1]) * (shape === 'caverne' ? 0.4 : 1));
  const obstacles = [];
  const nearVoid = (o) => {
    for (let y = o.y - 1; y <= o.y + o.h; y++) for (let x = o.x - 1; x <= o.x + o.w; x++) if (mask[y]?.[x]) return true;
    return false;
  };
  let attempts = 0;
  while (obstacles.length < target && attempts < 800) {
    attempts++;
    const o = { w: rng.int(1, rules.obstacles.maxWidth), h: rng.int(1, rules.obstacles.maxHeight), x: 0, y: 0 };
    o.x = rng.int(1, width - o.w - 1);
    o.y = rng.int(1, height - o.h - 1);
    if (overlaps(o, safe) || nearDoor(o) || (bossZone && overlaps(o, bossZone)) || nearVoid(o)) continue;
    if (obstacles.some((p) => overlaps(o, p, 1))) continue;
    const candidate = [...voids, ...obstacles, o];
    if (!freeCellsConnected(makeGrid(width, height, candidate))) continue;
    obstacles.push(o);
  }
  const allObstacles = [...voids, ...obstacles];
  const blocked = makeGrid(width, height, allObstacles);

  const playerSpawns = [
    { x: 1.5, y: height / 2 - 1.5 },
    { x: 1.5, y: height / 2 + 1.5 },
    { x: 2.5, y: height / 2 - 0.5 },
    { x: 2.5, y: height / 2 + 0.5 },
  ];

  const used = new Set();
  const freeCell = (x, y) => x >= 1 && y >= 1 && x < width - 1 && y < height - 1 && !blocked[y][x] && !used.has(`${x},${y}`) && !nearDoor({ x, y, w: 1, h: 1 });
  const roomy = (x, y) => freeCell(x, y) && [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => blocked[y + dy]?.[x + dx] === false));
  const areaMult = (freeArea / (data.enemies.areaRef ?? freeArea)) ** 0.6 * (1 + 0.12 * floor);
  const eliteChance = Math.min(0.6, (data.enemies.elites.chance[rank] ?? 0) + (opts.eliteBonus ?? 0));
  const affixes = Object.keys(data.enemies.elites.affixes);
  /** Place des meutes de monstres dans les deux tiers droits de la salle. */
  const placePacks = (types, { elite = null, packBase = 0 } = {}) => {
    const out = [];
    const centers = [];
    const cells = [];
    for (let y = 2; y < height - 2; y++) for (let x = Math.floor(width * 0.35); x < width - 3; x++) if (freeCell(x, y)) cells.push({ x, y });
    if (!cells.length) for (let y = 1; y < height - 1; y++) for (let x = rules.safeZoneWidth; x < width - 1; x++) if (freeCell(x, y)) cells.push({ x, y });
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
      // d'abord une case dégagée (8 voisines libres : aucun gros monstre collé à un mur), sinon une case libre
      let spot = null;
      for (const ok of [roomy, freeCell]) {
        for (let r = 0; r <= Math.max(width, height) && !spot; r++) {
          const ring = [];
          for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r && ok(c.x + dx, c.y + dy)) ring.push({ x: c.x + dx, y: c.y + dy });
          if (ring.length) spot = rng.pick(ring);
        }
        if (spot) break;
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
      chests.push({ id: `c${index}${floor ? `f${floor}` : ''}-${i}`, x: s.x + 0.5, y: s.y + 0.5, kind, ...(mimic ? { mimic: true } : {}) });
    }
  }

  // escalier vers l'étage inférieur : sur une case libre 2×2, dans la moitié droite
  let stairs = null;
  if (!lastFloor) {
    const cand = [];
    for (let y = 2; y < height - 3; y++) for (let x = Math.floor(width * 0.55); x < width - 3; x++) {
      if ([[0, 0], [1, 0], [0, 1], [1, 1]].every(([dx, dy]) => freeCell(x + dx, y + dy))) cand.push({ x, y });
    }
    cand.sort((a, b) => Math.abs(a.y + 1 - height / 2) - Math.abs(b.y + 1 - height / 2) || b.x - a.x);
    const pick = cand[Math.min(cand.length - 1, rng.int(0, 5))] ?? { x: width - 4, y: midY - 1 };
    stairs = { x: pick.x + 1, y: pick.y + 1 };
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) used.add(`${pick.x + dx},${pick.y + dy}`);
  }
  // décor (sans collision) : tapis, ossements, éboulis, flaques, mousse, runes, torches, braseros, estrades, escaliers décoratifs
  const decor = [];
  const DK = { bones: 4, rubble: 4, puddle: 2, moss: 3, runes: 1, cracks: 3, torch: 5, brazier: 1, rug: 1, dais: 1, steps: 1, banner: 2, crystal: 2 };
  const nDecor = Math.round(freeArea * (rules.decor?.perArea ?? 0.03));
  for (let i = 0, tries = 0; i < nDecor && tries < nDecor * 8; tries++) {
    const x = rng.int(1, width - 2);
    const y = rng.int(1, height - 2);
    if (blocked[y][x]) continue;
    const k = rng.weighted(DK);
    const wallSide = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => blocked[y + dy]?.[x + dx] !== false);
    if ((k === 'torch' || k === 'banner' || k === 'steps') && !wallSide) continue;
    if ((k === 'rug' || k === 'dais') && ![[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]].every(([dx, dy]) => blocked[y + dy]?.[x + dx] === false)) continue;
    decor.push({ k, x, y, ...(wallSide ? { d: wallSide } : {}), s: rng.int(0, 99) });
    i++;
  }
  return {
    index,
    isBoss,
    width,
    height,
    biome,
    shape,
    floor,
    floors,
    stairs,
    decor,
    obstacles: allObstacles,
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
