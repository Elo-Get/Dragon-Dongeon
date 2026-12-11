// Effets visuels côté client : particules, décalques au sol et effets temporisés déclenchés par le serveur (fx).
// Purement décoratif : le serveur reste seul juge des dégâts.

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const FX_LIFE = {
  dmg: 850, slash: 220, boom: 450, heal: 650, rain: 350, claw: 260, death: 500, summon: 900, phase2: 1100,
  warcry: 700, buff: 500, cast: 200, dash: 300, impact: 450, spinStart: 400, frost: 650, meteor: 700,
  shield: 450, lvl: 1600, rankUp: 700,
  evolve: 2200, stealth: 500, ambush: 450, flurry: 520, drain: 700, arise: 900, domain: 1300, ally: 220, gate: 900,
  chest: 900, mimic: 900, dodge: 700, blink: 380, fuse: 400, roar: 900, bslash: 320,
  chain: 420, taunt: 900, blinkP: 450, echo: 600, storm: 380,
};

const PALETTE = {
  fire: ['#ffd27a', '#ff8a3d', '#ff5a1f', '#ffb347'],
  frost: ['#e6fbff', '#9fe7ff', '#5cc8ff'],
  arcane: ['#c9d6ff', '#8fb0ff', '#5f7dff'],
  holy: ['#f0dcff', '#c89bff', '#9b5cff'],
  gold: ['#fff2b0', '#ffd54f', '#ffb300'],
  heal: ['#c8ffd9', '#69f0ae', '#2ecc71'],
  ash: ['#8a8a8a', '#b5b5b5', '#5e5e5e'],
  nature: ['#d9ffb0', '#9be36b', '#5fb83a'],
  teal: ['#c6fffa', '#2fd6c6', '#159e93'],
  blood: ['#ff8a80', '#ff5252', '#c62828'],
  shadow: ['#b388ff', '#7c4dff', '#3d1a78', '#1a0b33'],
  system: ['#e3f2ff', '#7cc4ff', '#3ea6ff'],
  neon: ['#ff7aa2', '#ff2e63', '#b3123f'],
};
const CHEST_FX = { bois: ['#d9a334', '#fff2b0', '#8a5a2b'], argent: ['#e6ecff', '#9aa3b5', '#ffffff'], or: ['#fff2b0', '#ffd54f', '#ffb300'], systeme: ['#e3f2ff', '#7cc4ff', '#3ea6ff'], eclat: ['#ff7aa2', '#ff2e63', '#b3123f'] };
const DEATH_COLORS = { brulegriffe: PALETTE.fire, archerCendre: PALETTE.ash, pretreCendres: PALETTE.holy, boss: PALETTE.fire };

export class Vfx {
  constructor() {
    this.parts = [];
    this.decals = [];
    this.timed = [];
    this.shake = 0;
  }

  // ------------------------------------------------------------ particules
  spawn(p) {
    if (this.parts.length > 1400) this.parts.shift();
    this.parts.push({ g: 0, drag: 0.92, size: 2, glow: true, shape: 'dot', rot: 0, ...p, max: p.life });
  }

  burst(x, y, n, { colors = PALETTE.fire, speed = [40, 140], life = [300, 700], size = [1.5, 3.5], g = 0, drag = 0.9, glow = true, shape = 'dot', up = 0 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = rand(speed[0], speed[1]);
      this.spawn({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, life: rand(life[0], life[1]), size: rand(size[0], size[1]), color: pick(colors), g, drag, glow, shape, rot: a });
    }
  }

  ring(x, y, r, n, opts = {}) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.random() * 0.2;
      const v = rand(...(opts.speed ?? [60, 120]));
      this.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(...(opts.life ?? [300, 600])), size: rand(...(opts.size ?? [1.5, 3])), color: pick(opts.colors ?? PALETTE.fire), glow: true, shape: opts.shape ?? 'dot', rot: a, drag: 0.88 });
    }
  }

  smoke(x, y, n, colors = ['#3a3330', '#4a423d', '#2a2421']) {
    for (let i = 0; i < n; i++) {
      this.spawn({ x: x + rand(-6, 6), y: y + rand(-4, 4), vx: rand(-15, 15), vy: rand(-35, -10), life: rand(500, 1000), size: rand(4, 8), color: pick(colors), glow: false, shape: 'smoke', drag: 0.96 });
    }
  }

  trail(kind, x, y, a) {
    switch (kind) {
      case 'fireball': case 'ember':
        for (let i = 0; i < 2; i++) this.spawn({ x: x + rand(-3, 3), y: y + rand(-3, 3), vx: -Math.cos(a) * 30 + rand(-15, 15), vy: -Math.sin(a) * 30 + rand(-25, 5), life: rand(200, 420), size: rand(2, kind === 'fireball' ? 4.5 : 3.2), color: pick(PALETTE.fire) });
        if (Math.random() < 0.3) this.smoke(x, y, 1);
        break;
      case 'orb':
        this.spawn({ x: x + rand(-2, 2), y: y + rand(-2, 2), vx: rand(-10, 10), vy: rand(-10, 10), life: rand(200, 350), size: rand(1, 2.4), color: pick(PALETTE.arcane) });
        break;
      case 'pierce':
        this.spawn({ x, y, vx: rand(-8, 8), vy: rand(-8, 8), life: rand(180, 300), size: rand(1.2, 2.4), color: pick(PALETTE.nature) });
        break;
      case 'volley':
        if (Math.random() < 0.5) this.spawn({ x, y, vx: 0, vy: 0, life: 150, size: 1.5, color: '#fff3c4' });
        break;
      case 'holy':
        this.spawn({ x: x + rand(-2, 2), y: y + rand(-2, 2), vx: rand(-8, 8), vy: rand(-8, 8), life: rand(200, 400), size: rand(1, 2.4), color: pick(PALETTE.holy) });
        break;
      case 'void':
        this.spawn({ x: x + rand(-2, 2), y: y + rand(-2, 2), vx: rand(-10, 10), vy: rand(-10, 10), life: rand(200, 380), size: rand(1.2, 2.6), color: pick(PALETTE.shadow) });
        break;
      case 'frost':
        if (Math.random() < 0.7) this.spawn({ x, y, vx: rand(-8, 8), vy: rand(-8, 8), life: rand(180, 320), size: rand(1, 2), color: pick(PALETTE.frost), shape: 'shard' });
        break;
      case 'spore':
        if (Math.random() < 0.5) this.spawn({ x, y, vx: rand(-12, 12), vy: rand(-20, 0), life: rand(300, 500), size: rand(1.5, 2.5), color: pick(PALETTE.nature), glow: false });
        break;
      case 'blood':
        if (Math.random() < 0.6) this.spawn({ x, y, vx: rand(-6, 6), vy: rand(0, 30), life: rand(200, 360), size: rand(1.2, 2.2), color: pick(PALETTE.blood), glow: false });
        break;
      case 'ash':
        if (Math.random() < 0.6) this.smoke(x, y, 1, ['#6d6763', '#8a8480']);
        break;
      case 'soul':
        for (let i = 0; i < 2; i++) this.spawn({ x: x + rand(-3, 3), y: y + rand(-3, 3), vx: -Math.cos(a) * 40 + rand(-12, 12), vy: -Math.sin(a) * 40 + rand(-12, 12), life: rand(220, 420), size: rand(1.2, 3), color: pick(PALETTE.shadow) });
        break;
      default:
        break;
    }
  }

  update(dt) {
    const keep = [];
    for (const p of this.parts) {
      p.life -= dt * 1000;
      if (p.life <= 0) continue;
      p.vx *= p.drag ** (dt * 60);
      p.vy = p.vy * p.drag ** (dt * 60) + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.shape === 'smoke') p.size += dt * 6;
      keep.push(p);
    }
    this.parts = keep;
    const now = performance.now();
    this.decals = this.decals.filter((d) => now - d.born < d.life);
    this.timed = this.timed.filter((f) => now - f.born < (FX_LIFE[f.k] ?? 400));
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1000);
  }

  drawParticles(ctx) {
    for (const p of this.parts) {
      const a = Math.max(0, p.life / p.max);
      ctx.globalAlpha = p.shape === 'smoke' ? a * 0.45 : a;
      ctx.globalCompositeOperation = p.glow ? 'lighter' : 'source-over';
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.shape === 'line') {
        ctx.lineWidth = p.size * 0.6;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05);
        ctx.stroke();
      } else if (p.shape === 'plus') {
        ctx.fillRect(p.x - p.size, p.y - p.size * 0.3, p.size * 2, p.size * 0.6);
        ctx.fillRect(p.x - p.size * 0.3, p.y - p.size, p.size * 0.6, p.size * 2);
      } else if (p.shape === 'shard') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(p.size * 2, 0); ctx.lineTo(0, p.size * 0.7); ctx.lineTo(-p.size, 0); ctx.lineTo(0, -p.size * 0.7);
        ctx.fill();
        ctx.restore();
      } else if (p.shape === 'arrow') {
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - 2, p.y - 12);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (p.shape === 'smoke' ? 1 : (0.6 + 0.4 * a)), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawDecals(ctx) {
    const now = performance.now();
    for (const d of this.decals) {
      const k = (now - d.born) / d.life;
      ctx.globalAlpha = (1 - k) * d.alpha;
      const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r);
      g.addColorStop(0, d.c0);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  decal(x, y, r, c0, life = 2500, alpha = 1) {
    this.decals.push({ x, y, r, c0, life, alpha, born: performance.now() });
  }

  // ------------------------------------------------------------ effets envoyés par le serveur
  /**
   * Reçoit un effet (coordonnées déjà en pixels) ; `at` = position de l'entité source si connue.
   */
  onFx(f, at, T) {
    f.born = performance.now();
    switch (f.k) {
      case 'slash':
        if (f.big) { this.burst(f.x + Math.cos(f.a) * f.r * T * 0.8, f.y + Math.sin(f.a) * f.r * T * 0.8, 14, { colors: PALETTE.gold, speed: [60, 160], life: [200, 400] }); this.shake = Math.max(this.shake, 90); }
        break;
      case 'warcry':
        this.ring(f.x, f.y, 6, 26, { colors: PALETTE.gold, speed: [120, 200], life: [400, 700], shape: 'line' });
        this.shake = Math.max(this.shake, 150);
        break;
      case 'shield':
        this.ring(f.x, f.y, 14, 18, { colors: PALETTE.arcane, speed: [10, 30], life: [300, 600], shape: 'shard' });
        break;
      case 'cast':
        if (at) {
          const x = at.x + Math.cos(f.a) * 12;
          const y = at.y + Math.sin(f.a) * 12 - 4;
          const c = { fire: PALETTE.fire, orb: PALETTE.arcane, meteor: PALETTE.fire, bow: ['#fff3c4', '#ffffff'], volley: PALETTE.gold, sky: PALETTE.nature }[f.c] ?? PALETTE.holy;
          this.burst(x, y, f.c === 'meteor' || f.c === 'volley' ? 16 : 6, { colors: c, speed: [20, 80], life: [120, 300], size: [1, 2.5] });
          if (f.c === 'meteor') this.ring(at.x, at.y + 6, 16, 20, { colors: PALETTE.fire, speed: [5, 20], life: [500, 800] });
          if (f.c === 'sky') for (let i = 0; i < 6; i++) this.spawn({ x: at.x + rand(-4, 4), y: at.y - 10, vx: rand(-20, 20), vy: -rand(220, 300), life: 300, size: 2, color: '#e9e2c9', shape: 'line', glow: false, drag: 1 });
        }
        break;
      case 'dash':
        this.smoke(f.x, f.y + 8, 6, ['#5a4a3e', '#6e5c4e', '#4a3c32']);
        if (f.c === 'charge') this.shake = Math.max(this.shake, 80);
        break;
      case 'impact':
        this.burst(f.x, f.y + 6, 18, { colors: ['#c9b49a', '#8a735c', '#fff3c4'], speed: [60, 160], life: [200, 500], glow: false });
        this.decal(f.x, f.y + 6, 26, 'rgba(30,20,10,0.55)', 1500);
        this.shake = Math.max(this.shake, 160);
        break;
      case 'spinStart':
        this.ring(f.x, f.y, f.r * T * 0.5, 24, { colors: ['#ffffff', '#e9eef5', '#ffd27a'], speed: [80, 160], life: [250, 450], shape: 'line' });
        break;
      case 'frost':
        this.ring(f.x, f.y, 8, 36, { colors: PALETTE.frost, speed: [f.r * T * 1.6, f.r * T * 2.4], life: [350, 600], shape: 'shard', size: [2, 4] });
        this.decal(f.x, f.y, f.r * T, 'rgba(150,230,255,0.45)', 2200);
        break;
      case 'meteor':
        this.burst(f.x, f.y, 70, { colors: f.cols ?? PALETTE.fire, speed: [80, 320], life: [400, 900], size: [2, 5] });
        this.ring(f.x, f.y, f.r * T * 0.6, 30, { colors: PALETTE.fire, speed: [60, 140] });
        this.smoke(f.x, f.y, 18);
        this.decal(f.x, f.y, f.r * T * 1.1, 'rgba(20,8,4,0.8)', 5000);
        this.decal(f.x, f.y, f.r * T * 0.8, 'rgba(255,90,20,0.5)', 1500);
        this.shake = Math.max(this.shake, 450);
        break;
      case 'boom':
        this.burst(f.x, f.y, f.fire ? 50 : 34, { colors: f.cols ?? PALETTE.fire, speed: [60, f.r * T * 4], life: [300, 650], size: [1.5, 4] });
        this.smoke(f.x, f.y, f.fire ? 12 : 6);
        this.decal(f.x, f.y, f.r * T, 'rgba(25,10,5,0.6)', 3000);
        this.shake = Math.max(this.shake, f.fire ? 350 : 140);
        break;
      case 'rain':
        if (f.c === 'storm') {
          // orage de l'élémentaliste : éclairs qui frappent la zone
          for (let i = 0; i < 3; i++) {
            const a = Math.random() * TAU;
            const d = Math.sqrt(Math.random()) * f.r * T;
            const x = f.x + Math.cos(a) * d;
            const y = f.y + Math.sin(a) * d;
            this.timed.push({ k: 'storm', x, y, born: performance.now(), seg: Array.from({ length: 6 }, (_, j) => [x + rand(-10, 10), y - 110 + j * 22]) });
            this.burst(x, y, 8, { colors: ['#ffffff', '#ffe14d', '#9fe8ff'], speed: [40, 140], life: [150, 320], shape: 'line' });
          }
          this.decal(f.x, f.y, f.r * T * 0.9, 'rgba(120,200,255,0.18)', 900);
          break;
        }
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * TAU;
          const d = Math.sqrt(Math.random()) * f.r * T;
          const x = f.x + Math.cos(a) * d;
          const y = f.y + Math.sin(a) * d;
          this.spawn({ x: x + 6, y: y - 70, vx: -15, vy: 420, life: 160, size: 2, color: '#e9e2c9', shape: 'arrow', glow: false, drag: 1 });
          this.spawn({ x, y, vx: rand(-30, 30), vy: rand(-30, 0), life: rand(250, 450), size: rand(1, 2), color: '#9b8a74', glow: false });
        }
        break;
      case 'heal':
        for (let i = 0; i < 10; i++) this.spawn({ x: f.x + rand(-10, 10), y: f.y + rand(-4, 10), vx: rand(-6, 6), vy: -rand(25, 55), life: rand(500, 900), size: rand(2, 3), color: pick(PALETTE.heal), shape: 'plus', drag: 0.98 });
        break;
      case 'buff':
        for (let i = 0; i < 12; i++) this.spawn({ x: f.x + rand(-9, 9), y: f.y + rand(-2, 10), vx: rand(-5, 5), vy: -rand(40, 80), life: rand(400, 700), size: rand(1.5, 2.5), color: pick(PALETTE.blood), shape: 'line', drag: 0.97 });
        break;
      case 'claw':
        this.burst(f.x, f.y, 6, { colors: PALETTE.blood, speed: [40, 110], life: [200, 380], glow: false });
        break;
      case 'death': {
        const big = f.type === 'boss';
        this.burst(f.x, f.y, big ? 140 : 28, { colors: f.cols ?? DEATH_COLORS[f.type] ?? PALETTE.ash, speed: [40, big ? 380 : 150], life: [400, big ? 1600 : 800], size: [1.5, big ? 6 : 3.5], up: 20 });
        this.smoke(f.x, f.y, big ? 30 : 6);
        for (let i = 0; i < (big ? 12 : 3); i++) this.spawn({ x: f.x + rand(-6, 6), y: f.y, vx: rand(-8, 8), vy: -rand(30, 60), life: rand(800, 1400), size: rand(2, 3.5), color: '#fff3c4', drag: 0.99 });
        if (big) this.shake = 900;
        if (f.el) this.ring(f.x, f.y, 10, 24, { colors: PALETTE.gold, speed: [80, 180], life: [400, 700], shape: 'line' });
        break;
      }
      case 'chest': {
        const c = CHEST_FX[f.c] ?? PALETTE.gold;
        this.burst(f.x, f.y - 4, f.c === 'bois' ? 18 : 40, { colors: c, speed: [40, 180], life: [400, 900], up: 60, g: 120 });
        for (let i = 0; i < (f.c === 'bois' ? 4 : 10); i++) this.spawn({ x: f.x + rand(-6, 6), y: f.y - 6, vx: rand(-60, 60), vy: -rand(80, 180), life: rand(600, 1000), size: rand(2, 3), color: '#ffd54f', shape: 'coin', g: 360, drag: 0.99 });
        if (f.c === 'systeme' || f.c === 'eclat') { this.ring(f.x, f.y, 6, 30, { colors: c, speed: [100, 220], life: [500, 900], shape: 'line' }); this.shake = Math.max(this.shake, 200); }
        break;
      }
      case 'mimic':
        this.burst(f.x, f.y, 30, { colors: PALETTE.neon, speed: [60, 200], life: [300, 600], shape: 'shard' });
        this.shake = Math.max(this.shake, 300);
        break;
      case 'blink':
        if (f.from) this.smoke(f.from[0], f.from[1], f.big ? 14 : 6, ['#140827', '#22103f', '#341a5e']);
        this.ring(f.x, f.y, f.big ? 30 : 12, f.big ? 30 : 14, { colors: f.cols ?? PALETTE.shadow, speed: [-80, -30], life: [250, 450] });
        break;
      case 'chain':
        // chaîne d'éclairs : un arc entre chaque cible touchée
        for (const [x, y] of f.pts ?? []) this.burst(x, y, 10, { colors: ['#ffffff', '#ffe14d', '#9fe8ff'], speed: [40, 150], life: [150, 320], shape: 'line' });
        this.shake = Math.max(this.shake, 60);
        break;
      case 'taunt':
        this.ring(f.x, f.y, f.r * T * 0.3, 32, { colors: ['#ffd54f', '#ff8a3d', '#ffffff'], speed: [f.r * T * 1.2, f.r * T * 1.8], life: [300, 500], shape: 'line' });
        this.shake = Math.max(this.shake, 180);
        break;
      case 'blinkP':
        if (f.from) this.burst(f.from[0], f.from[1], 16, { colors: PALETTE.frost, speed: [30, 100], life: [200, 400], shape: 'shard' });
        this.ring(f.x, f.y, 6, 36, { colors: PALETTE.frost, speed: [f.r * T * 1.6, f.r * T * 2.4], life: [300, 550], shape: 'shard', size: [2, 4] });
        this.decal(f.x, f.y, f.r * T, 'rgba(150,230,255,0.4)', 1800);
        break;
      case 'echo':
        this.ring(f.x, f.y, 10, 18, { colors: PALETTE.system, speed: [40, 90], life: [300, 500] });
        break;
      case 'fuse':
        this.burst(f.x, f.y - 10, 8, { colors: PALETTE.fire, speed: [30, 90], life: [150, 300] });
        break;
      case 'roar':
        this.ring(f.x, f.y, 20, f.small ? 20 : 40, { colors: f.cols ?? PALETTE.neon, speed: [160, 320], life: [400, 800], shape: 'line' });
        this.shake = Math.max(this.shake, f.small ? 250 : 600);
        break;
      case 'bslash':
        this.burst(f.x, f.y, 24, { colors: ['#ffffff', '#ff7aa2', '#ff2e63'], speed: [80, 220], life: [200, 400], shape: 'line' });
        this.shake = Math.max(this.shake, 200);
        break;
      case 'summon':
        this.ring(f.x, f.y, 30, 40, { colors: PALETTE.holy.concat(PALETTE.fire), speed: [-90, -40], life: [400, 800] });
        break;
      case 'phase2':
        this.burst(f.x, f.y, 120, { colors: PALETTE.fire, speed: [100, 420], life: [500, 1100], size: [2, 6] });
        this.shake = 700;
        break;
      case 'lvl':
        for (let i = 0; i < 40; i++) this.spawn({ x: f.x + rand(-10, 10), y: f.y + rand(-4, 12), vx: rand(-6, 6), vy: -rand(40, 140), life: rand(700, 1400), size: rand(1.5, 3), color: pick(PALETTE.gold), drag: 0.985 });
        break;
      case 'rankUp':
        this.ring(f.x, f.y, 10, 16, { colors: PALETTE.gold.concat(PALETTE.arcane), speed: [20, 60], life: [400, 700] });
        break;
      case 'evolve':
        this.ring(f.x, f.y, 6, 60, { colors: PALETTE.system.concat(PALETTE.shadow), speed: [120, 260], life: [600, 1200], size: [2, 4] });
        for (let i = 0; i < 50; i++) this.spawn({ x: f.x + rand(-14, 14), y: f.y + rand(-4, 14), vx: rand(-8, 8), vy: -rand(80, 220), life: rand(900, 1700), size: rand(1.5, 3.5), color: pick(PALETTE.system), shape: 'line', drag: 0.985 });
        this.shake = Math.max(this.shake, 400);
        break;
      case 'stealth':
        this.smoke(f.x, f.y + 4, 14, ['#1a0b33', '#2b1650', '#3d1a78']);
        this.ring(f.x, f.y, 8, 18, { colors: PALETTE.shadow, speed: [30, 80], life: [300, 600] });
        break;
      case 'ambush':
        this.burst(f.x, f.y, 30, { colors: PALETTE.neon.concat(PALETTE.shadow), speed: [80, 260], life: [250, 500], shape: 'line' });
        if (f.r) this.ring(f.x, f.y, f.r * T * 0.6, 30, { colors: PALETTE.shadow, speed: [60, 140] });
        this.shake = Math.max(this.shake, 200);
        break;
      case 'flurry':
        for (const [px, py] of f.pts ?? []) this.burst(px * T, py * T, 14, { colors: PALETTE.neon.concat(['#ffffff']), speed: [60, 200], life: [200, 400], shape: 'line' });
        this.shake = Math.max(this.shake, 220);
        break;
      case 'drain':
        for (let i = 0; i < 40; i++) {
          const ang = Math.random() * TAU;
          const d = f.r * T * rand(0.6, 1);
          this.spawn({ x: f.x + Math.cos(ang) * d, y: f.y + Math.sin(ang) * d, vx: -Math.cos(ang) * d * 2.2, vy: -Math.sin(ang) * d * 2.2, life: 450, size: rand(1.5, 3), color: pick(PALETTE.neon.concat(PALETTE.shadow)), drag: 0.97 });
        }
        this.decal(f.x, f.y, f.r * T, 'rgba(60,10,60,0.35)', 1500);
        break;
      case 'arise':
        this.ring(f.x, f.y + 6, 24, 30, { colors: PALETTE.shadow, speed: [-60, -20], life: [500, 900] });
        this.smoke(f.x, f.y + 8, 10, ['#140827', '#22103f', '#341a5e']);
        break;
      case 'domain':
        this.ring(f.x, f.y, f.r * T * 0.3, 70, { colors: PALETTE.shadow.concat(PALETTE.system), speed: [120, 260], life: [600, 1100] });
        this.decal(f.x, f.y, f.r * T, 'rgba(40,10,80,0.45)', 4000);
        this.shake = Math.max(this.shake, 500);
        break;
      case 'ally':
        this.burst(f.x + Math.cos(f.a ?? 0) * 12, f.y + Math.sin(f.a ?? 0) * 12, f.big ? 10 : 5, { colors: PALETTE.shadow, speed: [40, 120], life: [150, 300], shape: 'line' });
        break;
      case 'unsummon':
        this.smoke(f.x, f.y, 6, ['#140827', '#22103f', '#341a5e']);
        break;
      default:
        break;
    }
    if (FX_LIFE[f.k]) this.timed.push(f);
  }

  drawTimed(ctx, T) {
    const now = performance.now();
    for (const f of this.timed) {
      const k = (now - f.born) / (FX_LIFE[f.k] ?? 400);
      const a = 1 - k;
      ctx.globalAlpha = Math.max(0, a);
      switch (f.k) {
        case 'dmg': {
          const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15));
          const size = (f.t === 'p' ? 14 : 12) + Math.min(8, f.v / 12);
          ctx.font = `800 ${Math.round(size * pop)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#000c';
          const y = f.y - k * 26;
          const x = f.x + (f.drift ?? 0) * k * 14;
          ctx.strokeText(f.v, x, y);
          ctx.fillStyle = f.t === 'p' ? '#ff5252' : f.t === 'c' ? '#ff2e63' : f.t === 'b' ? '#ff8a3d' : f.t === 't' ? '#c8ff7a' : (f.v >= 40 ? '#ffd54f' : '#fff3c4');
          ctx.fillText(f.v, x, y);
          break;
        }
        case 'slash': {
          // croissant : bord extérieur net, traîne qui s'efface
          const half = (f.w / 2) * Math.PI / 180;
          const R = f.r * T * (0.75 + 0.25 * k);
          const sweep = -half + (2 * half) * Math.min(1, k * 2.2);
          ctx.save();
          ctx.translate(f.x, f.y - 4);
          ctx.rotate(f.a);
          ctx.globalCompositeOperation = 'lighter';
          const grad = ctx.createRadialGradient(0, 0, R * 0.45, 0, 0, R);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(0.75, f.big ? 'rgba(255,200,90,0.55)' : 'rgba(255,255,255,0.35)');
          grad.addColorStop(1, f.big ? 'rgba(255,240,180,0.95)' : 'rgba(255,255,255,0.85)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, R, -half, sweep);
          ctx.arc(0, 0, R * 0.55, sweep, -half, true);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          ctx.globalCompositeOperation = 'source-over';
          break;
        }
        case 'dodge':
          ctx.font = '10px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#000c';
          ctx.strokeText('ESQUIVE', f.x, f.y - k * 22);
          ctx.fillStyle = '#9fe7ff';
          ctx.fillText('ESQUIVE', f.x, f.y - k * 22);
          break;
        case 'mimic':
          ctx.font = '12px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#000c';
          ctx.strokeText('!!', f.x, f.y - 24 - k * 10);
          ctx.fillStyle = '#ff2e63';
          ctx.fillText('!!', f.x, f.y - 24 - k * 10);
          break;
        case 'chest':
          ctx.strokeStyle = `rgba(255,213,79,${a})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(f.x, f.y, 6 + k * 40, 0, TAU); ctx.stroke();
          break;
        case 'chain':
        case 'storm': {
          // éclair en zigzag (recalculé à chaque image : il crépite)
          const pts = f.k === 'storm' ? f.seg : f.pts;
          if (!pts || pts.length < 2) break;
          ctx.globalCompositeOperation = 'lighter';
          for (const [w, col] of [[6 * a + 1, 'rgba(120,200,255,0.5)'], [2, 'rgba(255,255,230,0.95)']]) {
            ctx.strokeStyle = col;
            ctx.lineWidth = w;
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) {
              const [x0, y0] = pts[i - 1];
              const [x1, y1] = pts[i];
              const mx = (x0 + x1) / 2 + rand(-6, 6);
              const my = (y0 + y1) / 2 + rand(-6, 6);
              ctx.lineTo(mx, my);
              ctx.lineTo(x1, y1);
            }
            ctx.stroke();
          }
          ctx.globalCompositeOperation = 'source-over';
          break;
        }
        case 'taunt':
          ctx.strokeStyle = `rgba(255,213,79,${a * 0.9})`;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(f.x, f.y, 8 + k * f.r * T, 0, TAU); ctx.stroke();
          ctx.font = '12px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.lineWidth = 4; ctx.strokeStyle = '#000c';
          ctx.strokeText('!', f.x, f.y - 30 - k * 10);
          ctx.fillStyle = '#ffd54f';
          ctx.fillText('!', f.x, f.y - 30 - k * 10);
          break;
        case 'blinkP':
          if (f.from) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = `rgba(159,231,255,${a * 0.85})`;
            ctx.lineWidth = 4 * a + 1;
            ctx.beginPath(); ctx.moveTo(f.from[0], f.from[1]); ctx.lineTo(f.x, f.y); ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
          }
          break;
        case 'echo':
          ctx.strokeStyle = `rgba(124,196,255,${a})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(f.x, f.y, 10 + k * 24, 0, TAU); ctx.stroke();
          break;
        case 'blink':
          if (f.from) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = `rgba(178,107,255,${a * 0.8})`;
            ctx.lineWidth = (f.big ? 6 : 3) * a + 1;
            ctx.beginPath(); ctx.moveTo(f.from[0], f.from[1]); ctx.lineTo(f.x, f.y); ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
          }
          break;
        case 'roar':
          for (let i = 0; i < 3; i++) {
            const kk = Math.min(1, k * 1.2 + i * 0.15);
            ctx.strokeStyle = `rgba(255,46,99,${(1 - kk) * 0.8})`;
            ctx.lineWidth = 5 - i * 1.5;
            ctx.beginPath(); ctx.arc(f.x, f.y, 20 + kk * (f.small ? 90 : 180), 0, TAU); ctx.stroke();
          }
          break;
        case 'bslash': {
          const r = (f.r ?? 1.5) * T;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(255,120,160,${a})`;
          ctx.lineWidth = 6 * a + 1;
          ctx.beginPath(); ctx.arc(f.x, f.y, r * (0.6 + 0.4 * k), -2.4, 0.8); ctx.stroke();
          ctx.restore();
          break;
        }
        case 'warcry':
          for (let i = 0; i < 2; i++) {
            const kk = Math.min(1, k * 1.3 + i * 0.2);
            ctx.strokeStyle = `rgba(255,213,79,${(1 - kk) * 0.9})`;
            ctx.lineWidth = 4 - i * 1.5;
            ctx.beginPath(); ctx.arc(f.x, f.y, 10 + kk * 90, 0, TAU); ctx.stroke();
          }
          break;
        case 'boom':
        case 'meteor': {
          const r = f.r * T * (0.3 + 0.9 * Math.sqrt(k));
          const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
          g.addColorStop(0, `rgba(255,240,200,${a})`);
          g.addColorStop(0.4, `rgba(255,140,40,${a * 0.8})`);
          g.addColorStop(1, 'rgba(255,60,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.fill();
          ctx.strokeStyle = `rgba(255,200,120,${a * 0.8})`;
          ctx.lineWidth = 3 * a + 1;
          ctx.beginPath(); ctx.arc(f.x, f.y, r * 1.15, 0, TAU); ctx.stroke();
          break;
        }
        case 'frost': {
          const r = f.r * T * Math.min(1, k * 2);
          ctx.strokeStyle = `rgba(200,245,255,${a})`;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.stroke();
          ctx.fillStyle = `rgba(120,210,255,${a * 0.25})`;
          ctx.fill();
          for (let i = 0; i < 12; i++) { // pointes de glace
            const ang = (i / 12) * TAU;
            ctx.fillStyle = `rgba(220,250,255,${a})`;
            ctx.beginPath();
            ctx.moveTo(f.x + Math.cos(ang) * r, f.y + Math.sin(ang) * r);
            ctx.lineTo(f.x + Math.cos(ang + 0.08) * (r - 10), f.y + Math.sin(ang + 0.08) * (r - 10));
            ctx.lineTo(f.x + Math.cos(ang - 0.08) * (r - 10), f.y + Math.sin(ang - 0.08) * (r - 10));
            ctx.fill();
          }
          break;
        }
        case 'impact':
        case 'spinStart':
          ctx.strokeStyle = f.k === 'impact' ? `rgba(230,210,180,${a})` : `rgba(255,255,255,${a})`;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(f.x, f.y + 4, 6 + k * (f.k === 'impact' ? 40 : (f.r ?? 2) * T), 0, TAU); ctx.stroke();
          break;
        case 'heal':
          if (f.from) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = `rgba(150,255,190,${a})`;
            ctx.lineWidth = 3 * a + 1;
            ctx.beginPath(); ctx.moveTo(f.from[0], f.from[1] - 14); ctx.lineTo(f.x, f.y); ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
          }
          ctx.strokeStyle = `rgba(105,240,174,${a})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(f.x, f.y, 8 + k * 16, 0, TAU); ctx.stroke();
          break;
        case 'claw':
          ctx.save();
          ctx.translate(f.x, f.y - 4);
          ctx.rotate((f.a ?? 0) + Math.PI / 4);
          ctx.strokeStyle = `rgba(255,120,80,${a})`;
          ctx.lineWidth = 2;
          for (let i = -1; i <= 1; i++) {
            ctx.beginPath();
            ctx.moveTo(-9, i * 4);
            ctx.lineTo(-9 + 18 * Math.min(1, k * 3), i * 4 + 2);
            ctx.stroke();
          }
          ctx.restore();
          break;
        case 'summon': {
          ctx.save();
          ctx.translate(f.x, f.y + 10);
          ctx.scale(1, 0.45);
          ctx.rotate(k * 6);
          ctx.strokeStyle = `rgba(200,120,255,${a})`;
          ctx.lineWidth = 4;
          for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, 20 + i * 12, i, i + 4); ctx.stroke(); }
          ctx.restore();
          break;
        }
        case 'phase2':
          ctx.strokeStyle = `rgba(255,90,30,${a})`;
          ctx.lineWidth = 6 * a + 1;
          ctx.beginPath(); ctx.arc(f.x, f.y, 20 + k * 200, 0, TAU); ctx.stroke();
          break;
        case 'lvl': {
          const g = ctx.createLinearGradient(f.x, f.y - 90, f.x, f.y + 10);
          g.addColorStop(0, 'rgba(255,230,120,0)');
          g.addColorStop(1, `rgba(255,220,100,${a * 0.6})`);
          ctx.fillStyle = g;
          ctx.fillRect(f.x - 12, f.y - 90, 24, 100);
          ctx.font = '800 13px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffe082';
          ctx.strokeStyle = '#000c';
          ctx.lineWidth = 3;
          ctx.strokeText('NIVEAU SUPÉRIEUR', f.x, f.y - 34 - k * 20);
          ctx.fillText('NIVEAU SUPÉRIEUR', f.x, f.y - 34 - k * 20);
          break;
        }
        case 'evolve': {
          // colonne de lumière « système » et anneaux qui montent
          const g = ctx.createLinearGradient(f.x, f.y - 160, f.x, f.y + 12);
          g.addColorStop(0, 'rgba(62,166,255,0)');
          g.addColorStop(1, `rgba(124,196,255,${a * 0.7})`);
          ctx.fillStyle = g;
          ctx.fillRect(f.x - 18 * (1 - k * 0.5), f.y - 160, 36 * (1 - k * 0.5), 172);
          for (let i = 0; i < 3; i++) {
            const kk = (k * 1.5 + i * 0.25) % 1;
            ctx.strokeStyle = `rgba(178,107,255,${(1 - kk) * a})`;
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(f.x, f.y + 8 - kk * 60, 22 + kk * 10, 8 + kk * 3, 0, 0, TAU); ctx.stroke();
          }
          ctx.font = '12px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#e3f2ff';
          ctx.strokeStyle = '#000c';
          ctx.lineWidth = 3;
          const label = f.ev >= 2 ? 'ASCENSION' : 'ÉVEIL';
          ctx.strokeText(label, f.x, f.y - 50 - k * 24);
          ctx.fillText(label, f.x, f.y - 50 - k * 24);
          break;
        }
        case 'flurry': {
          const pts = f.pts ?? [];
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(255,46,99,${a})`;
          ctx.lineWidth = 3 * a + 1;
          ctx.beginPath();
          pts.forEach(([px, py], i) => (i ? ctx.lineTo(px * T, py * T) : ctx.moveTo(px * T, py * T)));
          ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${a})`;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';
          break;
        }
        case 'drain':
        case 'domain': {
          const r = f.r * T * (f.k === 'drain' ? 1 - k * 0.8 : Math.min(1, k * 2.5));
          ctx.strokeStyle = f.k === 'drain' ? `rgba(255,46,99,${a})` : `rgba(178,107,255,${a})`;
          ctx.lineWidth = f.k === 'domain' ? 4 : 2.5;
          ctx.setLineDash(f.k === 'domain' ? [14, 8] : []);
          ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = f.k === 'drain' ? `rgba(120,10,50,${a * 0.2})` : `rgba(40,10,90,${a * 0.25})`;
          ctx.fill();
          break;
        }
        case 'stealth':
        case 'arise':
        case 'ambush':
          ctx.strokeStyle = `rgba(179,136,255,${a})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(f.x, f.y + 8, 8 + k * (f.k === 'ambush' ? 40 : 26), 3 + k * 9, 0, 0, TAU); ctx.stroke();
          break;
        case 'ally': {
          ctx.save();
          ctx.translate(f.x, f.y - 4);
          ctx.rotate(f.a ?? 0);
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(179,136,255,${a})`;
          ctx.lineWidth = f.big ? 4 : 2.5;
          const R = f.big ? 40 : 22;
          ctx.beginPath(); ctx.arc(0, 0, R * (0.7 + 0.3 * k), -0.9, -0.9 + 1.8 * Math.min(1, k * 2.5)); ctx.stroke();
          ctx.restore();
          break;
        }
        default:
          break;
      }
    }
    ctx.globalAlpha = 1;
  }
}

export { PALETTE };
