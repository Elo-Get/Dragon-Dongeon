// Génération du donjon depuis une graine (section 7).
// Une même graine redonne le même donjon : obstacles, points d'apparition, positions.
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

/**
 * Portails de sortie d'une salle (2 ou 3, classés de E à S). La difficulté du donjon
 * pondère le tirage des rangs ; les portails sont triés du plus facile (en haut) au plus dur.
 */
export function rollDoors(seed, index, data, { difficulty, rank } = {}) {
  const gates = data.rules.gates;
  const { width, height } = data.rules.dungeon.room;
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
  const toBoss = index + 1 >= data.rules.dungeon.rooms;
  return ranks.map((r, i) => {
    const c = Math.floor((height * (i + 1)) / (n + 1));
    return { x: width - 1, y: c - 1, w: 1, h: 2, rank: r, boss: toBoss };
  });
}

/** Nombre d'ennemis d'un type selon le rang du portail (au moins 1 si la salle en prévoit). */
function scaledCount(n, gate) {
  if (!n || !gate) return n;
  return Math.max(1, Math.round(n * gate.count));
}

export function generateRoom(seed, index, data, isBoss = false, opts = {}) {
  const rules = data.rules.dungeon;
  const size = isBoss ? rules.bossRoom : rules.room;
  const { width, height } = size;
  const rank = opts.rank ?? null;
  const gate = rank ? data.rules.gates.def[rank] : null;
  const rng = createRng(rank ? deriveSeed(seed, 'room', index, rank) : deriveSeed(seed, 'room', index));
  const doors = isBoss ? [] : rollDoors(seed, index, data, opts);
  const door = doors[0] ?? { x: width - 1, y: Math.floor(height / 2) - 1, w: 1, h: 2 };
  const approaches = doors.map((d) => ({ x: width - 3, y: d.y - 1, w: 3, h: 4 }));
  const doorApproach = approaches[0] ?? { x: width - 3, y: door.y - 1, w: 3, h: 4 };
  const nearDoor = (o) => approaches.some((a) => overlaps(o, a));
  const safe = { x: 0, y: 0, w: rules.safeZoneWidth, h: height };
  const bossZone = isBoss ? { x: Math.floor(width * 0.7) - 2, y: Math.floor(height / 2) - 2, w: 4, h: 4 } : null;

  const target = rng.int(rules.obstacles.min, rules.obstacles.max);
  const obstacles = [];
  let attempts = 0;
  while (obstacles.length < target && attempts < 500) {
    attempts++;
    const o = {
      w: rng.int(1, rules.obstacles.maxWidth),
      h: rng.int(1, rules.obstacles.maxHeight),
      x: 0,
      y: 0,
    };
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

  const spawns = [];
  if (!isBoss) {
    const composition = data.enemies.rooms[index];
    // Cellules libres dans la moitié droite, mélangées de façon déterministe.
    const cells = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = Math.floor(width / 2); x < width - 2; x++) {
        if (!blocked[y][x] && !nearDoor({ x, y, w: 1, h: 1 })) cells.push({ x, y });
      }
    }
    const shuffled = rng.shuffle(cells);
    // Les prêtres apparaissent au fond (cellules les plus à droite), derrière les autres.
    const back = shuffled.slice().sort((a, b) => b.x - a.x);
    const used = new Set();
    const take = (pool) => {
      const c = pool.find((cell) => !used.has(`${cell.x},${cell.y}`));
      used.add(`${c.x},${c.y}`);
      return { x: c.x + 0.5, y: c.y + 0.5 };
    };
    for (let i = 0; i < scaledCount(composition.pretreCendres, gate); i++) spawns.push({ type: 'pretreCendres', ...take(back) });
    for (let i = 0; i < scaledCount(composition.brulegriffe, gate); i++) spawns.push({ type: 'brulegriffe', ...take(shuffled) });
    for (let i = 0; i < scaledCount(composition.archerCendre, gate); i++) spawns.push({ type: 'archerCendre', ...take(shuffled) });
  }

  return {
    index,
    isBoss,
    width,
    height,
    obstacles,
    blocked,
    door,
    doors,
    rank,
    playerSpawns,
    spawns,
    bossSpawn: isBoss ? { x: Math.floor(width * 0.7), y: height / 2 } : null,
  };
}

/** Donjon « en ligne droite » (sans choix de portail) : sert aux tests et aux aperçus. */
export function generateDungeon(seed, data, opts = {}) {
  const rooms = [];
  for (let i = 0; i < data.rules.dungeon.rooms; i++) rooms.push(generateRoom(seed, i, data, false, opts));
  rooms.push(generateRoom(seed, data.rules.dungeon.rooms, data, true, opts));
  return { seed, rooms };
}

/** Version envoyée au client (sans la grille, qu'il reconstruit depuis les obstacles). */
export function publicRoom(room) {
  const { blocked, ...rest } = room;
  return rest;
}
