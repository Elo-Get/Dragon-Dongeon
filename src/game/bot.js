// Bot simple qui joue à partir de l'instantané diffusé (comme un vrai client).
// Utilisé par les tests, le banc de mesure du tick et les tests de charge.
import { flowField, flowStep, lineOfSight } from './physics.js';
import { makeGrid } from './dungeon.js';

/** Construit la grille d'une salle reçue par le réseau (obstacles). */
export function roomGrid(room) {
  return { width: room.width, height: room.height, doors: room.doors ?? [], stairs: room.stairs ?? null, blocked: makeGrid(room.width, room.height, room.obstacles) };
}

function steer(room, me, tx, ty) {
  if (!room || lineOfSight(room, me.x, me.y, tx, ty)) return null;
  const step = flowStep(room, flowField(room, [{ x: tx, y: ty }]), me.x, me.y, false);
  if (!step) return null;
  const dx = step.x - me.x;
  const dy = step.y - me.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}

export function botInput(snap, myId, rng = Math.random, room = null) {
  const me = snap.players.find((p) => p.id === myId);
  if (!me || !me.a) return { move: { x: 0, y: 0 }, attack: false };
  const foes = snap.enemies.map((e) => ({ x: e.x, y: e.y }));
  if (snap.boss) foes.push({ x: snap.boss.x, y: snap.boss.y });
  if (snap.phase === 'stairs' && room?.stairs) {
    // étage terminé : descendre l'escalier
    const { x: tx, y: ty } = room.stairs;
    const dx = tx - me.x;
    const dy = ty - me.y;
    const d = Math.hypot(dx, dy) || 1;
    const path = steer(room, me, tx, ty);
    return { move: d < 0.3 ? { x: 0, y: 0 } : path ?? { x: dx / d, y: dy / d }, attack: false, aim: { x: tx, y: ty } };
  }
  if (snap.door || foes.length === 0) {
    // salle terminée : rejoindre le portail déjà choisi par un équipier, sinon le plus facile
    const doors = room?.doors ?? [];
    const mate = snap.players.find((p) => p.id !== myId && p.dr >= 0);
    const door = doors[mate ? mate.dr : 0];
    const ty = door ? door.y + door.h / 2 : (snap.rh ?? 15) / 2;
    // s'aligne d'abord sur le portail voulu (sans frôler les autres), puis entre
    const aligned = Math.abs(me.y - ty) < 0.5;
    const tx = (snap.rw ?? 20) - (aligned ? 0.6 : 3.2);
    const dx = tx - me.x;
    const dy = ty - me.y;
    const d = Math.hypot(dx, dy) || 1;
    const path = steer(room, me, tx, ty);
    return { move: path ?? { x: dx / d, y: dy / d }, attack: false, aim: { x: tx, y: ty } };
  }
  let target = foes[0];
  let bd = Infinity;
  for (const f of foes) {
    const d = Math.hypot(f.x - me.x, f.y - me.y);
    if (d < bd) { bd = d; target = f; }
  }
  const wanted = me.c === 'guerrier' || me.c === 'assassin' || me.c === 'gardien' ? 1.0 : 5;
  const dx = target.x - me.x;
  const dy = target.y - me.y;
  const d = Math.hypot(dx, dy) || 1;
  let move = { x: 0, y: 0 };
  const path = steer(room, me, target.x, target.y);
  if (path) move = path; // pas de ligne de vue : on contourne les obstacles
  else if (d > wanted + 0.3) move = { x: dx / d, y: dy / d };
  else if (d < wanted - 1.5) move = { x: -dx / d, y: -dy / d };
  // un peu de bruit pour contourner les obstacles
  const jitter = (rng() - 0.5) * 0.6;
  move = { x: move.x - move.y * jitter, y: move.y + move.x * jitter };
  const n = Math.hypot(move.x, move.y);
  if (n > 1) move = { x: move.x / n, y: move.y / n };
  const input = { move, aim: { x: target.x, y: target.y }, attack: true };
  // sorts appris (rang ≥ 1) et prêts ; l'ultime en priorité quand l'ennemi est proche
  const ready = (i) => (me.rk?.[i] ?? (i === 0 ? 1 : 0)) > 0 && me.cd[i] === 0;
  if (ready(3) && d < 6 && rng() < 0.3) input.skill = 4;
  else if (ready(0) && rng() < 0.3) input.skill = 1;
  else if (ready(2) && rng() < 0.15) input.skill = 3;
  else if (ready(1) && rng() < 0.2) input.skill = 2;
  else if (me.cd[5] === 0 && d < 7 && rng() < 0.2) input.skill = 5; // compétence d'arme (arme d'une autre classe)
  if (me.hp < me.mhp * 0.4 && me.cd[4] === 0 && me.it[0] > 0) input.use = 'potion-soin';
  if (me.sp > 0) input.upgrade = ['r', 'q', 'e', 'w'][Math.floor(rng() * 4)];
  return input;
}
