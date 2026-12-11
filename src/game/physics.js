// Collisions sur grille de cases, ligne de vue et champ de distances (déplacement des ennemis).

export function isBlocked(room, x, y) {
  if (x < 0 || y < 0 || x >= room.width || y >= room.height) return true;
  return room.blocked[Math.floor(y)][Math.floor(x)];
}

export function circleBlocked(room, x, y, r) {
  if (x - r < 0 || y - r < 0 || x + r > room.width || y + r > room.height) return true;
  const x0 = Math.floor(x - r);
  const x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r);
  const y1 = Math.floor(y + r);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (!room.blocked[cy]?.[cx]) continue;
      // distance du centre du cercle au rectangle de la case
      const nx = Math.max(cx, Math.min(x, cx + 1));
      const ny = Math.max(cy, Math.min(y, cy + 1));
      if ((nx - x) ** 2 + (ny - y) ** 2 < r * r) return true;
    }
  }
  return false;
}

const NUDGES = [0.04, 0.08, 0.12, 0.16, 0.2];

/**
 * Un pas sur un axe ; s'il est bloqué alors que l'autre axe ne bouge pas, on « contourne le coin » :
 * petit décalage perpendiculaire (≤ 0,2 case) s'il libère le passage. Évite de rester accroché à l'angle d'un bloc.
 */
function axisStep(room, ent, sx, sy, r, slide) {
  if (!circleBlocked(room, ent.x + sx, ent.y + sy, r)) { ent.x += sx; ent.y += sy; return true; }
  if (!slide) return false;
  const len = Math.abs(sx + sy);
  for (const o of NUDGES) {
    for (const sign of [1, -1]) {
      const ox = sx === 0 ? o * sign : 0;
      const oy = sy === 0 ? o * sign : 0;
      if (!circleBlocked(room, ent.x + ox, ent.y + oy, r) && !circleBlocked(room, ent.x + ox + sx, ent.y + oy + sy, r)) {
        // glisse vers l'ouverture (au plus la longueur du pas) sans traverser l'obstacle
        const k = Math.min(1, len / o);
        ent.x += ox * k;
        ent.y += oy * k;
        return false;
      }
    }
  }
  return false;
}

/** Déplace une entité circulaire en glissant le long des obstacles (axes séparés, pas de 0,1 case). */
export function moveCircle(room, ent, dx, dy, r) {
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / 0.1));
  const sx = dx / steps;
  const sy = dy / steps;
  let movedAll = true;
  for (let i = 0; i < steps; i++) {
    // glissement de coin seulement pour un déplacement (presque) dans l'axe
    if (sx !== 0 && !axisStep(room, ent, sx, 0, r, Math.abs(sy) < Math.abs(sx) * 0.2)) movedAll = false;
    if (sy !== 0 && !axisStep(room, ent, 0, sy, r, Math.abs(sx) < Math.abs(sy) * 0.2)) movedAll = false;
  }
  return movedAll;
}

/**
 * Filet de sécurité : si une entité chevauche un obstacle (apparition, poussée), on la replace
 * sur la position libre la plus proche (anneaux de 0,1 à 3 cases, 16 directions).
 */
export function resolveStuck(room, ent, r) {
  if (!circleBlocked(room, ent.x, ent.y, r)) return false;
  for (let d = 0.1; d <= 3; d += 0.1) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = ent.x + Math.cos(a) * d;
      const y = ent.y + Math.sin(a) * d;
      if (!circleBlocked(room, x, y, r)) { ent.x = x; ent.y = y; return true; }
    }
  }
  return false;
}

export function lineOfSight(room, x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(d / 0.25));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isBlocked(room, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
  }
  return true;
}

const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** BFS multi-sources depuis les cases des cibles (8 directions, sans couper les coins). */
export function flowField(room, targets) {
  const { width: w, height: h } = room;
  const dist = new Int16Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (const t of targets) {
    const cx = Math.floor(t.x);
    const cy = Math.floor(t.y);
    if (cx < 0 || cy < 0 || cx >= w || cy >= h || room.blocked[cy][cx]) continue;
    const k = cy * w + cx;
    if (dist[k] === -1) { dist[k] = 0; queue[tail++] = k; }
  }
  while (head < tail) {
    const k = queue[head++];
    const x = k % w;
    const y = (k - x) / w;
    for (const [dx, dy] of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || room.blocked[ny][nx]) continue;
      if (dx !== 0 && dy !== 0 && (room.blocked[y][nx] || room.blocked[ny][x])) continue;
      const nk = ny * w + nx;
      if (dist[nk] === -1) { dist[nk] = dist[k] + 1; queue[tail++] = nk; }
    }
  }
  return dist;
}

/**
 * Prochaine case à viser en suivant le champ : descente (vers les cibles) ou montée (fuite).
 * Retourne le centre de la case choisie, ou null.
 */
export function flowStep(room, field, x, y, ascend = false) {
  const { width: w, height: h } = room;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const here = field[cy * w + cx];
  let best = null;
  let bestVal = here === -1 ? (ascend ? -Infinity : Infinity) : here;
  for (const [dx, dy] of NEIGHBORS) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h || room.blocked[ny][nx]) continue;
    if (dx !== 0 && dy !== 0 && (room.blocked[cy][nx] || room.blocked[ny][cx])) continue;
    const v = field[ny * w + nx];
    if (v === -1) continue;
    if (ascend ? v > bestVal : v < bestVal) { bestVal = v; best = { x: nx + 0.5, y: ny + 0.5 }; }
  }
  return best;
}

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalize(x, y) {
  const d = Math.hypot(x, y);
  return d > 1e-9 ? { x: x / d, y: y / d } : { x: 0, y: 0 };
}

export function angleBetween(ax, ay, bx, by) {
  const dot = ax * bx + ay * by;
  const d = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (d < 1e-9) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot / d)));
}
