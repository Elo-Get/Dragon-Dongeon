// Bestiaire animé dessiné en Canvas 2D : une fonction par famille de monstre, recolorée par la palette
// de l'espèce (enemies.json : [couleur principale, couleur sombre, lueur]). Les boss réutilisent ces
// familles à grande échelle (couronne et aura selon la rareté), plus quelques dessins dédiés (dragon, statue…).

const TAU = Math.PI * 2;

function circ(ctx, x, y, r, fill) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = fill; ctx.fill();
}
function ell(ctx, x, y, rx, ry, fill, rot = 0) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); ctx.fillStyle = fill; ctx.fill();
}
function rr(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  ctx.fillStyle = fill; ctx.fill();
}
function glowDot(ctx, x, y, r, color, blur, hurt) {
  ctx.shadowColor = color;
  ctx.shadowBlur = hurt ? 0 : blur;
  circ(ctx, x, y, r, hurt ? '#fff' : color);
  ctx.shadowBlur = 0;
}
function shadow(ctx, y, rx) {
  ell(ctx, 0, y, rx, rx * 0.38, 'rgba(0,0,0,0.35)');
}
/** Petite variation de teinte (assombrir / éclaircir une couleur #rrggbb). */
export function shade(hex, f) {
  const n = parseInt(hex.slice(1, 7), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const atkK = (o, dur) => (o.atk && o.atk.age < dur ? o.atk.age / dur : null);
const facing = (o) => (Math.cos(o.face) >= 0 ? 1 : -1);

// ------------------------------------------------------------------ familles

function hound(ctx, o, P, C) {
  const t = o.t; const w = o.walk * 1.4; const k = atkK(o, 0.3);
  const lunge = k !== null ? Math.sin(k * Math.PI) * 6 : 0;
  shadow(ctx, 8, 11);
  ctx.scale(facing(o), 1);
  ctx.translate(lunge, o.moving ? -Math.abs(Math.sin(w)) * 1.5 : 0);
  for (let i = 0; i < 3; i++) { // queue de flammes / poils
    const f = Math.sin(t * 10 + i * 1.7) * 2;
    ctx.beginPath(); ctx.moveTo(-9, -2);
    ctx.quadraticCurveTo(-15 - i * 2, -6 + f, -17 - i * 2.5, -12 + f);
    ctx.quadraticCurveTo(-13, -4, -9, 1);
    ctx.fillStyle = C([P[0], shade(P[2], -0.2), P[2]][i]); ctx.fill();
  }
  for (const [lx, ph] of [[-7, 0], [-3, Math.PI], [4, Math.PI * 0.5], [8, Math.PI * 1.5]]) {
    const s = o.moving ? Math.sin(w + ph) * 2.5 : 0;
    rr(ctx, lx + s - 1.5, 2, 3, 7 - Math.max(0, -s), 1.2, C(shade(P[1], -0.3)));
  }
  ell(ctx, 0, -1, 11, 6.5, C(P[0]));
  ctx.beginPath(); ctx.ellipse(0, -3.5, 9, 3.5, 0, Math.PI, 0); ctx.fillStyle = C(P[1]); ctx.fill();
  ctx.strokeStyle = C(P[2]); ctx.lineWidth = 1; ctx.globalAlpha *= 0.6 + 0.4 * Math.sin(t * 6);
  ctx.beginPath(); ctx.moveTo(-6, -3); ctx.lineTo(-3, 0); ctx.lineTo(0, -2); ctx.lineTo(3, 1); ctx.stroke();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.save(); ctx.translate(10, -5); ctx.rotate(k !== null ? -0.3 : Math.sin(t * 3) * 0.05);
  ell(ctx, 0, 0, 6, 5, C(shade(P[0], 0.1)));
  ctx.beginPath(); ctx.moveTo(3, -1); ctx.lineTo(10, 0); ctx.lineTo(3, 3 + (k !== null ? 3 : 0)); ctx.fillStyle = C(P[1]); ctx.fill();
  if (k !== null) { ctx.fillStyle = C('#fff'); ctx.fillRect(4, 1, 1, 1.5); ctx.fillRect(6, 1.2, 1, 1.5); }
  ctx.beginPath(); ctx.moveTo(-3, -3); ctx.lineTo(-5, -10); ctx.lineTo(0, -4); ctx.fillStyle = C(P[1]); ctx.fill();
  glowDot(ctx, 2, -1.5, 1.4, P[2], 6, o.hurt);
  ctx.restore();
}

function skeleton(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const w = o.walk;
  const bob = o.moving ? Math.abs(Math.sin(w)) * 1.4 : Math.sin(t * 2) * 0.5;
  const k = atkK(o, 0.45);
  shadow(ctx, 9, 8);
  ctx.translate(0, -bob);
  ctx.save(); ctx.scale(fx, 1);
  ctx.beginPath(); ctx.moveTo(-6, -7);
  for (let i = 0; i <= 4; i++) ctx.lineTo(-7 + i * 3.5, 6 + (i % 2) * 3 + Math.sin(t * 4 + i) * 0.8);
  ctx.lineTo(6, -7); ctx.fillStyle = C(P[1]); ctx.fill();
  const s1 = o.moving ? Math.sin(w) : 0;
  ctx.strokeStyle = C(shade(P[0], -0.1)); ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(-2, 3); ctx.lineTo(-3 + s1 * 2, 10); ctx.moveTo(2, 3); ctx.lineTo(3 - s1 * 2, 10); ctx.stroke();
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-3.5, -4 + i * 2.5); ctx.lineTo(3.5, -4 + i * 2.5); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 3); ctx.stroke();
  circ(ctx, 0, -11, 5.5, C(P[0])); rr(ctx, -2.5, -8, 6, 3, 1, C(P[0]));
  circ(ctx, 0.8, -11.5, 1.5, C('#151515')); circ(ctx, 3.6, -11.5, 1.5, C('#151515'));
  glowDot(ctx, 0.8, -11.5, 0.6, P[2], 5, o.hurt); glowDot(ctx, 3.6, -11.5, 0.6, P[2], 5, o.hurt);
  if (opt.helm) { ctx.beginPath(); ctx.arc(0, -12, 6, Math.PI, 0); ctx.fillStyle = C(shade(P[1], 0.2)); ctx.fill(); }
  ctx.restore();
  ctx.save(); ctx.translate(fx * 5, -3); ctx.rotate(o.face);
  if (opt.sword) {
    const sw = k !== null ? Math.sin(k * Math.PI) * 1.8 - 0.9 : -0.6;
    ctx.rotate(sw);
    ctx.fillStyle = C('#cfd6dd'); ctx.fillRect(2, -1, 13, 2);
    ctx.fillStyle = C(P[1]); ctx.fillRect(0, -3, 2, 6);
  } else {
    const draw = k !== null ? (k < 0.7 ? k / 0.7 : 1 - (k - 0.7) / 0.3) : 0;
    ctx.strokeStyle = C('#4a3a2a'); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-2, 0, 10, -1.1, 1.1); ctx.stroke();
    const sx = -2 + Math.cos(1.1) * 10; const sy = Math.sin(1.1) * 10;
    ctx.strokeStyle = C('#bbb'); ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(sx, -sy); ctx.lineTo(sx - draw * 6, 0); ctx.lineTo(sx, sy); ctx.stroke();
  }
  ctx.restore();
}

function priest(ctx, o, P, C) {
  const t = o.t; const fx = facing(o);
  const hover = Math.sin(t * 2.5 + o.seed) * 2; const k = atkK(o, 0.5);
  shadow(ctx, 10, 7 - hover * 0.4);
  ctx.translate(0, -3 + hover);
  ctx.save(); ctx.scale(fx, 1);
  ctx.beginPath(); ctx.moveTo(-5, -8); ctx.lineTo(5, -8); ctx.lineTo(8, 6);
  for (let i = 0; i <= 4; i++) ctx.lineTo(8 - i * 4, 6 + Math.sin(t * 5 + i * 1.3) * 2 + (i % 2) * 2);
  ctx.closePath(); ctx.fillStyle = C(P[0]); ctx.fill();
  ctx.fillStyle = C(P[2]); ctx.fillRect(-1, -7, 2, 12);
  ctx.beginPath(); ctx.arc(0, -11, 6.5, Math.PI, 0); ctx.lineTo(6.5, -6); ctx.lineTo(-6.5, -6); ctx.fillStyle = C(P[1]); ctx.fill();
  circ(ctx, 1.5, -9.5, 4, C('#120818'));
  glowDot(ctx, 0.3, -10, 0.9, P[2], 6, o.hurt); glowDot(ctx, 3, -10, 0.9, P[2], 6, o.hurt);
  ctx.restore();
  const raise = k !== null ? Math.sin(k * Math.PI) : 0;
  ctx.save(); ctx.translate(fx * 7, -2 - raise * 4);
  ctx.fillStyle = C('#3a2a1a'); ctx.fillRect(-1, -12, 2, 20);
  glowDot(ctx, 0, -14, 3 + raise * 1.5, P[2], 8 + raise * 14, o.hurt);
  ctx.restore();
}

function imp(ctx, o, P, C) {
  const t = o.t; const fx = facing(o); const k = atkK(o, 0.3);
  const hop = o.moving ? Math.abs(Math.sin(o.walk * 1.6)) * 3 : Math.abs(Math.sin(t * 3)) * 1;
  shadow(ctx, 8, 6);
  ctx.translate(0, -hop); ctx.scale(fx, 1);
  for (const s of [-1, 1]) { // ailes
    const flap = Math.sin(t * 14) * 0.5;
    ctx.save(); ctx.translate(-2, -6); ctx.rotate(s * (0.6 + flap) - 0.2);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-9, -6); ctx.lineTo(-7, -1); ctx.lineTo(-10, 2); ctx.closePath();
    ctx.fillStyle = C(P[1]); ctx.fill(); ctx.restore();
  }
  ctx.strokeStyle = C(P[1]); ctx.lineWidth = 1.5; // queue
  ctx.beginPath(); ctx.moveTo(-4, 2); ctx.quadraticCurveTo(-10, 4 + Math.sin(t * 6) * 2, -9, -2); ctx.stroke();
  ell(ctx, 0, -1, 5.5, 6.5, C(P[0]));
  circ(ctx, 1, -9, 5, C(P[0]));
  ctx.fillStyle = C(P[1]);
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(1 + s * 3, -12); ctx.lineTo(1 + s * 5, -17); ctx.lineTo(1 + s * 1.5, -13); ctx.fill(); }
  glowDot(ctx, 2.8, -9.5, 1.1, P[2], 6, o.hurt);
  ctx.fillStyle = C('#fff'); ctx.fillRect(1, -6, 4, 1);
  const claw = k !== null ? Math.sin(k * Math.PI) * 5 : 0;
  rr(ctx, 3 + claw, -2, 4, 2, 1, C(P[1]));
  rr(ctx, -3, 4, 2, 4, 1, C(P[1])); rr(ctx, 1, 4, 2, 4, 1, C(P[1]));
}

function slime(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o);
  const sq = o.moving ? Math.sin(o.walk * 1.5) : Math.sin(t * 2.5) * 0.4;
  const fuse = opt.state === 'f';
  shadow(ctx, 8, 10);
  ctx.scale(fx, 1);
  if (opt.mushroom) {
    const bob = Math.abs(sq) * 2;
    rr(ctx, -4, -4 - bob, 8, 12, 3, C(P[1]));
    ctx.beginPath(); ctx.ellipse(0, -6 - bob, 11 + sq, 7, 0, Math.PI, 0); ctx.fillStyle = C(fuse && Math.sin(t * 40) > 0 ? '#fff' : P[0]); ctx.fill();
    for (const [x, y] of [[-5, -9], [2, -11], [6, -8]]) circ(ctx, x, y - bob, 1.6, C(P[1]));
    circ(ctx, -1.5, -1 - bob, 1, C('#111')); circ(ctx, 1.5, -1 - bob, 1, C('#111'));
    if (Math.random() < 0.05) ctx.globalAlpha *= 1;
    return;
  }
  const w = 11 + sq * 1.6; const h = 9 - sq * 1.4;
  const grd = ctx.createRadialGradient(-3, -h, 1, 0, -h / 2, w);
  grd.addColorStop(0, C(shade(P[0], 0.35))); grd.addColorStop(1, C(fuse && Math.sin(t * 40) > 0 ? '#fff' : P[0]));
  ctx.beginPath(); ctx.moveTo(-w, 6); ctx.quadraticCurveTo(-w, -h * 1.6, 0, -h * 1.6); ctx.quadraticCurveTo(w, -h * 1.6, w, 6); ctx.closePath();
  ctx.fillStyle = grd; ctx.fill();
  ctx.fillStyle = C(P[1]); ctx.fillRect(-w + 2, 4, w * 2 - 4, 2);
  circ(ctx, -3, -h * 0.6, 1.8, C('#111')); circ(ctx, 3, -h * 0.6, 1.8, C('#111'));
  circ(ctx, -2.5, -h * 0.7, 0.6, C('#fff')); circ(ctx, 3.5, -h * 0.7, 0.6, C('#fff'));
  ell(ctx, -5, -h, 2, 1.2, C(P[2]), -0.5);
}

function bat(ctx, o, P, C) {
  const t = o.t; const fx = facing(o);
  const flap = Math.sin(t * 22 + o.seed);
  const y0 = -10 + Math.sin(t * 4 + o.seed) * 2;
  shadow(ctx, 8, 6);
  ctx.translate(0, y0); ctx.scale(fx, 1);
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(s * 6, -4 - flap * 4); ctx.lineTo(s * 12, -2 - flap * 6); ctx.lineTo(s * 10, 3 - flap * 2);
    ctx.lineTo(s * 7, 1); ctx.lineTo(s * 4, 4); ctx.closePath();
    ctx.fillStyle = C(P[1]); ctx.fill();
  }
  ell(ctx, 0, 0, 4, 5, C(P[0]));
  ctx.fillStyle = C(P[0]);
  ctx.beginPath(); ctx.moveTo(-3, -3); ctx.lineTo(-3, -7); ctx.lineTo(-1, -4); ctx.moveTo(3, -3); ctx.lineTo(3, -7); ctx.lineTo(1, -4); ctx.fill();
  glowDot(ctx, -1.4, -1.5, 0.9, P[2], 5, o.hurt); glowDot(ctx, 1.4, -1.5, 0.9, P[2], 5, o.hurt);
}

function golem(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const w = o.walk * 0.7; const k = atkK(o, 0.5);
  const stomp = o.moving ? Math.abs(Math.sin(w)) * 1.5 : 0;
  const glow = 0.6 + 0.4 * Math.sin(t * 4 + o.seed);
  shadow(ctx, 10, 13);
  ctx.translate(0, -stomp); ctx.scale(fx, 1);
  const s1 = o.moving ? Math.sin(w) : 0;
  rr(ctx, -9 + s1 * 2, 3, 7, 9, 2, C(P[1])); rr(ctx, 2 - s1 * 2, 3, 7, 9, 2, C(P[1]));
  const armA = k !== null ? -Math.sin(k * Math.PI) * 1.8 : Math.sin(w) * 0.3;
  for (const s of [-1, 1]) {
    ctx.save(); ctx.translate(s * 11, -9); ctx.rotate(s === 1 ? armA : -armA * 0.5);
    rr(ctx, -3.5, -1, 7, 15, 3, C(shade(P[0], -0.1)));
    circ(ctx, 0, 15, 4.5, C(P[1]));
    ctx.restore();
  }
  ctx.beginPath(); ctx.moveTo(-12, -16); ctx.lineTo(12, -16); ctx.lineTo(9, 5); ctx.lineTo(-9, 5); ctx.closePath();
  ctx.fillStyle = C(P[0]); ctx.fill();
  ctx.strokeStyle = C(P[2]); ctx.lineWidth = 1.5; ctx.globalAlpha *= 0.5 + 0.5 * glow;
  ctx.beginPath(); ctx.moveTo(-6, -12); ctx.lineTo(-2, -6); ctx.lineTo(-5, 0); ctx.moveTo(4, -13); ctx.lineTo(7, -6); ctx.stroke();
  ctx.globalAlpha = o.alpha ?? 1;
  rr(ctx, -6, -25, 12, 10, 3, C(shade(P[0], 0.08)));
  if (opt.smile) { // la statue qui sourit
    ctx.strokeStyle = C('#3a2a1a'); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, -20, 3.2, 0.2, Math.PI - 0.2); ctx.stroke();
    glowDot(ctx, -2.5, -22, 1, P[2], 10, o.hurt); glowDot(ctx, 2.5, -22, 1, P[2], 10, o.hurt);
  } else {
    ctx.fillStyle = C(P[2]); ctx.shadowColor = P[2]; ctx.shadowBlur = o.hurt ? 0 : 8;
    ctx.fillRect(-4, -21, 3, 1.6); ctx.fillRect(1.5, -21, 3, 1.6); ctx.shadowBlur = 0;
  }
}

function spider(ctx, o, P, C) {
  const t = o.t; const fx = facing(o); const w = o.walk * 2; const k = atkK(o, 0.3);
  shadow(ctx, 6, 12);
  ctx.scale(fx, 1);
  ctx.strokeStyle = C(P[1]); ctx.lineWidth = 1.6;
  for (let i = 0; i < 4; i++) {
    for (const s of [-1, 1]) {
      const ph = Math.sin(w + i * 1.3 + (s > 0 ? Math.PI : 0)) * (o.moving ? 2 : 0.4);
      const bx = -3 + i * 2.5;
      ctx.beginPath(); ctx.moveTo(bx, -2); ctx.lineTo(bx + (i - 1.5) * 4 + ph, -8 * 0.5 + s * 5 - 4); ctx.lineTo(bx + (i - 1.5) * 6 + ph, 6 * (s > 0 ? 1 : 0.6)); ctx.stroke();
    }
  }
  ell(ctx, -6, -3, 7, 6, C(P[0]));
  ctx.strokeStyle = C(P[2]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-9, -5); ctx.lineTo(-4, -1); ctx.moveTo(-9, -1); ctx.lineTo(-4, -5); ctx.stroke();
  ell(ctx, 3, -3, 4.5, 4, C(shade(P[0], 0.1)));
  for (const [x, y] of [[5, -5], [6.5, -3.5], [5, -2], [3.5, -4.8]]) glowDot(ctx, x, y, 0.7, P[2], 4, o.hurt);
  if (k !== null) { ctx.fillStyle = C('#ddd'); ctx.fillRect(7, -2, 3, 1); ctx.fillRect(7, 0, 3, 1); }
}

function wraith(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const k = atkK(o, 0.45);
  const hover = Math.sin(t * 2 + o.seed) * 2.5;
  ctx.globalAlpha = (o.alpha ?? 1) * 0.92;
  shadow(ctx, 10, 6);
  ctx.translate(0, -6 + hover); ctx.scale(fx, 1);
  const grd = ctx.createLinearGradient(0, -14, 0, 10);
  grd.addColorStop(0, C(P[0])); grd.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath(); ctx.moveTo(-7, -6);
  ctx.quadraticCurveTo(-8, -16, 0, -16); ctx.quadraticCurveTo(8, -16, 7, -6);
  for (let i = 0; i <= 5; i++) ctx.lineTo(7 - i * 2.8, 9 + Math.sin(t * 6 + i) * 2.5 + (i % 2) * 2);
  ctx.closePath(); ctx.fillStyle = grd; ctx.fill();
  circ(ctx, 0, -10, 4.5, C(P[1]));
  glowDot(ctx, -1.6, -10.5, 1, P[2], 8, o.hurt); glowDot(ctx, 1.8, -10.5, 1, P[2], 8, o.hurt);
  const reach = k !== null ? Math.sin(k * Math.PI) * 4 : 0;
  for (const s of [-1, 1]) {
    ctx.strokeStyle = C(P[0]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(s * 5, -5); ctx.quadraticCurveTo(s * 9 + reach, -2, s * 8 + reach * 1.5, 2); ctx.stroke();
  }
  if (opt.staff) {
    ctx.fillStyle = C('#3a3328'); ctx.fillRect(8, -18, 1.6, 26);
    glowDot(ctx, 8.8, -19, 2.6, P[2], 12, o.hurt);
  }
  ctx.globalAlpha = o.alpha ?? 1;
}

function brute(ctx, o, P, C) {
  const t = o.t; const fx = facing(o); const w = o.walk; const k = atkK(o, 0.45);
  const bob = o.moving ? Math.abs(Math.sin(w)) * 1.5 : Math.sin(t * 2) * 0.4;
  shadow(ctx, 10, 11);
  ctx.translate(0, -bob); ctx.scale(fx, 1);
  const s1 = o.moving ? Math.sin(w) : 0;
  rr(ctx, -7 + s1 * 2, 2, 5, 9, 2, C(P[1])); rr(ctx, 2 - s1 * 2, 2, 5, 9, 2, C(P[1]));
  rr(ctx, -9, -12, 18, 16, 6, C(P[0]));
  rr(ctx, -9, -2, 18, 4, 1, C(P[1]));
  circ(ctx, 1, -15, 6, C(shade(P[0], 0.06)));
  ctx.fillStyle = C('#f2e6d0');
  ctx.beginPath(); ctx.moveTo(-1, -12); ctx.lineTo(-2, -16); ctx.lineTo(0, -12.5); ctx.moveTo(4, -12); ctx.lineTo(5, -16); ctx.lineTo(3, -12.5); ctx.fill();
  glowDot(ctx, -0.5, -16.5, 0.9, P[2], 4, o.hurt); glowDot(ctx, 3.5, -16.5, 0.9, P[2], 4, o.hurt);
  // massue
  const sw = k !== null ? -2.2 + Math.sin(k * Math.PI) * 2.6 : -0.9 + Math.sin(t * 2) * 0.1;
  ctx.save(); ctx.translate(8, -6); ctx.rotate(sw + Math.PI / 2);
  ctx.fillStyle = C('#5a3a1c'); ctx.fillRect(-1.2, 0, 2.4, 14);
  rr(ctx, -3.5, 10, 7, 8, 2, C(P[2] === '#c9ced9' ? '#8a8f99' : shade(P[1], 0.2)));
  ctx.restore();
  circ(ctx, -9, -4, 3, C(P[0]));
}

function knight(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const w = o.walk; const k = atkK(o, 0.4);
  const bob = o.moving ? Math.abs(Math.sin(w)) * 1.2 : 0;
  shadow(ctx, 10, 9);
  ctx.translate(0, -bob);
  ctx.save(); ctx.scale(fx, 1);
  if (opt.cape) {
    ctx.beginPath(); ctx.moveTo(-6, -10); ctx.lineTo(-11 - Math.sin(t * 3) * 2, 10); ctx.lineTo(3, 9); ctx.lineTo(4, -10);
    ctx.fillStyle = C(opt.cape); ctx.fill();
  }
  const s1 = o.moving ? Math.sin(w) : 0;
  rr(ctx, -5 + s1 * 2, 2, 4, 9, 1.5, C(P[1])); rr(ctx, 1 - s1 * 2, 2, 4, 9, 1.5, C(P[1]));
  rr(ctx, -6.5, -10, 13, 14, 3, C(P[0]));
  ctx.fillStyle = C(P[2]); ctx.fillRect(-1, -9, 2, 12);
  rr(ctx, -5, -19, 10, 10, 3, C(shade(P[0], 0.1)));
  ctx.fillStyle = C('#05030c'); ctx.fillRect(-3, -15, 7, 2);
  glowDot(ctx, 2.5, -14, 0.9, P[2], 6, o.hurt);
  ctx.fillStyle = C(P[2]); // panache
  ctx.beginPath(); ctx.moveTo(0, -19); ctx.quadraticCurveTo(-6, -25 + Math.sin(t * 5), -10, -20); ctx.quadraticCurveTo(-5, -22, 0, -18); ctx.fill();
  if (opt.crown) {
    ctx.fillStyle = C('#ffd54f');
    ctx.beginPath(); ctx.moveTo(-5, -19); ctx.lineTo(-5, -23); ctx.lineTo(-2.5, -21); ctx.lineTo(0, -24); ctx.lineTo(2.5, -21); ctx.lineTo(5, -23); ctx.lineTo(5, -19); ctx.fill();
  }
  ctx.restore();
  ctx.save(); ctx.translate(fx * 6, -4); ctx.rotate(o.face);
  if (opt.crossbow) {
    ctx.fillStyle = C('#5a3a1c'); ctx.fillRect(0, -1, 12, 2);
    ctx.strokeStyle = C('#8a8f99'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(9, 0, 5, -1.3, 1.3); ctx.stroke();
  } else {
    const sw = k !== null ? Math.sin(k * Math.PI) * 2 - 1 : -0.5;
    ctx.rotate(sw);
    ctx.fillStyle = C('#dfe6f0'); ctx.fillRect(3, -1.2, 15, 2.4);
    ctx.fillStyle = C(P[2]); ctx.fillRect(1, -3.5, 2, 7);
  }
  ctx.restore();
}

function eye(ctx, o, P, C) {
  const t = o.t; const hover = Math.sin(t * 2 + o.seed) * 2.5;
  const k = atkK(o, 0.4);
  shadow(ctx, 10, 7);
  ctx.translate(0, -10 + hover);
  for (let i = 0; i < 5; i++) { // tentacules
    const a = Math.PI * 0.25 + (i / 4) * Math.PI * 0.5;
    ctx.strokeStyle = C(P[1]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
    ctx.quadraticCurveTo(Math.cos(a) * 10 + Math.sin(t * 4 + i) * 3, Math.sin(a) * 10 + 4, Math.cos(a) * 9 + Math.sin(t * 3 + i) * 4, 16);
    ctx.stroke();
  }
  circ(ctx, 0, 0, 9, C(P[0]));
  circ(ctx, 0, 0, 6.5, C('#f2ecff'));
  const lx = Math.cos(o.face) * 2.8; const ly = Math.sin(o.face) * 2.2;
  glowDot(ctx, lx, ly, 3.4 + (k !== null ? 1 : 0), P[2], 10, o.hurt);
  circ(ctx, lx, ly, 1.5, C('#05030c'));
  ctx.beginPath(); ctx.arc(0, 0, 9, Math.PI * 1.1, Math.PI * 1.9); ctx.strokeStyle = C(P[1]); ctx.lineWidth = 2.5; ctx.stroke();
}

function mimic(ctx, o, P, C) {
  const t = o.t; const fx = facing(o); const k = atkK(o, 0.35);
  const hop = o.moving ? Math.abs(Math.sin(o.walk * 1.5)) * 3 : 0;
  const open = 0.35 + (k !== null ? Math.sin(k * Math.PI) * 0.6 : Math.abs(Math.sin(t * 3)) * 0.2);
  shadow(ctx, 8, 11);
  ctx.translate(0, -hop); ctx.scale(fx, 1);
  rr(ctx, -10, -6, 20, 13, 2, C(P[0]));
  ctx.fillStyle = C(P[1]); ctx.fillRect(-10, -1, 20, 2); ctx.fillRect(-1.5, -6, 3, 13);
  ctx.save(); ctx.translate(-10, -6); ctx.rotate(-open);
  rr(ctx, 0, -8, 20, 8, 3, C(shade(P[0], 0.1)));
  ctx.fillStyle = C(P[1]); ctx.fillRect(0, -2, 20, 2);
  ctx.fillStyle = C('#fff');
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(2 + i * 3, 0); ctx.lineTo(3.5 + i * 3, 3); ctx.lineTo(5 + i * 3, 0); ctx.fill(); }
  ctx.restore();
  ctx.fillStyle = C('#fff');
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(-8 + i * 3, -6); ctx.lineTo(-6.5 + i * 3, -9); ctx.lineTo(-5 + i * 3, -6); ctx.fill(); }
  ctx.fillStyle = C('#d81b60'); // langue
  ctx.beginPath(); ctx.moveTo(-2, -6); ctx.quadraticCurveTo(8, -8 - open * 6, 12, -3 + Math.sin(t * 8) * 2); ctx.lineWidth = 3; ctx.strokeStyle = C('#d81b60'); ctx.stroke();
  glowDot(ctx, -4, -8 - open * 4, 1.2, P[2], 8, o.hurt); glowDot(ctx, 2, -8 - open * 4, 1.2, P[2], 8, o.hurt);
}

function dragon(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const w = o.walk * 0.6;
  const flap = Math.sin(t * (opt.p2 ? 6 : 3.5));
  shadow(ctx, 12, 18);
  ctx.scale(fx, 1);
  for (const s of [-1, 1]) { // ailes membraneuses
    ctx.save(); ctx.translate(-2, -10); ctx.scale(1, s === 1 ? 1 : 0.8);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(-14, -16 - flap * 6); ctx.lineTo(-22, -10 - flap * 5); ctx.lineTo(-18, -4); ctx.lineTo(-24, 0); ctx.lineTo(-12, 2); ctx.closePath();
    ctx.fillStyle = C(s === 1 ? P[1] : shade(P[1], -0.3)); ctx.fill();
    ctx.strokeStyle = C(P[0]); ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = C(P[0]); ctx.lineWidth = 4; // queue
  ctx.beginPath(); ctx.moveTo(-8, 2); ctx.quadraticCurveTo(-18, 8 + Math.sin(t * 3) * 3, -24, 0 + Math.sin(t * 3 + 1) * 4); ctx.stroke();
  const s1 = o.moving ? Math.sin(w) : 0;
  rr(ctx, -7 + s1 * 2, 2, 5, 9, 2, C(P[1])); rr(ctx, 3 - s1 * 2, 2, 5, 9, 2, C(P[1]));
  ell(ctx, 0, -2, 12, 8, C(P[0]));
  ell(ctx, 1, 1, 8, 4.5, C(shade(P[2], 0.2)));
  ctx.save(); ctx.translate(9, -9); ctx.rotate(-0.4 + Math.sin(t * 2) * 0.08);
  rr(ctx, -2, -3, 6, 6, 2, C(P[0]));
  ell(ctx, 7, -2, 6, 4, C(P[0]));
  ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(14, 1); ctx.lineTo(8, 2.5); ctx.fillStyle = C(P[1]); ctx.fill();
  ctx.fillStyle = C('#f2e6d0');
  ctx.beginPath(); ctx.moveTo(4, -5); ctx.lineTo(1, -11); ctx.lineTo(6, -6); ctx.moveTo(7, -5); ctx.lineTo(6, -10); ctx.lineTo(9, -5); ctx.fill();
  glowDot(ctx, 8, -3.5, 1.2, P[2], 10, o.hurt);
  if (opt.breath) { for (let i = 0; i < 3; i++) glowDot(ctx, 15 + i * 2, 1 + Math.sin(t * 20 + i) * 1.5, 1.6 - i * 0.4, '#ffb02e', 10, false); }
  ctx.restore();
}

// gobelin : petit, grandes oreilles, coutelas ; le gobelin du trésor porte un sac d'or
function goblin(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const k = atkK(o, 0.25);
  const hop = o.moving ? Math.abs(Math.sin(o.walk * 1.8)) * 2.5 : 0;
  shadow(ctx, 8, 7);
  ctx.translate(0, -hop); ctx.scale(fx, 1);
  if (opt.sack) { // sac d'or sur le dos
    ell(ctx, -6, -6, 6, 7, C('#8a6a2a'));
    ctx.fillStyle = C('#5a4a0a'); ctx.fillRect(-8, -13, 4, 2);
    for (let i = 0; i < 3; i++) glowDot(ctx, -8 + i * 3, -12 + Math.sin(t * 5 + i) * 1, 1, '#ffd54f', 6, o.hurt);
  }
  for (const [lx, ph] of [[-2.5, 0], [2.5, Math.PI]]) rr(ctx, lx - 1.2 + (o.moving ? Math.sin(o.walk * 1.8 + ph) * 1.5 : 0), 2, 2.4, 6, 1, C(P[1]));
  ell(ctx, 0, -1, 5, 6, C(P[1]));
  ell(ctx, 0, -1, 4, 5, C(P[0]));
  circ(ctx, 1, -9, 5.5, C(P[0]));
  ctx.fillStyle = C(P[0]); // oreilles pointues
  ctx.beginPath(); ctx.moveTo(-3, -10); ctx.lineTo(-10, -13 + Math.sin(t * 4) * 1); ctx.lineTo(-3, -7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(5, -10); ctx.lineTo(11, -14 + Math.sin(t * 4 + 1) * 1); ctx.lineTo(5, -7); ctx.fill();
  glowDot(ctx, 3, -10, 1.2, P[2], 6, o.hurt);
  ctx.fillStyle = C('#fff'); ctx.fillRect(1, -6.5, 4, 1);
  if (opt.sword) {
    const sw = k !== null ? -1.4 + k * 2.6 : -0.3;
    ctx.save(); ctx.translate(5, -2); ctx.rotate(sw);
    ctx.fillStyle = C('#c9ced9'); ctx.fillRect(0, -1, 8, 2);
    ctx.fillStyle = C(P[1]); ctx.fillRect(-2, -1.5, 2, 3);
    ctx.restore();
  }
}

// sylvain : tronc noueux, bras-branches, feuillage
function treant(ctx, o, P, C) {
  const t = o.t; const fx = facing(o); const k = atkK(o, 0.5);
  const sway = Math.sin(t * 1.8 + o.seed) * 1.5;
  shadow(ctx, 9, 13);
  ctx.scale(fx, 1);
  for (const [lx, ph] of [[-5, 0], [4, Math.PI]]) rr(ctx, lx - 2.5, 1 - (o.moving ? Math.max(0, Math.sin(o.walk * 0.8 + ph)) * 2 : 0), 5, 9, 2, C(shade(P[0], -0.3)));
  rr(ctx, -7, -16, 14, 20, 4, C(P[0]));
  ctx.strokeStyle = C(P[1]); ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-5 + i * 4, -14); ctx.lineTo(-4 + i * 4 + sway * 0.3, 2); ctx.stroke(); }
  const reach = k !== null ? Math.sin(k * Math.PI) * 7 : 0;
  ctx.strokeStyle = C(P[0]); ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(5, -10); ctx.quadraticCurveTo(12 + reach, -12, 14 + reach, -4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-5, -10); ctx.quadraticCurveTo(-12, -14 + sway, -13, -6); ctx.stroke();
  for (const [x, y, r] of [[-6, -20, 6], [3, -23, 7], [8, -18, 5], [-1, -16, 5]]) circ(ctx, x + sway * 0.4, y, r, C(shade(P[2], -0.35)));
  for (const [x, y] of [[-3, -22], [5, -20]]) circ(ctx, x + sway * 0.4, y, 2, C(P[2]));
  glowDot(ctx, -2, -9, 1.2, P[2], 8, o.hurt); glowDot(ctx, 3, -9, 1.2, P[2], 8, o.hurt);
}

// serpent : corps ondulant en segments, tête dressée
function serpent(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const k = atkK(o, 0.3);
  shadow(ctx, 7, 12);
  ctx.scale(fx, 1);
  const n = opt.heads ? 9 : 7;
  for (let i = n; i >= 0; i--) {
    const x = -i * 2.4;
    const y = 4 + Math.sin(t * 6 - i * 0.8) * 2 * (o.moving ? 1 : 0.4);
    circ(ctx, x, y, 3.6 - i * 0.2, C(i % 2 ? P[0] : shade(P[0], 0.15)));
  }
  const strike = k !== null ? Math.sin(k * Math.PI) * 5 : 0;
  const heads = opt.heads ? [[-0.5, 0], [0, 1], [0.5, 2]] : [[0, 0]];
  for (const [a, ph] of heads) {
    ctx.save(); ctx.translate(2, 2); ctx.rotate(-1.1 + a + Math.sin(t * 3 + ph) * 0.1);
    ctx.strokeStyle = C(P[0]); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(9 + strike, 0); ctx.stroke();
    ell(ctx, 11 + strike, 0, 4.5, 3.2, C(P[0]));
    ctx.fillStyle = C(P[1]); ctx.fillRect(13 + strike, 0.6, 3, 0.8);
    glowDot(ctx, 12 + strike, -1.3, 0.9, P[2], 6, o.hurt);
    ctx.restore();
  }
}

// démon : cornes, ailes, queue fouettante, corps flamboyant
function demon(ctx, o, P, C, opt) {
  const t = o.t; const fx = facing(o); const k = atkK(o, 0.35);
  const bob = Math.sin(t * 3 + o.seed) * 1;
  shadow(ctx, 9, 10);
  ctx.scale(fx, 1); ctx.translate(0, bob);
  for (const s of [-1, 1]) { // ailes
    const flap = Math.sin(t * 5) * 0.25;
    ctx.save(); ctx.translate(-3, -12); ctx.rotate(s * (0.5 + flap) - 0.4);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-14, -10); ctx.lineTo(-11, -2); ctx.lineTo(-15, 3); ctx.lineTo(-8, 3); ctx.closePath();
    ctx.fillStyle = C(shade(P[1], 0.1)); ctx.fill(); ctx.restore();
  }
  ctx.strokeStyle = C(P[1]); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-5, 2); ctx.quadraticCurveTo(-14, 6 + Math.sin(t * 5) * 3, -13, -4); ctx.stroke();
  for (const [lx, ph] of [[-3, 0], [3, Math.PI]]) rr(ctx, lx - 1.8, 0, 3.6, 9 - (o.moving ? Math.max(0, Math.sin(o.walk + ph)) * 2 : 0), 1.5, C(P[1]));
  rr(ctx, -6, -14, 12, 15, 4, C(P[0]));
  ctx.strokeStyle = C(P[2]); ctx.lineWidth = 1; ctx.globalAlpha *= 0.5 + 0.5 * Math.sin(t * 7);
  ctx.beginPath(); ctx.moveTo(-3, -11); ctx.lineTo(0, -6); ctx.lineTo(-2, -2); ctx.stroke();
  ctx.globalAlpha = o.alpha ?? 1;
  circ(ctx, 1, -18, 5.5, C(P[0]));
  ctx.fillStyle = C('#f2e6d0');
  ctx.beginPath(); ctx.moveTo(-2, -21); ctx.quadraticCurveTo(-7, -26, -5, -30); ctx.lineTo(-1, -23); ctx.fill();
  ctx.beginPath(); ctx.moveTo(4, -21); ctx.quadraticCurveTo(9, -26, 7, -30); ctx.lineTo(3, -23); ctx.fill();
  glowDot(ctx, 3, -18.5, 1.3, P[2], 10, o.hurt);
  const sw = k !== null ? -1.2 + k * 2.4 : 0.2;
  ctx.save(); ctx.translate(5, -8); ctx.rotate(sw);
  ctx.fillStyle = C(P[2]); ctx.beginPath(); ctx.moveTo(0, -1.5); ctx.lineTo(12, 0); ctx.lineTo(0, 1.5); ctx.fill();
  ctx.restore();
  if (opt.p2 && Math.random() < 0.3) glowDot(ctx, (Math.random() - 0.5) * 12, -8 - Math.random() * 10, 1, P[2], 6, false);
}

// ---- familles ajoutées (désert, abysses, cieux)
function scarab(ctx, o, P, C) {
  const t = o.t; const w = o.walk * 2; const k = atkK(o, 0.3);
  shadow(ctx, 7, 11);
  ctx.strokeStyle = C(P[1]); ctx.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) { // six pattes qui trottinent
    const ph = Math.sin(w + i * 2 + (sd > 0 ? Math.PI : 0)) * (o.moving ? 2 : 0.4);
    ctx.beginPath(); ctx.moveTo(-4 + i * 4, 0); ctx.lineTo(-6 + i * 5 + ph, 5 * sd > 0 ? 7 : 6); ctx.stroke();
  }
  ell(ctx, 0, -3, 10, 7.5, C(P[0]));
  ctx.fillStyle = C(P[1]); ctx.fillRect(-0.6, -10, 1.2, 14); // séparation des élytres
  ell(ctx, -4, -6, 3, 2, C(shade(P[0], 0.35)), -0.4);
  const fx = facing(o);
  ell(ctx, fx * 9, -4, 4, 3.5, C(P[1]));
  const pin = k !== null ? Math.sin(k * Math.PI) * 3 : Math.sin(t * 5) * 0.6;
  ctx.fillStyle = C(P[1]);
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(fx * 11, -5 + sd); ctx.lineTo(fx * (15 + pin), -5 + sd * (3 + pin * 0.5)); ctx.lineTo(fx * 12, -4 + sd * 2); ctx.fill(); }
  glowDot(ctx, fx * 10, -5, 1, P[2], 8, o.hurt);
}

function harpy(ctx, o, P, C) {
  const t = o.t; const k = atkK(o, 0.35);
  const hover = Math.sin(t * 5) * 2.5;
  shadow(ctx, 10, 7);
  ctx.save(); ctx.translate(0, -10 + hover);
  const flap = Math.sin(t * 14) * 0.6;
  for (const sd of [-1, 1]) { // ailes
    ctx.save(); ctx.scale(sd, 1); ctx.rotate(-0.3 + flap);
    ctx.beginPath(); ctx.moveTo(2, -2); ctx.quadraticCurveTo(14, -12, 20, -4); ctx.lineTo(16, -1); ctx.lineTo(18, 3); ctx.lineTo(12, 1); ctx.lineTo(12, 5); ctx.closePath();
    ctx.fillStyle = C(P[1]); ctx.fill();
    ctx.fillStyle = C(P[2]); ctx.fillRect(10, -5, 6, 1);
    ctx.restore();
  }
  ell(ctx, 0, 0, 4.5, 6.5, C(P[0]));
  circ(ctx, 0, -8.5, 4, C(shade(P[0], 0.2)));
  ctx.fillStyle = C(P[1]); ctx.beginPath(); ctx.moveTo(-4, -10); ctx.lineTo(0, -15); ctx.lineTo(4, -10); ctx.fill(); // crête
  glowDot(ctx, facing(o) * 1.8, -9, 0.9, P[2], 8, o.hurt);
  const claw = k !== null ? Math.sin(k * Math.PI) * 5 : 0;
  ctx.fillStyle = C('#f2e6d0');
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * 2, 6); ctx.lineTo(sd * 3 + facing(o) * claw, 10 + claw * 0.4); ctx.lineTo(sd * 1, 7); ctx.fill(); }
  ctx.restore();
}

function crab(ctx, o, P, C) {
  const t = o.t; const w = o.walk * 2.4; const k = atkK(o, 0.3);
  shadow(ctx, 8, 13);
  ctx.strokeStyle = C(P[1]); ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) {
    const ph = Math.sin(w + i * 1.7) * (o.moving ? 1.6 : 0.3);
    ctx.beginPath(); ctx.moveTo(sd * (5 + i * 2), 0); ctx.lineTo(sd * (10 + i * 2) + ph, 7); ctx.stroke();
  }
  ell(ctx, 0, -3, 11, 7, C(P[0]));
  ctx.fillStyle = C(shade(P[0], -0.2)); ctx.fillRect(-9, -1, 18, 2);
  for (const sd of [-1, 1]) { // yeux pédonculés
    ctx.fillStyle = C(P[1]); ctx.fillRect(sd * 3 - 0.5, -13, 1, 4);
    glowDot(ctx, sd * 3, -13.5, 1.2, P[2], 8, o.hurt);
  }
  const snap = k !== null ? Math.sin(k * Math.PI) : Math.max(0, Math.sin(t * 2)) * 0.2;
  for (const sd of [-1, 1]) { // pinces
    ctx.save(); ctx.translate(sd * 11, -8); ctx.scale(sd, 1);
    ell(ctx, 3, -1, 5, 4, C(P[0]));
    ctx.fillStyle = C(shade(P[0], 0.15));
    ctx.beginPath(); ctx.moveTo(5, -3); ctx.lineTo(10, -4 - snap * 3); ctx.lineTo(7, -1); ctx.fill();
    ctx.beginPath(); ctx.moveTo(5, 1); ctx.lineTo(10, 1 + snap * 2); ctx.lineTo(7, -0.5); ctx.fill();
    ctx.restore();
  }
}

function elemental(ctx, o, P, C, opt) {
  const t = o.t; const k = atkK(o, 0.35);
  const hover = Math.sin(t * 3) * 2;
  shadow(ctx, 10, 9);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, -10 + hover, 2, 0, -10 + hover, 16);
  g.addColorStop(0, `${P[2]}aa`); g.addColorStop(1, `${P[2]}00`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -10 + hover, 16, 0, TAU); ctx.fill();
  ctx.restore();
  // fragments en orbite autour d'un noyau
  for (let i = 0; i < 5; i++) {
    const a = t * 2.2 + (i / 5) * TAU;
    const r = 9 + (k !== null ? k * 6 : 0);
    rr(ctx, Math.cos(a) * r - 2, -10 + hover + Math.sin(a) * r * 0.5 - 2, 4, 4, 1, C(i % 2 ? P[0] : P[1]));
  }
  ctx.save(); ctx.translate(0, -10 + hover); ctx.rotate(t * 0.8);
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 0); ctx.lineTo(0, 8); ctx.lineTo(-6, 0); ctx.closePath();
  ctx.fillStyle = C(P[0]); ctx.fill();
  ctx.restore();
  glowDot(ctx, 0, -10 + hover, 2.4, P[2], 14, o.hurt);
  if (opt?.p2) glowDot(ctx, (Math.random() - 0.5) * 18, -10 + (Math.random() - 0.5) * 14, 1, P[2], 6, false);
}

function cultist(ctx, o, P, C, opt) {
  const t = o.t; const k = atkK(o, 0.4);
  const sway = o.moving ? Math.sin(o.walk * 2) * 1 : Math.sin(t * 2) * 0.4;
  shadow(ctx, 10, 7);
  ctx.beginPath(); // robe
  ctx.moveTo(-5, -9); ctx.lineTo(5, -9); ctx.lineTo(8 + sway, 9); ctx.quadraticCurveTo(0, 11, -8 - sway, 9); ctx.closePath();
  ctx.fillStyle = C(P[0]); ctx.fill();
  ctx.fillStyle = C(P[2]); ctx.fillRect(-1, -8, 2, 16);
  ctx.fillRect(-7.5 - sway, 8, 15 + sway * 2, 1.2);
  ctx.beginPath(); ctx.arc(0, -12, 6, Math.PI, 0); ctx.lineTo(6, -6); ctx.lineTo(-6, -6); ctx.fillStyle = C(P[1]); ctx.fill(); // capuche
  circ(ctx, 1, -10.5, 3.6, C('#0b0610'));
  glowDot(ctx, -0.2, -11, 0.9, P[2], 8, o.hurt); glowDot(ctx, 2.6, -11, 0.9, P[2], 8, o.hurt);
  // mains levées : orbe rituel pendant l'incantation
  const fx = facing(o);
  const lift = k !== null ? Math.sin(k * Math.PI) * 6 : 0;
  circ(ctx, fx * 7, -4 - lift, 2, C(P[1]));
  if (k !== null || opt?.p2) glowDot(ctx, fx * 8, -8 - lift, 2.5, P[2], 14, o.hurt);
  if (opt?.crown) { ctx.fillStyle = C('#ffd54f'); ctx.fillRect(-4, -19, 8, 2); ctx.fillRect(-4, -21, 1.5, 2); ctx.fillRect(-0.75, -22, 1.5, 3); ctx.fillRect(2.5, -21, 1.5, 2); }
}

const FAMILIES = { hound, skeleton, priest, imp, slime, mushroom: slime, bat, golem, spider, wraith, brute, knight, eye, mimic, dragon, goblin, treant, serpent, demon, scarab, harpy, crab, elemental, cultist };

/**
 * Dessine un monstre. def = type de monstre (enemies.json) ; o = animation (t, face, walk, moving, atk, hurt, seed, x, y).
 * opts : scale, elite (affixe), state ('w' élan de charge, 'f' mèche), burning.
 */
export function drawMonster(ctx, def, o, opts = {}) {
  const P = def.palette ?? ['#888', '#444', '#fff'];
  const fam = def.family ?? 'hound';
  const C = (c) => (o.hurt > 0 ? '#ffffff' : c);
  const scale = opts.scale ?? 1;
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.globalAlpha = o.alpha ?? 1;
  if (opts.elite) { // aura d'élite
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const col = ELITE_COLOR[opts.elite] ?? '#ffd54f';
    const g = ctx.createRadialGradient(0, 2, 2, 0, 2, 22 * scale);
    g.addColorStop(0, `${col}66`); g.addColorStop(1, `${col}00`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 4, 22 * scale, 10 * scale, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  if (opts.state === 'w') ctx.translate(Math.sin(o.t * 60) * 1.2, 0); // tremble avant de charger
  ctx.scale(scale, scale);
  const opt = {
    sword: def.sword, crossbow: def.crossbow, state: opts.state, mushroom: fam === 'mushroom',
    smile: opts.smile, staff: opts.staff, crown: opts.crown, cape: opts.cape, helm: def.helm, p2: opts.p2, breath: opts.breath,
    sack: def.sack, heads: opts.heads,
  };
  (FAMILIES[fam] ?? hound)(ctx, o, P, C, opt);
  ctx.restore();
  if (opts.burning && Math.random() < 0.3) opts.spark?.();
}

export const ELITE_COLOR = { enrage: '#ff5252', blinde: '#9fd0ff', vampire: '#d81b60', explosif: '#ff8a3d', glacial: '#7cf0ff' };

/** Boss : famille agrandie, couronne et aura de rareté. */
export function drawBossSprite(ctx, boss, def, o, { rarityColor = '#fff', phase = 1, state } = {}) {
  const sprite = def.sprite;
  const famBy = { spider: 'spider', brute: 'brute', mimic: 'mimic', knight: 'knight', hound: 'hound', eye: 'eye', lich: 'wraith', statue: 'golem', dragon: 'dragon', monarch: 'knight', goblin: 'goblin', treant: 'treant', serpent: 'serpent', demon: 'demon', scarab: 'scarab', harpy: 'harpy', crab: 'crab', elemental: 'elemental', cultist: 'cultist' };
  const fam = famBy[sprite] ?? 'golem';
  const base = { golem: 0.7, wraith: 0.38, knight: 0.42, dragon: 0.5, hound: 0.4, spider: 0.36, brute: 0.48, mimic: 0.45, eye: 0.45, goblin: 0.34, treant: 0.62, serpent: 0.42, demon: 0.45, scarab: 0.45, harpy: 0.4, crab: 0.5, elemental: 0.45, cultist: 0.38 }[fam] ?? 0.45;
  const scale = (def.radius ?? 1) / base;
  // aura de rareté au sol
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const R = 34 * (def.radius ?? 1);
  const pulse = 0.5 + 0.5 * Math.sin(o.t * (phase === 2 ? 6 : 3));
  const g = ctx.createRadialGradient(o.x, o.y + 6, 4, o.x, o.y + 6, R * 1.3);
  g.addColorStop(0, `${rarityColor}${phase === 2 ? '88' : '55'}`);
  g.addColorStop(1, `${rarityColor}00`);
  ctx.fillStyle = g;
  ctx.globalAlpha = 0.6 + 0.4 * pulse;
  ctx.beginPath(); ctx.ellipse(o.x, o.y + 6, R * 1.3, R * 0.5, 0, 0, TAU); ctx.fill();
  ctx.restore();
  const opts = {
    scale,
    smile: sprite === 'statue',
    staff: sprite === 'lich',
    crown: sprite === 'monarch' || sprite === 'cultist',
    cape: sprite === 'monarch' ? '#2a1257' : sprite === 'knight' ? '#5a0f0f' : null,
    p2: phase === 2,
    breath: sprite === 'dragon' && (state === 'spiral' || phase === 2),
    state: state === 'charging' ? 'c' : null,
    heads: sprite === 'serpent',
  };
  drawMonster(ctx, { ...def, family: fam }, o, opts);
  if (sprite === 'lich' || sprite === 'goblin') { // couronne flottante
    ctx.save();
    ctx.translate(o.x, o.y - 18 * scale - 6);
    ctx.fillStyle = o.hurt ? '#fff' : '#ffd54f';
    ctx.shadowColor = '#ffd54f'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(-7, -6); ctx.lineTo(-3.5, -3); ctx.lineTo(0, -8); ctx.lineTo(3.5, -3); ctx.lineTo(7, -6); ctx.lineTo(7, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
