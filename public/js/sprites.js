// Sprites animés dessinés en Canvas 2D (aucune image externe) : héros (3 skins par classe), monstres et Gardien.
// Chaque fonction dessine l'entité centrée sur (x, y) en pixels, à partir d'un état d'animation :
//   t : temps (s) · face : angle de visée (rad) · walk : phase de marche · moving : en déplacement
//   atk : { age (s), kind } dernière attaque · hurt : > 0 pendant le flash de dégâts · alpha

export const SKINS = {
  // ---------- guerrier
  chevalier: { cls: 'guerrier', body: '#9aa4b1', dark: '#5d6673', trim: '#e3e7ec', cloth: '#b8322a', skin: '#f1c7a0', head: 'knight', weapon: 'sword', blade: '#e9eef5', shield: '#b8322a', cape: '#8d241e' },
  templier: { cls: 'guerrier', body: '#ece6d4', dark: '#a89f86', trim: '#d9a334', cloth: '#e0662a', skin: '#f1c7a0', head: 'greathelm', weapon: 'flamesword', blade: '#ffd27a', shield: '#d9a334', cape: '#f2efe6' },
  berserker: { cls: 'guerrier', body: '#d6a27c', dark: '#7a5a3a', trim: '#b9b0a2', cloth: '#6b4a2e', skin: '#e0b08a', head: 'horns', hair: '#c0662a', weapon: 'axe', blade: '#cfd6dd', fur: '#8d6b4a' },
  // ---------- mage
  erudit: { cls: 'mage', body: '#3654b8', dark: '#22357a', trim: '#e8c45a', cloth: '#3654b8', skin: '#f1c7a0', head: 'wizard', hair: '#e8e8e8', weapon: 'staff', orb: '#8fb0ff' },
  pyromancien: { cls: 'mage', body: '#8e1f17', dark: '#5a120d', trim: '#ffb347', cloth: '#8e1f17', skin: '#f1c7a0', head: 'firehood', weapon: 'staff', orb: '#ff7a2f' },
  necromant: { cls: 'mage', body: '#2a2233', dark: '#17121d', trim: '#7dff8f', cloth: '#2a2233', skin: '#d8d2c8', head: 'skullhood', weapon: 'scythe', orb: '#7dff8f' },
  // ---------- archer
  rodeur: { cls: 'archer', body: '#3f7a3a', dark: '#28502a', trim: '#a37a46', cloth: '#2f5d2c', skin: '#f1c7a0', head: 'hood', weapon: 'bow', wood: '#8a5a2b', string: '#eee' , cape: '#2f5d2c' },
  chasseresse: { cls: 'archer', body: '#b0763a', dark: '#7a4f24', trim: '#e6d3a3', cloth: '#7a4f24', skin: '#e3b48c', head: 'braid', hair: '#e6c35c', weapon: 'bow', wood: '#5b3a1c', string: '#f5e6b8' },
  ombre: { cls: 'archer', body: '#1f2a33', dark: '#11181e', trim: '#2fd6c6', cloth: '#11181e', skin: '#c9b8a6', head: 'mask', weapon: 'bow', wood: '#26323c', string: '#2fd6c6', cape: '#0c1115' },
  // ---------- assassin
  'lame-grise': { cls: 'assassin', body: '#4a4f5c', dark: '#2a2d36', trim: '#c9ced8', cloth: '#2a2d36', skin: '#e8c4a0', head: 'hood', weapon: 'daggers', blade: '#e9eef5', cape: '#1d1f26' },
  'ombre-ecarlate': { cls: 'assassin', body: '#3a0f1c', dark: '#1e0710', trim: '#ff2e63', cloth: '#1e0710', skin: '#d9b8a0', head: 'mask', weapon: 'daggers', blade: '#ff7aa2', cape: '#14040a' },
  'spectre-violet': { cls: 'assassin', body: '#2a1a4a', dark: '#150c27', trim: '#b388ff', cloth: '#150c27', skin: '#cbb8e8', head: 'mask', weapon: 'daggers', blade: '#b388ff', cape: '#0e0820' },
  // ---------- nécromancien
  ossuaire: { cls: 'necromancien', robe: true, body: '#3b3346', dark: '#201a28', trim: '#d8d2c8', cloth: '#3b3346', skin: '#d8d2c8', head: 'skullhood', weapon: 'tome', orb: '#b388ff' },
  liche: { cls: 'necromancien', robe: true, body: '#1f3340', dark: '#0f1a21', trim: '#7cc4ff', cloth: '#1f3340', skin: '#cfe6f0', head: 'skullhood', weapon: 'scythe', orb: '#7cc4ff' },
  monarque: { cls: 'necromancien', robe: true, body: '#160c2c', dark: '#07030f', trim: '#7c4dff', cloth: '#160c2c', skin: '#bfb3d9', head: 'crown', weapon: 'tome', orb: '#7c4dff', cape: '#07030f' },
  // ---------- élémentaliste
  tempetiste: { cls: 'elementaliste', robe: true, body: '#2f5fb8', dark: '#1a3570', trim: '#9fe8ff', cloth: '#2f5fb8', skin: '#f1c7a0', head: 'wizard', hair: '#cfe6ff', weapon: 'staff', orb: '#9fe8ff' },
  givremancien: { cls: 'elementaliste', robe: true, body: '#cfe6f0', dark: '#6b8fa8', trim: '#3ea6ff', cloth: '#cfe6f0', skin: '#e3ecf5', head: 'hood', weapon: 'staff', orb: '#bfe9ff', cape: '#8fb6cf' },
  foudroyant: { cls: 'elementaliste', robe: true, body: '#2a1a4a', dark: '#150c27', trim: '#ffe14d', cloth: '#2a1a4a', skin: '#e8c4a0', head: 'firehood', weapon: 'staff', orb: '#ffe14d' },
  // ---------- gardien (tank)
  rempart: { cls: 'gardien', body: '#6b7385', dark: '#3a3f4c', trim: '#cfd6dd', cloth: '#2f4b8a', skin: '#f1c7a0', head: 'greathelm', weapon: 'sword', blade: '#cfd6dd', shield: '#2f4b8a', cape: '#1f3360' },
  paladin: { cls: 'gardien', body: '#ece6d4', dark: '#a89f86', trim: '#ffd54f', cloth: '#f2efe6', skin: '#f1c7a0', head: 'knight', weapon: 'flamesword', blade: '#fff2b0', shield: '#d9a334', cape: '#f2efe6' },
  titan: { cls: 'gardien', body: '#4a2a1a', dark: '#24140c', trim: '#ff8a3d', cloth: '#5a1a10', skin: '#d6a27c', head: 'horns', hair: '#5a1a10', weapon: 'axe', blade: '#ffb08a', shield: '#5a1a10', fur: '#3a2418' },
  // ---------- ombres invoquées par le nécromancien
  'shadow-soldier': { cls: 'shadow', body: '#1a1030', dark: '#0d0820', trim: '#b388ff', cloth: '#1a1030', skin: '#0d0820', head: 'mask', weapon: 'sword', blade: '#b388ff' },
  'shadow-knight': { cls: 'shadow', body: '#140b28', dark: '#08041a', trim: '#7c4dff', cloth: '#2a1257', skin: '#08041a', head: 'greathelm', weapon: 'flamesword', blade: '#c7a6ff', shield: '#2a1257', cape: '#08041a' },
};
export const DEFAULT_SKIN = { guerrier: 'chevalier', mage: 'erudit', archer: 'rodeur', assassin: 'lame-grise', necromancien: 'ossuaire', elementaliste: 'tempetiste', gardien: 'rempart' };

// ------------------------------------------------------------------ outils
function ell(ctx, x, y, rx, ry, fill) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}
function rr(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}
function circ(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}
const ease = (k) => 1 - (1 - k) * (1 - k);

/** Ombre portée commune. */
export function shadow(ctx, x, y, rx, ry = rx * 0.38) {
  ell(ctx, x, y, rx, ry, 'rgba(0,0,0,0.35)');
}

// ------------------------------------------------------------------ héros
export function drawHero(ctx, o) {
  const S = SKINS[o.skin] ?? SKINS[DEFAULT_SKIN[o.cls]];
  const flash = o.hurt > 0;
  const C = (c) => (flash ? '#ffffff' : c);
  const t = o.t;
  let fx = Math.cos(o.face) >= 0 ? 1 : -1;
  if (o.spin) fx = Math.sin(t * 28) > 0 ? 1 : -1;
  const w = o.walk;
  const bob = o.moving ? Math.abs(Math.sin(w)) * 1.6 : Math.sin(t * 2.4) * 0.6;
  const atkK = o.atk && o.atk.age < 0.35 ? o.atk.age / 0.35 : null;

  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.translate(o.x, o.y);
  if (o.scale) ctx.scale(o.scale, o.scale);
  shadow(ctx, 0, 9, 9);
  if (o.dash === 2) { // roulade : le corps tourne sur lui-même
    ctx.translate(0, -4);
    ctx.rotate(fx * ((t * 22) % (Math.PI * 2)));
    ctx.translate(0, 4);
  } else if (o.dash === 1) {
    ctx.rotate(Math.cos(o.face) * 0.25);
  }
  ctx.translate(0, -bob);

  const behind = Math.sin(o.face) < -0.35; // visée vers le haut : arme derrière le corps
  if (behind) drawHeroWeapon(ctx, S, o, fx, atkK, C);

  ctx.save();
  ctx.scale(fx, 1);
  // cape
  if (S.cape) {
    const sway = o.moving ? Math.sin(w) * 1.5 : Math.sin(t * 2) * 0.6;
    ctx.beginPath();
    ctx.moveTo(-5, -6);
    ctx.quadraticCurveTo(-10 - sway, 2, -8 - sway * 1.5, 8);
    ctx.lineTo(-1, 7);
    ctx.lineTo(2, -6);
    ctx.fillStyle = C(S.cape);
    ctx.fill();
  }
  // jambes
  const s1 = o.moving ? Math.sin(w) : 0;
  const lift = (v) => Math.max(0, v) * 2;
  const robe = S.cls === 'mage' || S.robe;
  if (!robe) {
    rr(ctx, -5 + s1 * 1.5, 3 - lift(s1), 4, 7, 1.5, C(S.dark));
    rr(ctx, 1 - s1 * 1.5, 3 - lift(-s1), 4, 7, 1.5, C(S.dark));
    rr(ctx, -5.5 + s1 * 1.5, 8 - lift(s1), 5, 2.5, 1, C('#2b211c'));
    rr(ctx, 0.5 - s1 * 1.5, 8 - lift(-s1), 5, 2.5, 1, C('#2b211c'));
  }
  // corps
  if (robe) {
    const hem = o.moving ? Math.sin(w * 2) * 1 : Math.sin(t * 3) * 0.5;
    ctx.beginPath();
    ctx.moveTo(-6, -6);
    ctx.lineTo(6, -6);
    ctx.lineTo(8 + hem, 9);
    ctx.quadraticCurveTo(0, 11, -8 - hem, 9);
    ctx.closePath();
    ctx.fillStyle = C(S.body);
    ctx.fill();
    ctx.fillStyle = C(S.dark);
    ctx.fillRect(-1, -5, 2, 13);
    ctx.fillStyle = C(S.trim);
    ctx.fillRect(-7.5 - hem, 8, 15 + hem * 2, 1.5);
  } else {
    rr(ctx, -6.5, -7, 13, 11, 4, C(S.body));
    if (S.fur) { rr(ctx, -7, -8, 14, 4, 2, C(S.fur)); }
    ctx.fillStyle = C(S.dark);
    ctx.fillRect(-6.5, 1, 13, 2); // ceinture
    ctx.fillStyle = C(S.trim);
    ctx.fillRect(-1, 1, 2, 2);
    if ((S.cls === 'guerrier' || S.cls === 'gardien') && S.head !== 'horns') {
      ctx.fillStyle = C(S.cloth); // tabard
      ctx.fillRect(-3, -6, 6, 9);
      if (S.head === 'greathelm') { ctx.fillStyle = C(S.trim); ctx.fillRect(-0.75, -5, 1.5, 6); ctx.fillRect(-2.5, -3, 5, 1.5); }
    }
  }
  // bras arrière + bouclier
  rr(ctx, -9, -5, 3.5, 8, 1.5, C(S.dark));
  if (S.shield && S.cls === 'gardien') {
    // pavois du gardien : grand bouclier qui couvre tout le flanc
    rr(ctx, -14, -9, 8, 17, 2.5, C(S.shield), flash ? null : '#00000088');
    ctx.fillStyle = C(S.trim);
    ctx.fillRect(-14, -9, 8, 1.5);
    ctx.fillRect(-10.75, -7, 1.5, 14);
    ctx.fillRect(-13, -1.5, 6, 1.5);
  } else if (S.shield) {
    rr(ctx, -12, -4, 6, 9, 2.5, C(S.shield), flash ? null : '#00000066');
    ctx.fillStyle = C(S.trim);
    ctx.fillRect(-9.75, -2.5, 1.5, 6);
  }
  // tête
  drawHeroHead(ctx, S, t, C, o);
  ctx.restore();

  if (!behind) drawHeroWeapon(ctx, S, o, fx, atkK, C);
  ctx.restore();
}

function drawHeroHead(ctx, S, t, C) {
  const hy = -12.5;
  switch (S.head) {
    case 'knight':
      circ(ctx, 0, hy, 6.5, C(S.body));
      rr(ctx, -6.5, hy - 1, 13, 7, 2, C(S.dark));
      ctx.fillStyle = C('#111');
      ctx.fillRect(0, hy + 1, 6, 1.5); // fente du heaume
      ctx.beginPath(); // plumet
      ctx.moveTo(-1, hy - 6);
      ctx.quadraticCurveTo(-8, hy - 12 + Math.sin(t * 3), -10, hy - 4);
      ctx.quadraticCurveTo(-5, hy - 7, -1, hy - 4);
      ctx.fillStyle = C(S.cloth);
      ctx.fill();
      break;
    case 'greathelm':
      rr(ctx, -6.5, hy - 6.5, 13, 13, 3, C(S.body));
      ctx.fillStyle = C(S.trim);
      ctx.fillRect(-6.5, hy - 1, 13, 1.5);
      ctx.fillRect(-0.75, hy - 6, 1.5, 12);
      ctx.fillStyle = C('#1a1208');
      ctx.fillRect(1.5, hy + 1.5, 4.5, 1.3);
      break;
    case 'horns':
      circ(ctx, 0, hy, 6, C(S.skin));
      ctx.fillStyle = C(S.hair);
      ctx.beginPath(); ctx.arc(0, hy + 3, 5.5, 0.1, Math.PI - 0.1); ctx.fill(); // barbe
      rr(ctx, -6.5, hy - 6.5, 13, 5, 2, C(S.trim)); // casque
      ctx.fillStyle = C('#eadfc8');
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 5, hy - 4);
        ctx.quadraticCurveTo(s * 12, hy - 6, s * 10, hy - 13);
        ctx.quadraticCurveTo(s * 9, hy - 7, s * 3, hy - 5);
        ctx.fill();
      }
      circ(ctx, 3, hy - 0.5, 1, C('#222'));
      break;
    case 'wizard':
      circ(ctx, 0, hy, 6, C(S.skin));
      ctx.fillStyle = C(S.hair);
      ctx.beginPath(); ctx.moveTo(-4, hy + 2); ctx.quadraticCurveTo(0, hy + 13, 5, hy + 2); ctx.fill();
      circ(ctx, 3, hy - 0.5, 1, C('#222'));
      ctx.beginPath(); // chapeau pointu qui oscille
      ctx.ellipse(0, hy - 4, 9, 2.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = C(S.dark);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-5.5, hy - 4.5);
      ctx.quadraticCurveTo(-2, hy - 14, -6 + Math.sin(t * 2) * 1.5, hy - 19);
      ctx.lineTo(5.5, hy - 4.5);
      ctx.fillStyle = C(S.body);
      ctx.fill();
      ctx.fillStyle = C(S.trim);
      ctx.fillRect(-5, hy - 6.5, 10, 1.5);
      circ(ctx, 1, hy - 10, 1, C(S.trim));
      break;
    case 'firehood':
    case 'skullhood': {
      ctx.beginPath();
      ctx.arc(0, hy, 7, Math.PI, 0);
      ctx.lineTo(7, hy + 5);
      ctx.lineTo(-7, hy + 5);
      ctx.fillStyle = C(S.dark);
      ctx.fill();
      circ(ctx, 1.5, hy + 0.5, 4.5, C(S.head === 'skullhood' ? S.skin : '#1a0d0a'));
      if (S.head === 'skullhood') {
        circ(ctx, 0.5, hy, 1.2, C('#111'));
        circ(ctx, 3.5, hy, 1.2, C('#111'));
        circ(ctx, 0.5, hy, 0.6, C(S.trim));
        circ(ctx, 3.5, hy, 0.6, C(S.trim));
      } else {
        circ(ctx, 0.5, hy, 0.9, C('#ffcf66'));
        circ(ctx, 3.5, hy, 0.9, C('#ffcf66'));
        for (let i = 0; i < 3; i++) { // flammes au sommet de la capuche
          const f = Math.sin(t * 9 + i * 2) * 1.5;
          ctx.beginPath();
          ctx.moveTo(-4 + i * 3.5, hy - 5);
          ctx.quadraticCurveTo(-5 + i * 3.5 + f, hy - 10, -3 + i * 3.5, hy - 12 - f);
          ctx.quadraticCurveTo(-1 + i * 3.5, hy - 8, -1 + i * 3.5, hy - 5);
          ctx.fillStyle = C(i === 1 ? '#ffd27a' : S.trim);
          ctx.fill();
        }
      }
      ctx.fillStyle = C(S.trim);
      ctx.fillRect(-7, hy + 4, 14, 1.3);
      break;
    }
    case 'crown': {
      ctx.beginPath();
      ctx.arc(0, hy, 7, Math.PI, 0);
      ctx.lineTo(7, hy + 5);
      ctx.lineTo(-7, hy + 5);
      ctx.fillStyle = C(S.dark);
      ctx.fill();
      circ(ctx, 1.5, hy + 0.5, 4.5, C('#05020a'));
      ctx.fillStyle = C(S.trim);
      ctx.shadowColor = S.trim;
      ctx.shadowBlur = flashless(C) ? 8 : 0;
      ctx.fillRect(0, hy - 0.5, 1.8, 1.2);
      ctx.fillRect(3.2, hy - 0.5, 1.8, 1.2);
      // couronne d'ombre aux pointes vacillantes
      for (let i = 0; i < 5; i++) {
        const f = Math.sin(t * 6 + i * 1.7) * 1.2;
        ctx.beginPath();
        ctx.moveTo(-6 + i * 3, hy - 5);
        ctx.lineTo(-4.5 + i * 3, hy - 10 - (i % 2 ? 0 : 2) - f);
        ctx.lineTo(-3 + i * 3, hy - 5);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      break;
    }
    case 'hood':
      circ(ctx, 0, hy, 6, C(S.skin));
      circ(ctx, 3, hy - 0.5, 1, C('#222'));
      ctx.beginPath();
      ctx.arc(0, hy - 0.5, 7, Math.PI * 0.95, Math.PI * 0.1);
      ctx.lineTo(-2, hy - 2);
      ctx.fillStyle = C(S.cloth);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-6, hy - 3);
      ctx.lineTo(-11, hy + 2 + Math.sin(t * 3));
      ctx.lineTo(-6, hy + 2);
      ctx.fill();
      break;
    case 'braid':
      circ(ctx, 0, hy, 6, C(S.skin));
      ctx.beginPath();
      ctx.arc(-0.5, hy - 1, 6.5, Math.PI * 0.95, Math.PI * 0.05);
      ctx.fillStyle = C(S.hair);
      ctx.fill();
      for (let i = 0; i < 3; i++) circ(ctx, -6 - i * 1.2, hy + 2 + i * 3 + Math.sin(t * 3 + i) * 0.6, 2, C(S.hair));
      ctx.fillStyle = C('#b8322a');
      ctx.fillRect(-6, hy - 3.5, 12, 1.5);
      circ(ctx, 3, hy, 1, C('#222'));
      break;
    case 'mask':
      circ(ctx, 0, hy, 6, C(S.body));
      ctx.beginPath();
      ctx.arc(0, hy - 0.5, 7, Math.PI, 0);
      ctx.fillStyle = C(S.cloth);
      ctx.fill();
      ctx.fillStyle = C('#0b0f13');
      ctx.fillRect(-5, hy - 1.5, 11, 3);
      ctx.fillStyle = C(S.trim);
      ctx.shadowColor = S.trim;
      ctx.shadowBlur = flashless(C) ? 6 : 0;
      ctx.fillRect(1.5, hy - 0.8, 2, 1.3);
      ctx.fillRect(4.2, hy - 0.8, 1.6, 1.3);
      ctx.shadowBlur = 0;
      break;
    default:
      circ(ctx, 0, hy, 6, C(S.skin));
  }
}
const flashless = (C) => C('#000') !== '#ffffff';

function drawHeroWeapon(ctx, S, o, fx, atkK, C) {
  const t = o.t;
  ctx.save();
  ctx.translate(fx * 6, -2);
  let ang = o.face;
  if (S.weapon === 'sword' || S.weapon === 'flamesword' || S.weapon === 'axe') {
    if (o.spin) ang = t * 26;
    else if (atkK !== null) ang = o.face - 1.3 + ease(atkK) * 2.6; // moulinet de -75° à +75°
    else ang = o.face + (o.moving ? Math.sin(o.walk) * 0.15 : 0) - 0.5 * fx * 0.6;
    ctx.rotate(ang);
    rr(ctx, -2, -1.5, 5, 3, 1, C('#5a3a22')); // poignée
    ctx.fillStyle = C(S.trim);
    ctx.fillRect(2.5, -4, 2, 8); // garde
    if (S.weapon === 'axe') {
      ctx.fillStyle = C('#6b4a2e');
      ctx.fillRect(3, -1, 14, 2);
      ctx.beginPath();
      ctx.moveTo(12, -1);
      ctx.quadraticCurveTo(20, -9, 19, 0);
      ctx.quadraticCurveTo(20, 9, 12, 1);
      ctx.fillStyle = C(S.blade);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(4.5, -1.8);
      ctx.lineTo(19, -1);
      ctx.lineTo(21.5, 0);
      ctx.lineTo(19, 1);
      ctx.lineTo(4.5, 1.8);
      ctx.fillStyle = C(S.blade);
      if (S.weapon === 'flamesword' && !o.hurt) { ctx.shadowColor = '#ff8a3d'; ctx.shadowBlur = 8; }
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  } else if (S.weapon === 'staff' || S.weapon === 'scythe') {
    const cast = atkK !== null ? Math.sin(atkK * Math.PI) : 0;
    ang = o.face * cast + (-Math.PI / 2 + fx * 0.25) * (1 - cast);
    ctx.rotate(ang);
    ctx.fillStyle = C('#6b4a2e');
    ctx.fillRect(-6, -1, 24, 2);
    if (S.weapon === 'scythe') {
      ctx.beginPath();
      ctx.moveTo(17, 0);
      ctx.quadraticCurveTo(14, 12, 4, 13);
      ctx.quadraticCurveTo(12, 8, 15, 0);
      ctx.fillStyle = C('#c8d0d8');
      ctx.fill();
    }
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    ctx.shadowColor = S.orb;
    ctx.shadowBlur = o.hurt ? 0 : 6 + pulse * 6 + cast * 12;
    circ(ctx, 19, 0, 3.2 + cast * 1.5, C(S.orb));
    ctx.shadowBlur = 0;
    circ(ctx, 18.2, -1, 1.1, C('#ffffffcc'));
  } else if (S.weapon === 'daggers') {
    // deux dagues : estocs rapides alternés
    const stab = atkK !== null ? Math.sin(atkK * Math.PI) : 0;
    ang = o.face + (o.moving ? Math.sin(o.walk) * 0.2 : 0);
    ctx.rotate(ang);
    for (const [dy, k] of [[-3, stab], [3, atkK !== null ? Math.sin(Math.min(1, atkK * 1.6) * Math.PI) * 0.6 : 0]]) {
      ctx.save();
      ctx.translate(k * 7, dy);
      rr(ctx, -2, -1, 4, 2, 1, C('#2b211c'));
      ctx.beginPath();
      ctx.moveTo(2, -1.4);
      ctx.lineTo(11, 0);
      ctx.lineTo(2, 1.4);
      ctx.fillStyle = C(S.blade);
      if (!o.hurt && S.trim) { ctx.shadowColor = S.blade; ctx.shadowBlur = 4 + k * 8; }
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.restore();
    }
  } else if (S.weapon === 'tome') {
    // grimoire flottant qui s'ouvre au lancer
    const cast = atkK !== null ? Math.sin(atkK * Math.PI) : 0;
    ctx.rotate(0);
    const fy = -8 + Math.sin(t * 3) * 1.5 - cast * 3;
    ctx.save();
    ctx.translate(Math.cos(o.face) * (4 + cast * 4), fy);
    const open = 0.3 + cast * 0.7;
    ctx.fillStyle = C(S.dark);
    ctx.fillRect(-6 * open - 1, -4, 6 * open + 1, 8);
    ctx.fillRect(0, -4, 6 * open + 1, 8);
    ctx.fillStyle = C('#e8e0d0');
    ctx.fillRect(-6 * open, -3, 6 * open, 6);
    ctx.fillRect(1, -3, 6 * open - 1, 6);
    ctx.shadowColor = S.orb;
    ctx.shadowBlur = o.hurt ? 0 : 6 + cast * 14;
    circ(ctx, 0.5, 0, 1.6 + cast * 1.5, C(S.orb));
    ctx.shadowBlur = 0;
    ctx.restore();
  } else if (S.weapon === 'bow') {
    ctx.rotate(o.face);
    const draw = atkK !== null ? (atkK < 0.6 ? atkK / 0.6 : 1 - (atkK - 0.6) / 0.4) : 0.15;
    ctx.strokeStyle = C(S.wood);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-2, 0, 11, -1.15, 1.15);
    ctx.stroke();
    const sx = -2 + Math.cos(1.15) * 11;
    const sy = Math.sin(1.15) * 11;
    const pull = sx - draw * 7;
    ctx.strokeStyle = C(S.string);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(sx, -sy);
    ctx.lineTo(pull, 0);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    if (draw > 0.2 || atkK === null) { // flèche encochée
      ctx.strokeStyle = C('#e9e2c9');
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pull, 0);
      ctx.lineTo(pull + 15, 0);
      ctx.stroke();
      ctx.fillStyle = C('#cfd6dd');
      ctx.beginPath(); ctx.moveTo(pull + 17, 0); ctx.lineTo(pull + 14, -2); ctx.lineTo(pull + 14, 2); ctx.fill();
    }
  }
  ctx.restore();
  // main
  circ(ctx, fx * 6 + Math.cos(ang) * 1, -2 + Math.sin(ang) * 1, 2.2, C(S.skin));
}

// ------------------------------------------------------------------ monstres
export function drawEnemy(ctx, e, o) {
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.globalAlpha = o.alpha ?? 1;
  const C = (c) => (o.hurt > 0 ? '#ffffff' : c);
  if (e.ty === 'brulegriffe') drawHound(ctx, o, C);
  else if (e.ty === 'archerCendre') drawSkeleton(ctx, o, C);
  else drawPriest(ctx, o, C);
  ctx.restore();
}

function drawHound(ctx, o, C) {
  const t = o.t;
  const fx = Math.cos(o.face) >= 0 ? 1 : -1;
  const w = o.walk * 1.4;
  const atkK = o.atk && o.atk.age < 0.3 ? o.atk.age / 0.3 : null;
  const lunge = atkK !== null ? Math.sin(atkK * Math.PI) * 6 : 0;
  shadow(ctx, 0, 8, 11);
  ctx.scale(fx, 1);
  ctx.translate(lunge, o.moving ? -Math.abs(Math.sin(w)) * 1.5 : 0);
  // queue de flammes
  for (let i = 0; i < 3; i++) {
    const f = Math.sin(t * 10 + i * 1.7) * 2;
    ctx.beginPath();
    ctx.moveTo(-9, -2);
    ctx.quadraticCurveTo(-15 - i * 2, -6 + f, -17 - i * 2.5, -12 + f);
    ctx.quadraticCurveTo(-13, -4, -9, 1);
    ctx.fillStyle = C(['#ff4b1f', '#ff8a3d', '#ffd27a'][i]);
    ctx.globalAlpha *= 0.9;
    ctx.fill();
  }
  ctx.globalAlpha = o.alpha ?? 1;
  // pattes (trot)
  const legs = [[-7, 0], [-3, Math.PI], [4, Math.PI * 0.5], [8, Math.PI * 1.5]];
  for (const [lx, ph] of legs) {
    const s = o.moving ? Math.sin(w + ph) * 2.5 : 0;
    rr(ctx, lx + s - 1.5, 2, 3, 7 - Math.max(0, -s), 1.2, C('#5a1a08'));
  }
  // corps
  ctx.beginPath();
  ctx.ellipse(0, -1, 11, 6.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = C('#c2410c');
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -3.5, 9, 3.5, 0, Math.PI, 0);
  ctx.fillStyle = C('#7c2207');
  ctx.fill();
  // fissures de braise
  ctx.strokeStyle = C(`rgba(255,${180 + Math.sin(t * 6) * 60},80,0.9)`);
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-6, -3); ctx.lineTo(-3, 0); ctx.lineTo(0, -2); ctx.lineTo(3, 1); ctx.stroke();
  // tête
  ctx.save();
  ctx.translate(10, -5);
  ctx.rotate(atkK !== null ? -0.3 : Math.sin(t * 3) * 0.05);
  ctx.beginPath();
  ctx.ellipse(0, 0, 6, 5, 0, 0, Math.PI * 2);
  ctx.fillStyle = C('#d4511a');
  ctx.fill();
  ctx.beginPath(); // museau / gueule
  ctx.moveTo(3, -1);
  ctx.lineTo(10, 0);
  ctx.lineTo(3, 3 + (atkK !== null ? 3 : 0));
  ctx.fillStyle = C('#a8360c');
  ctx.fill();
  if (atkK !== null) { ctx.fillStyle = C('#fff'); ctx.fillRect(4, 1, 1, 1.5); ctx.fillRect(6, 1.2, 1, 1.5); }
  ctx.beginPath(); // oreilles
  ctx.moveTo(-3, -3); ctx.lineTo(-5, -10); ctx.lineTo(0, -4); ctx.fillStyle = C('#7c2207'); ctx.fill();
  ctx.shadowColor = '#ffd27a';
  ctx.shadowBlur = o.hurt ? 0 : 6;
  circ(ctx, 2, -1.5, 1.4, C('#ffe066'));
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawSkeleton(ctx, o, C) {
  const t = o.t;
  const fx = Math.cos(o.face) >= 0 ? 1 : -1;
  const w = o.walk;
  const bob = o.moving ? Math.abs(Math.sin(w)) * 1.4 : Math.sin(t * 2) * 0.5;
  const atkK = o.atk && o.atk.age < 0.45 ? o.atk.age / 0.45 : null;
  shadow(ctx, 0, 9, 8);
  ctx.translate(0, -bob);
  ctx.save();
  ctx.scale(fx, 1);
  // cape en lambeaux
  ctx.beginPath();
  ctx.moveTo(-6, -7);
  for (let i = 0; i <= 4; i++) ctx.lineTo(-7 + i * 3.5, 6 + (i % 2) * 3 + Math.sin(t * 4 + i) * 0.8);
  ctx.lineTo(6, -7);
  ctx.fillStyle = C('#3a3a40');
  ctx.fill();
  // jambes osseuses
  const s1 = o.moving ? Math.sin(w) : 0;
  ctx.strokeStyle = C('#d8d3c4');
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-2, 3); ctx.lineTo(-3 + s1 * 2, 10);
  ctx.moveTo(2, 3); ctx.lineTo(3 - s1 * 2, 10);
  ctx.stroke();
  // côtes
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-3.5, -4 + i * 2.5); ctx.lineTo(3.5, -4 + i * 2.5); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 3); ctx.stroke();
  // crâne
  circ(ctx, 0, -11, 5.5, C('#e6e0cf'));
  rr(ctx, -2.5, -8, 6, 3, 1, C('#e6e0cf'));
  circ(ctx, 0.8, -11.5, 1.5, C('#151515'));
  circ(ctx, 3.6, -11.5, 1.5, C('#151515'));
  ctx.shadowColor = '#ff7a2f';
  ctx.shadowBlur = o.hurt ? 0 : 5;
  circ(ctx, 0.8, -11.5, 0.6, C('#ff9a4a'));
  circ(ctx, 3.6, -11.5, 0.6, C('#ff9a4a'));
  ctx.shadowBlur = 0;
  ctx.restore();
  // arc
  ctx.save();
  ctx.translate(fx * 5, -3);
  ctx.rotate(o.face);
  const draw = atkK !== null ? (atkK < 0.7 ? atkK / 0.7 : 1 - (atkK - 0.7) / 0.3) : 0;
  ctx.strokeStyle = C('#4a3a2a');
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(-2, 0, 10, -1.1, 1.1); ctx.stroke();
  const sx = -2 + Math.cos(1.1) * 10;
  const sy = Math.sin(1.1) * 10;
  ctx.strokeStyle = C('#bbb');
  ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(sx, -sy); ctx.lineTo(sx - draw * 6, 0); ctx.lineTo(sx, sy); ctx.stroke();
  ctx.restore();
}

function drawPriest(ctx, o, C) {
  const t = o.t;
  const fx = Math.cos(o.face) >= 0 ? 1 : -1;
  const hover = Math.sin(t * 2.5 + o.seed) * 2;
  const atkK = o.atk && o.atk.age < 0.5 ? o.atk.age / 0.5 : null;
  shadow(ctx, 0, 10, 7 - hover * 0.4);
  ctx.translate(0, -3 + hover);
  ctx.save();
  ctx.scale(fx, 1);
  // robe flottante
  ctx.beginPath();
  ctx.moveTo(-5, -8);
  ctx.lineTo(5, -8);
  ctx.lineTo(8, 6);
  for (let i = 0; i <= 4; i++) ctx.lineTo(8 - i * 4, 6 + Math.sin(t * 5 + i * 1.3) * 2 + (i % 2) * 2);
  ctx.closePath();
  ctx.fillStyle = C('#5b2a86');
  ctx.fill();
  ctx.fillStyle = C('#c89bff');
  ctx.fillRect(-1, -7, 2, 12);
  // capuche
  ctx.beginPath();
  ctx.arc(0, -11, 6.5, Math.PI, 0);
  ctx.lineTo(6.5, -6);
  ctx.lineTo(-6.5, -6);
  ctx.fillStyle = C('#3c1a5c');
  ctx.fill();
  circ(ctx, 1.5, -9.5, 4, C('#120818'));
  ctx.shadowColor = '#d9b3ff';
  ctx.shadowBlur = o.hurt ? 0 : 6;
  circ(ctx, 0.3, -10, 0.9, C('#e6ccff'));
  circ(ctx, 3, -10, 0.9, C('#e6ccff'));
  ctx.shadowBlur = 0;
  ctx.restore();
  // bâton et orbe
  const raise = atkK !== null ? Math.sin(atkK * Math.PI) : 0;
  ctx.save();
  ctx.translate(fx * 7, -2 - raise * 4);
  ctx.fillStyle = C('#3a2a1a');
  ctx.fillRect(-1, -12, 2, 20);
  const pulse = 0.5 + 0.5 * Math.sin(t * 4 + o.seed);
  ctx.shadowColor = '#c89bff';
  ctx.shadowBlur = o.hurt ? 0 : 6 + pulse * 6 + raise * 14;
  circ(ctx, 0, -14, 3 + raise * 1.5, C('#c89bff'));
  ctx.shadowBlur = 0;
  ctx.restore();
}

// ------------------------------------------------------------------ Gardien des Braises
export function drawBoss(ctx, b, o) {
  const t = o.t;
  const fx = Math.cos(o.face) >= 0 ? 1 : -1;
  const C = (c) => (o.hurt > 0 ? '#ffffff' : c);
  const p2 = b.ph === 2;
  const charging = b.st === 'charging';
  const windup = b.st === 'novaWindup';
  const w = o.walk * 0.8;
  const stomp = o.moving ? Math.abs(Math.sin(w)) * 2.5 : Math.sin(t * 1.5) * 1;
  const glow = 0.6 + 0.4 * Math.sin(t * (p2 ? 7 : 4));
  ctx.save();
  ctx.translate(o.x, o.y);
  // halo de chaleur
  const R = 30;
  const grd = ctx.createRadialGradient(0, -8, 6, 0, -8, R * (p2 ? 2.1 : 1.6));
  grd.addColorStop(0, p2 ? `rgba(255,120,30,${0.35 + 0.25 * glow})` : 'rgba(255,80,30,0.25)');
  grd.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(0, -8, R * 2.1, 0, Math.PI * 2); ctx.fill();
  shadow(ctx, 0, 22, 26, 9);
  ctx.scale(fx, 1);
  if (charging) ctx.rotate(0.22);
  ctx.translate(0, -stomp);
  // jambes
  const s1 = o.moving ? Math.sin(w) : 0;
  rr(ctx, -15 + s1 * 3, 6, 11, 16 - Math.max(0, s1) * 3, 4, C('#2a1a17'));
  rr(ctx, 4 - s1 * 3, 6, 11, 16 - Math.max(0, -s1) * 3, 4, C('#2a1a17'));
  // bras (levés pendant l'annonce de la nova)
  const armA = windup ? -2.3 : charging ? -0.4 : Math.sin(w) * 0.35;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 20, -14);
    ctx.rotate(side === 1 ? armA : -armA * (windup ? 1 : -1));
    rr(ctx, -6, -2, 12, 24, 5, C('#3a2420'));
    ctx.strokeStyle = C(`rgba(255,${120 + 80 * glow},40,0.9)`);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-2, 4); ctx.lineTo(2, 10); ctx.lineTo(-1, 16); ctx.stroke();
    circ(ctx, 0, 24, 8, C('#4a2e28'));
    if (windup) { ctx.shadowColor = '#ff5a1f'; ctx.shadowBlur = 20; circ(ctx, 0, 24, 5, C('#ff8a3d')); ctx.shadowBlur = 0; }
    ctx.restore();
  }
  // torse rocheux
  ctx.beginPath();
  ctx.moveTo(-22, -22);
  ctx.lineTo(22, -22);
  ctx.lineTo(16, 10);
  ctx.lineTo(-16, 10);
  ctx.closePath();
  ctx.fillStyle = C(charging ? '#5a2018' : '#3a2420');
  ctx.fill();
  // cœur de lave et fissures
  ctx.shadowColor = '#ff5a1f';
  ctx.shadowBlur = o.hurt ? 0 : 14 * glow;
  circ(ctx, 0, -8, 6 + glow * 1.5, C(p2 ? '#ffd27a' : '#ff8a3d'));
  ctx.strokeStyle = C(`rgba(255,${130 + 90 * glow},50,${0.7 + 0.3 * glow})`);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-4, -12); ctx.lineTo(-12, -18); ctx.lineTo(-16, -10);
  ctx.moveTo(4, -4); ctx.lineTo(10, 2); ctx.lineTo(14, -6);
  ctx.moveTo(-3, -2); ctx.lineTo(-8, 6);
  if (p2) { ctx.moveTo(5, -12); ctx.lineTo(14, -18); ctx.moveTo(-10, 0); ctx.lineTo(-15, 4); }
  ctx.stroke();
  ctx.shadowBlur = 0;
  // tête et cornes
  rr(ctx, -10, -36, 20, 16, 5, C('#2e1b18'));
  ctx.fillStyle = C('#1a0f0d');
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 8, -34);
    ctx.quadraticCurveTo(s * 20, -40, s * 18, -52);
    ctx.quadraticCurveTo(s * 14, -42, s * 4, -36);
    ctx.fill();
  }
  ctx.shadowColor = '#ffdd99';
  ctx.shadowBlur = o.hurt ? 0 : 10;
  ctx.fillStyle = C(p2 ? '#fff2b0' : '#ffdd99');
  ctx.fillRect(-6, -30, 5, 2.5);
  ctx.fillRect(3, -30, 5, 2.5);
  ctx.shadowBlur = 0;
  // couronne de flammes (phase 2)
  if (p2) {
    for (let i = 0; i < 5; i++) {
      const f = Math.sin(t * 12 + i * 1.9) * 3;
      ctx.beginPath();
      ctx.moveTo(-10 + i * 5, -36);
      ctx.quadraticCurveTo(-12 + i * 5 + f, -46, -9 + i * 5, -52 - f);
      ctx.quadraticCurveTo(-6 + i * 5, -44, -5 + i * 5, -36);
      ctx.fillStyle = C(i % 2 ? '#ffd27a' : '#ff5a1f');
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Ombre invoquée (soldat ou chevalier) : silhouette sombre, yeux et aura violets. */
export function drawShadowAlly(ctx, kind, o) {
  const big = kind === 'knight';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(o.x, o.y + 6, 2, o.x, o.y + 6, big ? 26 : 16);
  g.addColorStop(0, 'rgba(124,77,255,0.45)');
  g.addColorStop(1, 'rgba(124,77,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(o.x, o.y + 6, big ? 26 : 16, big ? 10 : 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  drawHero(ctx, { ...o, cls: 'shadow', skin: big ? 'shadow-knight' : 'shadow-soldier', scale: big ? 1.35 : 0.95, alpha: (o.alpha ?? 1) * 0.92 });
}
