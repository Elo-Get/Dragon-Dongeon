// Rendu Canvas 2D (vue de dessus, cases de 32 px), interpolation des états et envoi des intentions.
// Le client n'est qu'un terminal : il envoie direction, visée, attaque, sort, amélioration, équipement ; le serveur décide.
import { $, h, CLASS_COLOR, item, itemLabel, toast, SLOTS, skillValue, canUpgrade, pointsAvailable, skillDetails, itemImg, resolveSkill, TIER_NAME, gateInfo, SLOT_NAME, modsList, modText, EQUIP_TYPES, affinityTag, donView, donCard } from './api.js';
import { loadBinds, actionMap, shortLabel, renderKeybindEditor, gameChatEnabled, setGameChat } from './keybinds.js';
import { drawHero, drawBoss, drawShadowAlly, DEFAULT_SKIN } from './sprites.js';
import { drawMonster, drawBossSprite, ELITE_COLOR, shade } from './bestiary.js';
import { Vfx } from './vfx.js';

const TILE = 32;
const RES = 2; // résolution interne doublée : sprites et effets plus nets
const INTERP_DELAY = 100; // ms de retard d'affichage pour interpoler entre deux états (20 Hz)
const ATTACK_FX = new Set(['slash', 'cast', 'claw', 'dash']);
// rayon « normal » de chaque famille de monstre : sert à agrandir les grandes espèces
const FAMILY_BASE = { hound: 0.4, skeleton: 0.38, priest: 0.38, imp: 0.32, slime: 0.36, mushroom: 0.36, bat: 0.28, golem: 0.7, spider: 0.36, wraith: 0.38, brute: 0.48, knight: 0.42, eye: 0.45, mimic: 0.45, goblin: 0.34, treant: 0.62, serpent: 0.36, demon: 0.45, scarab: 0.45, harpy: 0.38, crab: 0.5, elemental: 0.45, cultist: 0.38 };
const CHEST_COLOR = { mystere: ['#5a1a8a', '#2a0a4a', '#ff8a1f'], bois: ['#8a5a2b', '#5b3a1c', '#d9a334'], argent: ['#9aa3b5', '#5b6375', '#e6ecff'], or: ['#d9a334', '#8a5a10', '#fff2b0'], systeme: ['#1f3f6b', '#0b1a33', '#7cc4ff'], eclat: ['#5a0f24', '#2a0512', '#ff2e63'] };
const FX_COLORS = { ice: ['#e6fbff', '#9fe7ff', '#5cc8ff'], void: ['#ff7aa2', '#b26bff', '#3d1a78'], holy: ['#fff2b0', '#ffd54f', '#c89bff'], fire: ['#ffd27a', '#ff8a3d', '#ff5a1f'] };
const lerpHex = (a, b, k) => {
  const pa = parseInt(a.slice(1), 16); const pb = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((sh) => Math.round(((pa >> sh) & 255) + ((((pb >> sh) & 255) - ((pa >> sh) & 255)) * k)));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

export class Game {
  constructor({ canvas, socket, myId, data, info, me, onChat }) {
    Object.assign(this, { canvas, socket, myId, data, info, me, onChat });
    this.ctx = canvas.getContext('2d');
    this.snaps = [];
    this.vfx = new Vfx();
    this.anim = new Map();
    this.trails = new Map();
    this.room = null;
    this.held = new Set();
    this.mouse = { x: 0, y: 0 };
    this.pending = {};
    this.lastSent = '';
    this.lastSentAt = 0;
    this.seq = 0;
    this.ping = null;
    this.ended = false;
    this.loadout = info.loadout ?? null;
    this.skins = new Map(info.players.map((p) => [p.playerId, p.skin ?? DEFAULT_SKIN[p.cls]]));
    this.difficulty = info.difficulty ?? 'normal';
    this.path = info.path ?? (info.rank ? [info.rank] : []);
    this.total = info.total ?? (this.data.rules.dungeon?.rooms ?? 4) + 1;
    this.tier = info.tier ?? 1;
    this.pad = { prev: [], active: false, aim: null, levelUp: false, connected: false };
    this.buffer = null;
    this.minimapOn = localStorage.getItem('dd.minimap') !== '0';
    this.view = { scale: 1, ox: 0, oy: 0, dpr: 1, w: 0, h: 0 };
    this.mouseCss = { x: 0, y: 0 };
    this.cam = null;
    this.minimap = $('#minimap');
    this.mm = this.minimap.getContext('2d');
    this.explored = null;
    $('#path-choice').hidden = true;
    $('#btn-path').onclick = () => this.openPathChoice();
    this.lastFrame = performance.now();
    this.reloadBinds();
    this.bindInput();
    this.sendTimer = setInterval(() => this.sendInput(), 50);
    this.pingTimer = setInterval(() => this.measurePing(), 2000);
    this.raf = requestAnimationFrame((t) => this.frame(t));
    $('#game-inventory').hidden = true;
    $('#game-menu').hidden = true;
    $('#game-score').hidden = true;
    $('#path-choice').hidden = true;
    this.applyChatSetting();
    const diff = this.data.rules.gates?.difficulties?.[this.difficulty];
    this.banner('[SYSTÈME] Un donjon s\'est ouvert', `Palier ${this.tier} · ${info.players.length} chasseur(s) · ${this.total - 1} salles + boss · difficulté ${diff?.name ?? this.difficulty}`, true);
    $('#hud-map').hidden = !this.minimapOn;
  }

  destroy() {
    clearInterval(this.sendTimer);
    clearInterval(this.pingTimer);
    cancelAnimationFrame(this.raf);
    for (const [t, ev, fn] of this.listeners) t.removeEventListener(ev, fn);
    this.listeners = [];
    this.editor?.destroy();
    $('#game-menu').hidden = true;
    $('#game-inventory').hidden = true;
    $('#game-score').hidden = true;
  }

  applyChatSetting() {
    $('#game-chat').hidden = !gameChatEnabled();
  }

  /** (Le hub n'est plus ouvert pendant la partie : la barre du haut est masquée en jeu.) */
  hubOpen() {
    return false;
  }

  // ---------------------------------------------------------------- entrées
  reloadBinds() {
    this.binds = loadBinds();
    this.amap = actionMap(this.binds);
    this.skillKey = null; // HUD reconstruit avec les nouvelles étiquettes
    const b = this.binds;
    const lbl = (a) => shortLabel(b, a) || '—';
    $('#game-help').textContent = `${['up', 'left', 'down', 'right'].map(lbl).join('')} : se déplacer · ${lbl('attack')} : attaquer · ${['spell1', 'spell2', 'spell3', 'spell4'].map(lbl).join(' ')} : sorts · ${lbl('weaponSkill')} : compétence d'arme · ${lbl('levelUp')} + sort : améliorer · ${lbl('potion')} / ${lbl('elixir')} : potion / élixir · ${lbl('inventory')} : équipement · ${lbl('minimap')} : minimap · Tab : scores · Échap : menu · 🎮 manette compatible`;
  }

  isHeld(action) {
    return this.binds[action].some((c) => c && this.held.has(c));
  }

  press(code, e) {
    const actions = this.amap.get(code) ?? [];
    if (actions.length && e) e.preventDefault();
    for (const a of actions) this.act(a);
  }

  /** Une action de jeu (touche ou bouton de manette). */
  act(a) {
    const n = { spell1: 1, spell2: 2, spell3: 3, spell4: 4 }[a];
    if (a === 'weaponSkill') {
      if (this.loadout?.wskill) this.pending.skill = 5;
      else toast('Aucune compétence d\'arme : équipez une arme (principale ou secondaire) d\'une autre classe');
    } else if (n) {
      if (this.isHeld('levelUp') || this.pad.levelUp) this.pending.upgrade = SLOTS[n - 1];
      else {
        this.pending.skill = n;
        // sort presque rechargé : l'appui est mémorisé et relancé dès qu'il est prêt (0,4 s)
        const cd = this.latest()?.players.find((p) => p.id === this.myId)?.cd?.[n - 1] ?? 0;
        if (cd > 0 && cd <= 0.45) this.buffer = { n, until: performance.now() + 450 };
      }
    } else if (a === 'minimap') {
      this.minimapOn = !this.minimapOn;
      localStorage.setItem('dd.minimap', this.minimapOn ? '1' : '0');
      $('#hud-map').hidden = !this.minimapOn;
    } else if (a === 'potion') this.pending.use = 'potion-soin';
    else if (a === 'elixir') this.pending.use = 'elixir-force';
    else if (a === 'inventory') this.toggleInventory();
    else if (a === 'scoreboard') this.showScore(true);
    else if (a === 'chat') {
      if (gameChatEnabled()) $('#game-chat-input').focus();
      else toast('Chat en partie désactivé : activez-le dans le menu (Échap) ou les options');
    }
  }

  bindInput() {
    this.listeners = [];
    const on = (t, ev, fn, opts) => { t.addEventListener(ev, fn, opts); this.listeners.push([t, ev, fn]); };
    const chatInput = $('#game-chat-input');
    on(window, 'keydown', (e) => {
      if (document.activeElement === chatInput) {
        if (e.key === 'Enter') { this.onChat(chatInput.value); chatInput.value = ''; chatInput.blur(); }
        else if (e.key === 'Escape') chatInput.blur();
        return;
      }
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (!$('#path-choice').hidden) { $('#path-choice').hidden = true; return; }
        this.toggleMenu();
        return;
      }
      if (!$('#game-menu').hidden) return;
      if (e.repeat) { if (this.amap.has(e.code)) e.preventDefault(); return; }
      this.held.add(e.code);
      this.press(e.code, e);
    });
    on(window, 'keyup', (e) => {
      this.held.delete(e.code);
      if ((this.amap.get(e.code) ?? []).includes('scoreboard')) this.showScore(false);
    });
    on(window, 'game-chat-changed', () => this.applyChatSetting());
    on(window, 'blur', () => this.held.clear());
    on(this.canvas, 'mousemove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouseCss.x = e.clientX - r.left;
      this.mouseCss.y = e.clientY - r.top;
      this.pad.active = false;
      this.updateMouseWorld();
    });
    on(this.canvas, 'mousedown', (e) => {
      const code = `Mouse${e.button}`;
      this.held.add(code);
      this.press(code, e);
    });
    on(window, 'mouseup', (e) => this.held.delete(`Mouse${e.button}`));
    on(this.canvas, 'contextmenu', (e) => e.preventDefault());
    on(window, 'resize', () => this.resize());
    on(window, 'keybinds-changed', () => this.reloadBinds());
  }

  moveVector() {
    if (this.pad.move) return this.pad.move;
    let x = 0;
    let y = 0;
    if (this.isHeld('up')) y -= 1;
    if (this.isHeld('down')) y += 1;
    if (this.isHeld('left')) x -= 1;
    if (this.isHeld('right')) x += 1;
    const n = Math.hypot(x, y);
    return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
  }

  sendInput() {
    if (this.ended) return;
    const menu = !$('#game-menu').hidden || this.hubOpen();
    const aim = this.pad.active ? this.padAim() : this.mouse;
    const base = {
      move: menu ? { x: 0, y: 0 } : this.moveVector(),
      aim: { x: Math.round(aim.x * 100) / 100, y: Math.round(aim.y * 100) / 100 },
      attack: !menu && (this.isHeld('attack') || this.pad.attack === true),
    };
    if (this.buffer) {
      const cd = this.latest()?.players.find((p) => p.id === this.myId)?.cd?.[this.buffer.n - 1] ?? 0;
      if (performance.now() > this.buffer.until) this.buffer = null;
      else if (cd <= 0) { this.pending.skill = this.buffer.n; this.buffer = null; }
    }
    const key = JSON.stringify(base);
    const hasAction = this.pending.skill || this.pending.use || this.pending.upgrade || this.pending.equip || this.pending.drop;
    const now = performance.now();
    // au plus 20 envois/s (limite serveur : 30), seulement si quelque chose change
    if (!hasAction && key === this.lastSent && now - this.lastSentAt < 250) return;
    const input = { seq: this.seq++, ...base, ...this.pending };
    this.pending = {};
    this.lastSent = key;
    this.lastSentAt = now;
    this.socket.emit('game:input', input);
  }

  // ---------------------------------------------------------------- manette (API Gamepad, disposition standard)
  /**
   * Stick gauche : déplacement · stick droit : visée (sinon visée assistée sur l'ennemi le plus proche)
   * RT / RB : attaque · A B X Y : sorts 1 à 4 · LB maintenu + sort : améliorer · croix haut / bas : potion / élixir
   * croix gauche : équipement · croix droite : minimap · Select : scores · Start : menu.
   */
  pollGamepad() {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    const gp = pads.find((p) => p.mapping === 'standard') ?? pads[0];
    if (!gp) { if (this.pad.connected) { this.pad = { prev: [], active: false, aim: null, levelUp: false, connected: false }; } return; }
    if (!this.pad.connected) { this.pad.connected = true; toast('🎮 Manette détectée : stick gauche pour bouger, stick droit pour viser, A B X Y pour les sorts', 'ok'); this.reloadBinds(); }
    const dz = (v) => (Math.abs(v) < 0.22 ? 0 : v);
    const btn = (i) => !!gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5);
    const pressed = (i) => btn(i) && !this.pad.prev[i];
    const lx = dz(gp.axes[0] ?? 0);
    const ly = dz(gp.axes[1] ?? 0);
    const rx = dz(gp.axes[2] ?? 0);
    const ry = dz(gp.axes[3] ?? 0);
    const any = lx || ly || rx || ry || gp.buttons.some((b) => b.pressed);
    if (any) this.pad.active = true;
    const menuOpen = !$('#game-menu').hidden;
    if (pressed(9)) this.toggleMenu();
    if (pressed(1) && (!$('#game-inventory').hidden || !$('#path-choice').hidden)) { this.toggleInventory(false); $('#path-choice').hidden = true; }
    if (!menuOpen) {
      const n = Math.hypot(lx, ly);
      this.pad.move = n ? { x: lx / Math.max(1, n), y: ly / Math.max(1, n) } : null;
      this.pad.aimDir = Math.hypot(rx, ry) > 0.3 ? { x: rx, y: ry } : null;
      this.pad.attack = btn(7) || btn(5) || !!this.pad.aimDir;
      this.pad.levelUp = btn(4);
      [[0, 'spell1'], [1, 'spell2'], [2, 'spell3'], [3, 'spell4'], [10, 'weaponSkill'], [12, 'potion'], [13, 'elixir'], [14, 'inventory'], [15, 'minimap']].forEach(([i, a]) => {
        if (pressed(i) && !(i === 1 && !$('#game-inventory').hidden)) this.act(a);
      });
      if (btn(8) !== !!this.pad.prev[8]) this.showScore(btn(8));
    } else { this.pad.move = null; this.pad.attack = false; }
    this.pad.prev = gp.buttons.map((b) => b.pressed || b.value > 0.5);
  }

  /** Point visé à la manette : stick droit, sinon l'ennemi le plus proche, sinon devant soi. */
  padAim() {
    const s = this.latest();
    const me = s?.players.find((p) => p.id === this.myId);
    if (!me) return this.mouse;
    if (this.pad.aimDir) return { x: me.x + this.pad.aimDir.x * 5, y: me.y + this.pad.aimDir.y * 5 };
    let best = null;
    let bd = 9 * 9;
    for (const e of [...(s.enemies ?? []), ...(s.boss ? [s.boss] : [])]) {
      const d = (e.x - me.x) ** 2 + (e.y - me.y) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    if (best) return { x: best.x, y: best.y };
    const m = this.pad.move ?? this.pad.lastMove ?? { x: 1, y: 0 };
    if (this.pad.move) this.pad.lastMove = this.pad.move;
    return { x: me.x + m.x * 4, y: me.y + m.y * 4 };
  }

  measurePing() {
    const t0 = performance.now();
    this.socket.timeout(2000).emit('net:ping', Date.now(), (err) => {
      if (!err) { this.ping = Math.round(performance.now() - t0); $('#hud-ping').textContent = `${this.ping} ms`; }
    });
  }

  // ---------------------------------------------------------------- menus
  toggleMenu() {
    const el = $('#game-menu');
    el.hidden = !el.hidden;
    this.held.clear();
    if (el.hidden) { this.editor?.destroy(); this.editor = null; return; }
    $('#game-inventory').hidden = true;
    el.innerHTML = '';
    const editorRoot = h('div');
    el.append(
      h('div', { class: 'row', style: 'justify-content:space-between' },
        h('h3', {}, 'Menu'),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => this.toggleMenu() }, 'Reprendre'),
          h('button', { class: 'danger', onclick: () => { if (window.confirm('Quitter la partie ? Les gains des salles terminées sont conservés.')) this.socket.emit('game:leave', null, () => {}); } }, 'Quitter la partie'))),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: gameChatEnabled(), onchange: (e) => setGameChat(e.target.checked) }),
        ' Afficher le chat pendant la partie'),
      h('h4', {}, 'Touches'), editorRoot);
    this.editor = renderKeybindEditor(editorRoot);
  }

  toggleInventory(force) {
    const el = $('#game-inventory');
    el.hidden = force !== undefined ? !force : !el.hidden;
    if (!el.hidden) this.renderInventory();
  }

  renderInventory() {
    const el = $('#game-inventory');
    if (el.hidden) return;
    const meSnap = this.latest()?.players.find((p) => p.id === this.myId);
    const lo = this.loadout;
    el.innerHTML = '';
    el.append(h('div', { class: 'row', style: 'justify-content:space-between' },
      h('h3', {}, 'Équipement et singularité'),
      h('button', { class: 'link', onclick: () => this.toggleInventory(false) }, `Fermer (${shortLabel(this.binds, 'inventory')})`)));
    if (!lo) { el.append(h('p', { class: 'hint' }, 'Chargement…')); return; }
    const cur = (type) => (lo.equipment[type] ? item(lo.equipment[type]) : null);
    const myCls = this.info.players.find((p) => p.playerId === this.myId)?.cls;
    el.append(h('div', { class: 'equip six' }, EQUIP_TYPES.map((type) => {
      const it = cur(type);
      const pend = lo.pending[type] ? item(lo.pending[type]) : null;
      return h('div', { class: 'eslot', title: it ? itemLabel(it) : '' },
        h('small', {}, SLOT_NAME[type]),
        it ? h('div', { class: `r-${it.rarity} with-img` }, itemImg(it, 28), it.name) : h('div', { class: 'hint' }, 'Vide'),
        it ? affinityTag(it, myCls) : null,
        pend ? h('div', { class: 'pending' }, '⟳ ', h('span', { class: `r-${pend.rarity}` }, pend.name)) : null);
    })));
    if (lo.wskill) el.append(h('p', { class: 'hint' }, `Compétence d'arme : ${lo.wskill.icon ?? '✦'} ${lo.wskill.name} (rang ${lo.wskill.rank}/5) — touche ${shortLabel(this.binds, 'weaponSkill')}`));
    // don : passif unique du personnage
    if (lo.don) el.append(h('h4', {}, 'Don'), donCard(donView(lo.don)));
    // sac de donjon : butin de l'expédition, capacité limitée
    const run = lo.runLoot ?? [];
    const pack = h('div', { class: 'stock pack' });
    if (!run.length) pack.append(h('p', { class: 'hint' }, 'Vide. Le butin d\'équipement trouvé pendant ce donjon arrive ici.'));
    run.forEach((id) => {
      const it = item(id);
      pack.append(h('div', { class: 'line' }, itemImg(it, 24), h('span', { class: `name r-${it.rarity}` }, it.name, ' ', affinityTag(it, myCls)),
        h('button', { class: 'danger small', title: 'Abandonner pour faire de la place (perdu définitivement)', onclick: () => { if (window.confirm(`Abandonner ${it.name} ?`)) this.pending.drop = id; } }, 'Abandonner')));
    });
    el.append(h('h4', {}, `Sac de donjon ${run.length} / ${lo.packCap ?? '?'}`), pack);
    if (lo.stats) {
      el.append(h('div', { class: 'stats' },
        h('span', {}, 'PV ', h('b', {}, Math.round(lo.stats.maxHp))), h('span', {}, 'Att. ', h('b', {}, Math.round(lo.stats.attack))),
        h('span', {}, 'Déf. ', h('b', {}, Math.round(lo.stats.defense))), h('span', {}, 'Vitesse ', h('b', {}, lo.stats.speed))));
    }
    const mods = modsList(lo.mods);
    el.append(h('div', { class: 'mods' }, mods.length ? mods.map((m) => h('span', { class: 'mod' }, m)) : h('span', { class: 'hint' }, 'Aucun bonus passif pour l\'instant.')));
    // voies d'évolution et bénédictions de la partie
    const cls = this.info.players.find((p) => p.playerId === this.myId)?.cls;
    const def = this.data.classes[cls];
    const paths = (lo.paths ?? []).map((id, t) => (id ? def.paths?.[t]?.find((o) => o.id === id) : null));
    const chips = [];
    paths.forEach((p, t) => {
      if (p) chips.push(h('span', { class: 'mod path' }, `★ ${p.name}`));
      else if (t < (lo.tier ?? 0)) chips.push(h('button', { class: 'primary small', onclick: () => this.openPathChoice(t) }, `★ Choisir la voie de l'${TIER_NAME[t + 1]}`));
    });
    for (const id of lo.blessings ?? []) {
      const b = this.data.rules.blessings?.find((x) => x.id === id);
      if (b) chips.push(h('span', { class: 'mod bless', title: modsList(b.mods).join(', ') }, `✚ ${b.name}`));
    }
    if (chips.length) el.append(h('div', { class: 'mods' }, chips));
    el.append(h('p', {}, `Potions de soin : ${meSnap?.it[0] ?? 0} · Élixirs de force : ${meSnap?.it[1] ?? 0}`));
    // réserve : tout équipement de l'inventaire (une autre classe : moins efficace, mais bonus de domaine)
    const counts = new Map();
    for (const id of lo.bag) counts.set(id, (counts.get(id) ?? 0) + 1);
    const ids = [...counts.keys()].sort((a, b) => item(b).value - item(a).value);
    const list = h('div', { class: 'stock' });
    if (!ids.length) list.append(h('p', { class: 'hint' }, 'Aucun équipement de rechange. Terminez des salles et ouvrez des coffres pour gagner du butin !'));
    for (const id of ids) {
      const it = item(id);
      const now = cur(it.type);
      const diff = [];
      for (const [k, lbl] of [['attaque', 'Att.'], ['defense', 'Déf.'], ['pv', 'PV']]) {
        const d = (it.bonus?.[k] ?? 0) - (now?.bonus?.[k] ?? 0);
        if (d) diff.push(h('span', { class: d > 0 ? 'up' : 'down' }, `${d > 0 ? '+' : ''}${d} ${lbl}`));
      }
      const isPending = lo.pending[it.type] === id;
      list.append(h('div', { class: 'line' },
        itemImg(it, 28),
        h('span', { class: `name r-${it.rarity}` }, `${it.name}${counts.get(id) > 1 ? ` ×${counts.get(id)}` : ''} `, affinityTag(it, myCls), h('small', {}, `${SLOT_NAME[it.type] ?? ''} · ${itemLabel(it)}`)),
        h('span', { class: 'diff' }, diff),
        h('button', { class: isPending ? '' : 'primary', onclick: () => { this.pending.equip = id; } }, isPending ? 'Annuler' : 'Équiper (salle suiv.)')));
    }
    el.append(h('h4', {}, 'Réserve (inventaire)'), list,
      h('p', { class: 'hint' }, 'L\'équipement choisi est porté dès le début de la salle suivante, puis sauvegardé sur votre personnage. La boutique et la forge sont accessibles depuis le salon, avant la partie.'));
  }

  /** Choix d'une voie d'évolution (Éveil au niveau 8, Ascension au niveau 15) : définitif pour la partie. */
  openPathChoice(t) {
    const lo = this.loadout;
    const cls = this.info.players.find((p) => p.playerId === this.myId)?.cls;
    const def = this.data.classes[cls];
    if (!lo || !def?.paths) return;
    const tier = t ?? (lo.paths ?? []).findIndex((id, i) => !id && i < (lo.tier ?? 0));
    if (tier < 0 || tier >= (lo.tier ?? 0) || lo.paths?.[tier]) { toast('Aucune voie à choisir pour l\'instant (niveaux 8 et 15)'); return; }
    const el = $('#path-choice');
    el.innerHTML = '';
    el.append(
      h('div', { class: 'sys-title' }, `[SYSTÈME] ${TIER_NAME[tier + 1]} — choisissez votre voie`),
      h('p', { class: 'hint' }, 'Votre singularité : la voie renforce durablement votre personnage (elle reste modifiable dans le hub, contre de l\'or).'),
      h('div', { class: 'path-options' }, def.paths[tier].map((o) => h('button', {
        class: 'path-opt',
        onclick: () => { this.pending.path = { t: tier, id: o.id }; el.hidden = true; },
      }, h('b', {}, o.name), h('span', {}, o.desc), h('em', {}, modsList(o.mods).join(' · '))))),
      h('button', { class: 'link', onclick: () => { el.hidden = true; } }, 'Plus tard (bouton ★ en bas de l\'écran)'));
    el.hidden = false;
  }

  // ---------------------------------------------------------------- réseau
  setRoom(index, room, meta = {}) {
    const floor = room.floor ?? 0;
    if (this.room && this.roomIndex === index && (this.floorIdx ?? 0) === floor) return; // déjà reçue (game:start puis game:room)
    this.roomIndex = index;
    this.floorIdx = floor;
    this.room = room;
    if (meta.path) this.path = meta.path;
    else if (!floor && room.rank && this.path.length <= index) this.path.push(room.rank);
    if (meta.total) this.total = meta.total;
    if (meta.tier) this.tier = meta.tier;
    this.snaps = [];
    this.trails.clear();
    this.vfx.decals = [];
    this.explored = new Uint8Array(room.width * room.height);
    this.cam = null;
    this.resize();
    this.prerender();
    const g = gateInfo(room.rank);
    const total = this.total;
    const biome = this.data.enemies.biomes?.[room.biome];
    const hud = $('#hud-room');
    hud.innerHTML = '';
    hud.append(h('span', { class: 'rank-badge', style: `--rc:${g.color}` }, g.rank), room.isBoss ? ` Salle du boss (${index + 1}/${total})` : ` Salle ${index + 1} / ${total}`,
      room.floors > 1 ? h('b', { class: 'floor-badge' }, ` · Étage ${floor + 1}/${room.floors}`) : '',
      h('small', {}, ` · Palier ${this.tier}${biome ? ` · ${biome.name}` : ''}`));
    const ev = room.event ? this.data.rules.mystery?.events?.[room.event] : null;
    this.renderPath();
    if (room.isBoss) {
      const b = this.data.enemies.bosses?.[room.boss];
      const br = this.data.enemies.bossRarities;
      const rare = ['mythique', 'legendaire'].includes(b?.rarity);
      this.banner(`[SYSTÈME] ${br?.names?.[b?.rarity] ?? 'Boss'} : ${b?.name ?? '?'}`, `${b?.title ?? ''} — Portail ${g.rank}${rare ? ' · probabilité d\'apparition infime' : ''}`, true, rare ? 4200 : 3000);
      if (rare) { this.vfx.shake = 900; document.body.classList.add('rare-boss'); setTimeout(() => document.body.classList.remove('rare-boss'), 3500); }
    } else if (ev) {
      this.banner(`[SYSTÈME] Donjon mystère : ${ev.name}`, ev.desc, true, 3600);
      this.vfx.shake = 300;
    } else if (floor > 0) {
      this.banner(`[SYSTÈME] Étage ${floor + 1} / ${room.floors}`, floor === room.floors - 1 ? 'Dernier étage : les portails vous attendent au fond' : 'Les profondeurs sont plus dangereuses… et plus riches', true, 2600);
      this.vfx.shake = 200;
    } else if (room.floors > 1) {
      this.banner(`[SYSTÈME] ${g.name} · salle à ${room.floors} étages`, 'Un escalier s\'ouvrira vers les profondeurs (meilleur butin)', true, 3000);
    } else if (index > 0) this.banner(`[SYSTÈME] ${g.name} · ${biome?.name ?? ''}`, 'Éliminez tous les ennemis · les coffres se ramassent en marchant dessus', true);
  }

  /** Chemin parcouru (rangs des portails) ; les salles à venir restent inconnues, la 5e est celle du boss. */
  renderPath() {
    const root = $('#hud-path');
    if (!root) return;
    root.innerHTML = '';
    const total = this.total;
    for (let i = 0; i < total; i++) {
      const r = this.path[i];
      const g = r ? gateInfo(r) : null;
      const cur = i === this.roomIndex;
      root.append(h('span', { class: `rank-badge ${cur ? 'cur' : ''} ${r ? '' : 'unknown'}`, style: `--rc:${g?.color ?? '#3a3460'}`, title: r ? `Salle ${i + 1} : portail ${r}` : (i === total - 1 ? 'Salle du boss' : 'Inconnue') }, r ?? (i === total - 1 ? '☠' : '?')));
    }
  }

  onState(s) {
    s.recv = performance.now();
    const prev = this.latest();
    this.snaps.push(s);
    if (this.snaps.length > 30) this.snaps.shift();
    // positions connues au moment de l'effet (pour lier l'effet à son auteur)
    const where = new Map();
    for (const p of s.players) where.set(p.id, p);
    for (const e of s.enemies) where.set(e.id, e);
    if (s.boss) where.set('boss', s.boss);
    for (const f of s.fx) {
      const px = { ...f, x: (f.x ?? 0) * TILE, y: (f.y ?? 0) * TILE, from: f.from ? [f.from[0] * TILE, f.from[1] * TILE] : undefined };
      if (f.pts) px.pts = f.pts.map(([x, y]) => [x * TILE, y * TILE]);
      const tdef = this.data.enemies.types?.[f.c] ?? this.data.enemies.types?.[f.type];
      if (FX_COLORS[f.c]) px.cols = FX_COLORS[f.c];
      else if (tdef?.palette) px.cols = [tdef.palette[2], tdef.palette[0], shade(tdef.palette[2], 0.5)];
      if (f.k === 'dmg') px.drift = Math.random() * 2 - 1;
      const src = f.id ? where.get(f.id) : null;
      if (f.x === undefined && src) { px.x = src.x * TILE; px.y = src.y * TILE; }
      if (f.id) {
        const an = this.animFor(f.id);
        if (f.k === 'dmg') an.hurt = performance.now();
        else if (ATTACK_FX.has(f.k) || (f.k === 'heal' && f.from)) an.atk = { t0: performance.now(), kind: f.k };
      }
      this.vfx.onFx(px, src ? { x: src.x * TILE, y: src.y * TILE } : null, TILE);
      if (f.k === 'lvl' && f.id === this.myId) {
        const me = s.players.find((p) => p.id === this.myId);
        this.banner(`[SYSTÈME] Niveau ${me?.lv ?? ''} !`, `+1 point de compétence · ${shortLabel(this.binds, 'levelUp')} + touche du sort, ou bouton +`, true);
      }
    }
    const me = s.players.find((p) => p.id === this.myId);
    const mePrev = prev?.players.find((p) => p.id === this.myId);
    if (me && mePrev && me.sp > mePrev.sp && me.lv === mePrev.lv) toast('Point de compétence disponible', 'ok');
    this.updateHud(s);
    if (!$('#game-score').hidden) this.renderScore(s);
  }

  onEvent(e) {
    const name = (pid) => this.info.players.find((p) => p.playerId === pid)?.pseudo ?? '?';
    const bossName = () => this.data.enemies.bosses?.[this.room?.boss]?.name ?? 'Le boss';
    if (e.type === 'loadout') {
      if (e.playerId !== this.myId) return;
      this.loadout = e;
      this.renderInventory();
    } else if (e.type === 'evolved') {
      const skills = e.skills.join(', ');
      if (e.playerId === this.myId) {
        this.banner(`[SYSTÈME] Changement de classe : ${e.title}`, `${TIER_NAME[e.tier]} — nouveaux sorts : ${skills}`, true);
        this.skillKey = null;
        if (e.choose !== null && e.choose !== undefined) setTimeout(() => this.openPathChoice(e.choose), 1800);
      } else toast(`${name(e.playerId)} devient ${e.title} !`, 'ok');
    } else if (e.type === 'pathChosen') {
      if (e.playerId === this.myId) this.banner(`[SYSTÈME] Voie choisie : ${e.name}`, 'Votre singularité s\'affirme', true);
      else toast(`${name(e.playerId)} suit la voie « ${e.name} »`, 'ok');
    } else if (e.type === 'chestOpened') {
      if (e.mimic) {
        this.banner('[SYSTÈME] Ce coffre était une MIMIQUE !', 'Abattez-la : elle garde un trésor', true);
        return;
      }
      const kind = this.data.rules.chests?.kinds?.[e.kind]?.name ?? 'Coffre';
      const mine = e.gains?.[this.myId];
      if (!mine) return;
      toast(`${kind}${e.by !== this.myId ? ` (ouvert par ${name(e.by)})` : ''} : +${mine.gold} or`, 'ok');
      for (const id of mine.loot ?? []) {
        toast(`Butin : ${item(id).name} (${this.data.items.rarities[item(id).rarity].name})`, 'ok');
        if (item(id).unique) { this.banner(`[SYSTÈME] OBJET UNIQUE : ${item(id).name}`, item(id).desc ?? '', true, 4200); this.vfx.shake = 500; }
      }
      if (mine.blessing) {
        const b = this.data.rules.blessings?.find((x) => x.id === mine.blessing);
        this.banner(`[SYSTÈME] Bénédiction : ${b?.name ?? ''}`, `${modsList(b?.mods).join(' · ')} jusqu'à la fin du donjon`, true);
      }
    } else if (e.type === 'gateChosen') {
      const g = gateInfo(e.rank);
      toast(e.mystery ? 'Portail mystère franchi…' : `Portail ${g.rank} franchi${e.boss ? ' — un boss vous attend' : ''}`, 'ok');
    } else if (e.type === 'mystery') {
      const ev = this.data.rules.mystery?.events?.[e.event];
      if (e.state === 'wave') this.banner(`[SYSTÈME] Vague ${e.wave} / ${e.waves}`, 'De nouveaux ennemis surgissent !', true, 1800);
      else if (e.state === 'escaped') this.banner('Le gobelin s\'est enfui…', 'Son trésor disparaît avec lui', false, 2600);
      else if (e.state === 'won') this.banner(`[SYSTÈME] ${ev?.name ?? 'Événement'} : réussite !`, 'Un coffre mystère est apparu (chance d\'objet unique)', true, 3000);
    } else if (e.type === 'packFull') {
      const it = item(e.itemId);
      toast(`Sac de donjon plein : ${it?.name ?? 'objet'} laissé sur place (abandonnez un objet ou agrandissez le sac)`, 'err');
    } else if (e.type === 'lootDropped') {
      toast(`${item(e.itemId)?.name ?? 'Objet'} abandonné`);
    } else if (e.type === 'roomCleared') {
      const mine = e.rewards[this.myId];
      const nDoors = this.room?.doors?.length ?? 1;
      if (e.bonus) toast('Mimique vaincue !', 'ok');
      else if (e.stairs) this.banner('[SYSTÈME] Étage terminé', `L'escalier s'ouvre : restez dessus pour descendre (étage ${(e.floor ?? 0) + 2} / ${e.floors})${mine ? ` · +${mine.xp} XP · +${mine.gold} or` : ''}`, true);
      else if (!e.isBoss) this.banner('[SYSTÈME] Salle terminée', `${nDoors} portails ouverts : restez 1 s devant celui de votre choix (vote du groupe)${mine ? ` · +${mine.xp} XP · +${mine.gold} or` : ''}`, true);
      if (mine) {
        for (const id of mine.loot) {
          toast(`Butin : ${item(id).name} (${this.data.items.rarities[item(id).rarity].name})`, 'ok');
          if (item(id).unique) this.banner(`[SYSTÈME] OBJET UNIQUE : ${item(id).name}`, item(id).desc ?? '', true, 4200);
        }
        const mats = {};
        for (const id of mine.materials ?? []) mats[id] = (mats[id] ?? 0) + 1;
        for (const [id, q] of Object.entries(mats)) toast(`Matériau : ${item(id).name} × ${q}`, 'ok');
        const cls = this.info.players.find((p) => p.playerId === this.myId)?.cls;
        if (!e.isBoss && mine.loot.some((id) => ['weapon', 'offhand', 'helmet', 'armor', 'legs', 'relic'].includes(item(id).type))) toast(`Nouvel équipement : ${shortLabel(this.binds, 'inventory')} pour l'équiper dès la salle suivante`);
      }
    } else if (e.type === 'bossPhase2') {
      this.banner(`${bossName()} entre en rage !`, 'Phase 2 : nouvelles attaques', false);
    } else if (e.type === 'playerDown') {
      toast(`${name(e.playerId)} est hors combat jusqu'à la fin de la salle`, 'err');
    } else if (e.type === 'playerDisconnected') {
      toast(`${name(e.playerId)} s'est déconnecté (60 s pour revenir)`);
    } else if (e.type === 'playerReconnected') {
      toast(`${name(e.playerId)} est de retour`, 'ok');
    } else if (e.type === 'playerRemoved') {
      toast(`${name(e.playerId)} a quitté la partie`);
    }
  }

  finish(r) {
    this.ended = true;
    const b = r.boss ? this.data.enemies.bosses?.[r.boss] : null;
    this.banner(r.success ? 'Victoire !' : 'Défaite…', r.success ? `${b?.name ?? 'Le boss'} est vaincu` : 'Les gains des salles terminées sont conservés');
  }

  banner(title, sub = '', system = false, ms = 2600) {
    const el = $('#game-banner');
    el.innerHTML = '';
    el.append(title, h('small', {}, sub));
    el.classList.toggle('system', system);
    el.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  latest() {
    return this.snaps[this.snaps.length - 1];
  }

  // ---------------------------------------------------------------- tableau des scores (Tab)
  showScore(on) {
    const el = $('#game-score');
    el.hidden = !on;
    if (on) this.renderScore(this.latest());
  }

  renderScore(s) {
    if (!s) return;
    const el = $('#game-score');
    const diff = this.data.rules.gates?.difficulties?.[this.difficulty];
    const rows = [...s.players].sort((a, b) => b.k - a.k);
    el.innerHTML = '';
    el.append(
      h('div', { class: 'score-head' },
        h('b', {}, 'Tableau des chasseurs'),
        h('span', {}, `Difficulté : ${diff?.name ?? this.difficulty}`),
        h('span', { class: 'path' }, 'Chemin : ', this.path.map((r, i) => {
          const g = gateInfo(r);
          return h('span', { class: `rank-badge ${i === this.path.length - 1 ? 'cur' : ''}`, style: `--rc:${g.color}` }, r);
        }))),
      h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Chasseur', 'Classe', 'Niv.', 'Éliminations', 'PV', 'Statut'].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((p) => h('tr', { class: p.id === this.myId ? 'me' : '' },
          h('td', {}, p.n),
          h('td', { style: `color:${CLASS_COLOR[p.c]}` }, p.ti ?? this.data.classes[p.c].name),
          h('td', {}, p.lv),
          h('td', {}, p.k),
          h('td', {}, h('div', { class: 'bar small' }, h('div', { style: `width:${(p.hp / p.mhp) * 100}%` })), ` ${p.hp}/${p.mhp}`),
          h('td', {}, !p.on ? 'Déconnecté' : !p.a ? 'Hors combat' : p.st ? 'Furtif' : 'En vie'))))),
      h('p', { class: 'hint' }, `Relâchez ${shortLabel(this.binds, 'scoreboard')} pour fermer`));
  }

  // ---------------------------------------------------------------- HUD
  updateHud(s) {
    const me = s.players.find((p) => p.id === this.myId);
    if (me) {
      $('#hud-hp').style.width = `${(me.hp / me.mhp) * 100}%`;
      $('#hud-shield').style.width = `${Math.min(100, (me.sh / me.mhp) * 100)}%`;
      $('#hud-hp-text').textContent = `${me.a ? '' : 'HORS COMBAT — '}${me.hp} / ${me.mhp} PV · niv. ${me.lv} · ${me.ti ?? ''}`;
      const buffs = [me.el && 'Élixir', me.wc && 'Cri de guerre', me.hs && 'Hâte', me.st && 'Furtif', me.sl && 'Ralenti', me.bl && `✚ ${me.bl} bénédiction${me.bl > 1 ? 's' : ''}`].filter(Boolean);
      $('#hud-buffs').textContent = buffs.join(' · ');
      $('#btn-path').hidden = !(me.pc > 0);
      this.renderSkills(me);
      this.lowHp = me.a && me.hp / me.mhp < 0.3;
    }
    const evEl = $('#hud-event');
    if (evEl) {
      const ev = s.ev ? this.data.rules.mystery?.events?.[s.ev.id] : null;
      evEl.hidden = !ev;
      if (ev) {
        const extra = s.ev.id === 'tresor' ? (s.ev.esc ? `fuite dans ${s.ev.esc} s !` : '') : s.ev.id === 'arene' ? `vague ${s.ev.w} / ${s.ev.n}` : (s.phase === 'fight' ? 'coffre scellé' : 'coffre ouvert !');
        evEl.textContent = `? ${ev.name}${extra ? ` — ${extra}` : ''}`;
        evEl.classList.toggle('urgent', s.ev.id === 'tresor' && s.ev.esc > 0 && s.ev.esc <= 8);
      }
    }
    const party = $('#hud-party');
    party.innerHTML = '';
    for (const p of s.players) {
      if (p.id === this.myId) continue;
      party.append(h('div', { class: `pm ${p.on ? '' : 'off'}` },
        h('span', { style: `color:${CLASS_COLOR[p.c]}` }, `${p.n} (niv. ${p.lv})`), p.on ? '' : ' — déconnecté', p.a ? '' : ' — hors combat',
        h('div', { class: 'bar' }, h('div', { style: `width:${(p.hp / p.mhp) * 100}%` }))));
    }
    const bossEl = $('#hud-boss');
    bossEl.hidden = !s.boss;
    if (s.boss) {
      const def = this.data.enemies.bosses?.[s.boss.bid];
      const br = this.data.enemies.bossRarities;
      const col = br?.colors?.[def?.rarity] ?? '#ff2e63';
      bossEl.style.setProperty('--bc', col);
      bossEl.querySelector('.bar div').style.width = `${(s.boss.hp / s.boss.mhp) * 100}%`;
      bossEl.querySelector('.bname').textContent = `[${s.rank ?? '?'}] ${def?.name ?? 'Boss'}${s.boss.ph === 2 ? ' — phase 2' : ''}`;
      bossEl.querySelector('.btitle').textContent = `${br?.names?.[def?.rarity] ?? ''} · ${def?.title ?? ''}`;
    }
  }

  renderSkills(me) {
    const cls = this.data.classes[me.c];
    const skills = cls.skills.map((sk) => resolveSkill(sk, me.lv));
    const root = $('#hud-skills');
    const ws = this.loadout?.wskill ?? null;
    const key = `${me.c}:${me.ev ?? 0}:${ws?.id ?? '-'}:${ws?.rank ?? 0}`;
    if (this.skillKey !== key) {
      this.skillKey = key;
      root.innerHTML = '';
      skills.forEach((sk, i) => {
        const up = h('button', { class: 'up', title: `Améliorer (${shortLabel(this.binds, 'levelUp')} + ${shortLabel(this.binds, `spell${i + 1}`)})`, onclick: (e) => { e.stopPropagation(); this.pending.upgrade = sk.slot; } }, '+');
        root.append(h('div', { class: `skill ${sk.slot === 'r' ? 'ult' : ''} tier${sk.tier}`, 'data-slot': sk.slot },
          h('span', { class: 'key' }, shortLabel(this.binds, `spell${i + 1}`)),
          h('span', { class: 'icon' }, sk.icon ?? '✦'),
          h('span', { class: 'sname' }, sk.name),
          h('div', { class: 'pips' }, Array.from({ length: sk.maxRank }, () => h('i'))),
          h('div', { class: 'cd', hidden: true }),
          up));
      });
      // compétence d'arme : arme d'une autre classe portée (domaine emprunté)
      const wsDef = ws ? this.data.rules.affinity?.weaponSkills?.[ws.domain] : null;
      this.wsEl = ws ? h('div', { class: 'skill weapon', title: `${ws.name} — compétence d'arme (${this.data.classes[ws.domain]?.name ?? ws.domain}), rang ${ws.rank}/5\n${wsDef?.desc ?? ''}` },
        h('span', { class: 'key' }, shortLabel(this.binds, 'weaponSkill')),
        h('span', { class: 'icon' }, ws.icon ?? '✦'),
        h('span', { class: 'sname' }, ws.name),
        h('div', { class: 'pips' }, Array.from({ length: 5 }, (_, j) => h('i', { class: j < ws.rank ? 'on' : '' }))),
        h('div', { class: 'cd', hidden: true })) : null;
      if (this.wsEl) root.append(this.wsEl);
      root.append(h('div', { class: 'skill item', title: 'Potion de soin' }, h('span', { class: 'key' }, shortLabel(this.binds, 'potion')), h('span', { class: 'icon' }, '🧪'), h('span', { class: 'n' }), h('div', { class: 'cd', hidden: true })));
      root.append(h('div', { class: 'skill item', title: 'Élixir de force' }, h('span', { class: 'key' }, shortLabel(this.binds, 'elixir')), h('span', { class: 'icon' }, '⚗️'), h('span', { class: 'n' })));
      root.append(h('div', { class: 'points', hidden: true }));
    }
    const els = [...root.children].filter((x) => x !== this.wsEl);
    const ranks = Object.fromEntries(SLOTS.map((s, i) => [s, me.rk?.[i] ?? 0]));
    if (this.wsEl && ws) {
      const c = me.cd[5] ?? 0;
      const cdEl = this.wsEl.querySelector('.cd');
      cdEl.hidden = !(c > 0);
      if (c > 0) {
        const wsDef = this.data.rules.affinity?.weaponSkills?.[ws.domain];
        const total = wsDef?.cooldown?.[ws.rank - 1] ?? 8;
        cdEl.textContent = c >= 1 ? Math.ceil(c) : c.toFixed(1);
        cdEl.style.setProperty('--p', `${Math.min(100, (c / total) * 100)}%`);
      }
    }
    skills.forEach((sk, i) => {
      const el = els[i];
      const rank = ranks[sk.slot];
      el.classList.toggle('locked', rank < 1);
      el.querySelectorAll('.pips i').forEach((pip, j) => pip.classList.toggle('on', j < rank));
      const total = rank > 0 ? skillValue(sk, 'cooldown', rank) : 1;
      const cd = el.querySelector('.cd');
      cd.hidden = !(me.cd[i] > 0);
      if (me.cd[i] > 0) {
        cd.textContent = me.cd[i] >= 1 ? Math.ceil(me.cd[i]) : me.cd[i].toFixed(1);
        cd.style.setProperty('--p', `${Math.min(100, (me.cd[i] / total) * 100)}%`);
      }
      const can = canUpgrade(ranks, sk, me.lv);
      el.classList.toggle('can-up', can);
      el.title = `${sk.name}${sk.tier ? ` (${TIER_NAME[sk.tier]})` : ''} — rang ${rank}/${sk.maxRank}\n${sk.desc}\n${rank > 0 ? skillDetails(sk, rank) : 'Non appris'}`;
    });
    const pot = els[4].querySelector('.cd');
    pot.hidden = !(me.cd[4] > 0);
    pot.textContent = me.cd[4] > 0 ? Math.ceil(me.cd[4]) : '';
    pot.style.setProperty('--p', `${Math.min(100, (me.cd[4] / 10) * 100)}%`);
    els[4].querySelector('.n').textContent = me.it[0];
    els[5].querySelector('.n').textContent = me.it[1];
    const pts = pointsAvailable(ranks, me.lv);
    const ptsEl = els[6];
    ptsEl.hidden = pts === 0 || !skills.some((sk) => canUpgrade(ranks, sk, me.lv));
    ptsEl.textContent = `${pts} point${pts > 1 ? 's' : ''} de compétence`;
  }

  // ---------------------------------------------------------------- rendu
  /** Le canevas occupe toute la zone de jeu ; la caméra suit le joueur dans les grandes salles. */
  resize() {
    const wrap = $('#game-wrap');
    const W = wrap?.clientWidth ?? 0;
    const H = wrap?.clientHeight ?? 0;
    if (!W || !H) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    this.canvas.style.width = `${W}px`;
    this.canvas.style.height = `${H}px`;
    const tilePx = Math.max(30, Math.min(60, Math.min(W / 22, H / 13.5)));
    Object.assign(this.view, { dpr, w: W, h: H, scale: tilePx / TILE });
    this.cam = null;
  }

  updateMouseWorld() {
    const v = this.view;
    if (!v.scale) return;
    this.mouse.x = (this.mouseCss.x - v.ox) / v.scale / TILE;
    this.mouse.y = (this.mouseCss.y - v.oy) / v.scale / TILE;
  }

  /** Caméra centrée sur le joueur, bornée aux murs (salle plus petite que l'écran : centrée). */
  updateCamera(s, dt) {
    const v = this.view;
    const me = s?.players.find((p) => p.id === this.myId) ?? s?.players[0];
    const RW = this.room.width * TILE * v.scale;
    const RH = this.room.height * TILE * v.scale;
    // la caméra regarde un peu vers la visée (souris ou stick) : on voit venir les ennemis
    const aim = this.pad.active ? this.padAim() : this.mouse;
    let lx = 0;
    let ly = 0;
    if (me && aim) {
      const dx = aim.x - me.x;
      const dy = aim.y - me.y;
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(2.5, d * 0.3);
      lx = (dx / d) * k;
      ly = (dy / d) * k;
    }
    const fx = (me ? me.x + lx : this.room.width / 2) * TILE;
    const fy = (me ? me.y + ly : this.room.height / 2) * TILE;
    // marges : le bandeau du haut et la minimap ne cachent jamais durablement un bord de la salle
    const padT = 58;
    const padR = this.minimapOn ? 40 : 8;
    const tx = RW + 16 <= v.w ? (v.w - RW) / 2 : Math.min(8, Math.max(v.w - RW - padR, v.w / 2 - fx * v.scale));
    const ty = RH + padT + 8 <= v.h ? Math.max(padT, (v.h - RH) / 2) : Math.min(padT, Math.max(v.h - RH - 8, v.h / 2 - fy * v.scale));
    if (!this.cam) this.cam = { x: tx, y: ty };
    const k = Math.min(1, dt * 9);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
    v.ox = this.cam.x;
    v.oy = this.cam.y;
  }

  prerender() {
    const c = document.createElement('canvas');
    const W = this.room.width * TILE;
    const H = this.room.height * TILE;
    c.width = W * RES;
    c.height = H * RES;
    const g = c.getContext('2d');
    g.scale(RES, RES);
    const bio = this.data.enemies.biomes?.[this.room.biome] ?? { floor: ['#16162e', '#202046'], wall: '#6f4fd8', block: ['#4b3a86', '#2a1f52'], spark: '#3ea6ff' };
    this.biome = bio;
    let seed = (this.roomIndex + 1) * 9301 + this.room.width * 31;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // dalles de pierre aux couleurs du biome
    for (let y = 0; y < this.room.height; y++) {
      for (let x = 0; x < this.room.width; x++) {
        const n = rnd();
        g.fillStyle = this.room.isBoss ? lerpHex(shade(bio.floor[0], 0.05), '#3a1030', n * 0.6) : lerpHex(bio.floor[0], bio.floor[1], n);
        g.fillRect(x * TILE, y * TILE, TILE, TILE);
        g.fillStyle = '#ffffff08';
        g.fillRect(x * TILE + 1, y * TILE + 1, TILE - 2, 2);
        g.strokeStyle = '#00000040';
        g.strokeRect(x * TILE + 0.5, y * TILE + 0.5, TILE - 1, TILE - 1);
        if (rnd() < 0.12) { // fissure
          g.strokeStyle = '#0000004d';
          g.beginPath();
          const sx = x * TILE + rnd() * TILE;
          const sy = y * TILE + rnd() * TILE;
          g.moveTo(sx, sy);
          g.lineTo(sx + (rnd() - 0.5) * 16, sy + (rnd() - 0.5) * 16);
          g.lineTo(sx + (rnd() - 0.5) * 22, sy + (rnd() - 0.5) * 22);
          g.stroke();
        }
        if (rnd() < 0.05) { // braise / spore / éclat au sol
          g.fillStyle = `${bio.spark}55`;
          g.beginPath(); g.arc(x * TILE + rnd() * TILE, y * TILE + rnd() * TILE, 1.5, 0, Math.PI * 2); g.fill();
        }
      }
    }
    // vides : la forme de la salle (gouffre sombre, bord éclairé)
    for (const o of this.room.obstacles) {
      if (!o.v) continue;
      const px = o.x * TILE;
      const py = o.y * TILE;
      g.fillStyle = '#04020a';
      g.fillRect(px, py, o.w * TILE, o.h * TILE);
      g.fillStyle = `${bio.spark}10`;
      for (let i = 0; i < o.w * o.h; i++) if (rnd() < 0.08) g.fillRect(px + rnd() * o.w * TILE, py + rnd() * o.h * TILE, 1, 1);
    }
    const isVoid = (x, y) => this.room.obstacles.some((o) => o.v && x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h);
    // bord du gouffre : une lèvre de pierre côté sol
    g.fillStyle = shade(bio.floor[0], -0.45);
    for (let y = 0; y < this.room.height; y++) for (let x = 0; x < this.room.width; x++) {
      if (isVoid(x, y)) continue;
      if (isVoid(x, y + 1)) g.fillRect(x * TILE, (y + 1) * TILE - 3, TILE, 6);
      if (isVoid(x - 1, y)) g.fillRect(x * TILE - 2, y * TILE, 3, TILE);
      if (isVoid(x + 1, y)) g.fillRect((x + 1) * TILE - 1, y * TILE, 3, TILE);
    }
    // décor posé au sol (sans collision)
    this.liveDecor = [];
    for (const d of this.room.decor ?? []) this.drawDecor(g, d, bio);
    // escalier vers l'étage inférieur
    if (this.room.stairs) this.drawStairs(g, this.room.stairs, bio);
    // blocs avec face supérieure et ombre
    for (const o of this.room.obstacles) {
      if (o.v) continue;
      const px = o.x * TILE;
      const py = o.y * TILE;
      const w = o.w * TILE;
      const hh = o.h * TILE;
      g.fillStyle = '#05030caa';
      g.fillRect(px + 4, py + 8, w, hh);
      g.fillStyle = shade(bio.block[1], -0.4);
      g.fillRect(px, py + hh - 8, w, 8);
      const grd = g.createLinearGradient(px, py, px, py + hh);
      grd.addColorStop(0, bio.block[0]);
      grd.addColorStop(1, bio.block[1]);
      g.fillStyle = grd;
      g.fillRect(px, py, w, hh - 8);
      g.strokeStyle = '#00000055';
      for (let yy = py + 10; yy < py + hh - 8; yy += 10) {
        g.beginPath(); g.moveTo(px, yy); g.lineTo(px + w, yy); g.stroke();
        for (let xx = px + ((yy / 10) % 2 ? 8 : 16); xx < px + w; xx += 16) { g.beginPath(); g.moveTo(xx, yy - 10); g.lineTo(xx, yy); g.stroke(); }
      }
      g.strokeStyle = shade(bio.block[0], 0.35);
      g.strokeRect(px + 0.5, py + 0.5, w - 1, hh - 9);
    }
    // murs
    g.strokeStyle = this.room.isBoss ? '#ff2e63' : bio.wall;
    g.lineWidth = 4;
    g.strokeRect(2, 2, W - 4, H - 4);
    this.floor = c;
    // couleurs de la minimap
    this.mmColors = { floor: shade(bio.floor[1], 0.15), block: shade(bio.block[0], 0.1), wall: this.room.isBoss ? '#ff2e63' : bio.wall };
  }

  /** Flammes des torches et braseros, lueur des runes et cristaux (animées). */
  drawLiveDecor(ctx, now) {
    if (!this.liveDecor?.length) return;
    const t = now / 1000;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const d of this.liveDecor) {
      const fl = 0.75 + 0.25 * Math.sin(t * 9 + d.x * 0.13) * Math.sin(t * 5.3 + d.y * 0.07);
      const gr = ctx.createRadialGradient(d.x, d.y, 1, d.x, d.y, d.r * fl);
      gr.addColorStop(0, `${d.c}${d.k === 'flame' ? '55' : '33'}`);
      gr.addColorStop(1, `${d.c}00`);
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r * fl, 0, Math.PI * 2); ctx.fill();
      if (d.k === 'flame') {
        const h = (d.big ? 9 : 6) * fl;
        ctx.fillStyle = '#ffd27a';
        ctx.beginPath(); ctx.moveTo(d.x - 2.5, d.y + 2); ctx.quadraticCurveTo(d.x + Math.sin(t * 12 + d.x) * 2, d.y - h, d.x, d.y - h - 2); ctx.quadraticCurveTo(d.x + 3, d.y - h * 0.4, d.x + 2.5, d.y + 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Escalier ouvert (étage terminé) : halo qui pulse et compte à rebours de la descente. */
  drawStairsGlow(ctx, s, now) {
    const st = this.room.stairs;
    if (!st) return;
    const open = s.phase === 'stairs';
    const x = st.x * TILE;
    const y = st.y * TILE;
    const pulse = 0.5 + 0.5 * Math.sin(now / 220);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const col = open ? '#3ea6ff' : '#6f4fd8';
    const R = TILE * (open ? 1.8 + pulse * 0.3 : 1.2);
    const gr = ctx.createRadialGradient(x, y, 2, x, y, R);
    gr.addColorStop(0, `${col}${open ? '88' : '22'}`);
    gr.addColorStop(1, `${col}00`);
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (open) {
      ctx.font = '10px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e6f2ff';
      ctx.fillText(`▼ ÉTAGE ${(this.floorIdx ?? 0) + 2}`, x, y - TILE * 1.3 - pulse * 3);
      if (s.sl > 0) { ctx.fillStyle = '#9fd0ff'; ctx.fillText(`${Math.ceil(s.sl)} s`, x, y + TILE * 1.6); }
    }
  }

  /** Décor statique d'une case : tapis, ossements, éboulis, flaques, mousse, runes, fissures, torches, braseros… */
  drawDecor(g, d, bio) {
    const x = d.x * TILE;
    const y = d.y * TILE;
    const cx = x + TILE / 2;
    const cy = y + TILE / 2;
    const r = (n) => ((d.s * 37 + n * 101) % 97) / 97; // pseudo-aléatoire stable par case
    switch (d.k) {
      case 'bones':
        g.fillStyle = '#d8d0bf';
        g.fillRect(cx - 7, cy + 2, 12, 2); g.fillRect(cx - 8, cy + 1, 2, 4); g.fillRect(cx + 4, cy + 1, 2, 4);
        g.beginPath(); g.arc(cx + 4 * r(1), cy - 4, 3.2, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#1a1a1a'; g.fillRect(cx + 4 * r(1) - 2, cy - 5, 1.5, 1.5); g.fillRect(cx + 4 * r(1) + 0.5, cy - 5, 1.5, 1.5);
        break;
      case 'rubble':
        for (let i = 0; i < 5; i++) { g.fillStyle = shade(bio.block[0], -0.1 - r(i) * 0.3); g.fillRect(x + 4 + r(i) * 22, y + 6 + r(i + 5) * 20, 3 + r(i + 2) * 5, 3 + r(i + 3) * 4); }
        break;
      case 'puddle': {
        const gr = g.createRadialGradient(cx, cy, 1, cx, cy, 13);
        gr.addColorStop(0, `${bio.spark}66`); gr.addColorStop(1, `${bio.spark}00`);
        g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, 13, 7, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffffff22'; g.fillRect(cx - 4, cy - 2, 5, 1);
        break;
      }
      case 'moss':
        g.fillStyle = '#3f7a3a88';
        for (let i = 0; i < 7; i++) { g.beginPath(); g.arc(x + r(i) * TILE, y + r(i + 9) * TILE, 2 + r(i + 4) * 3, 0, Math.PI * 2); g.fill(); }
        break;
      case 'runes':
        g.strokeStyle = `${bio.spark}aa`; g.lineWidth = 1.5;
        g.beginPath(); g.arc(cx, cy, 12, 0, Math.PI * 2); g.stroke();
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.fillStyle = `${bio.spark}cc`; g.fillRect(cx + Math.cos(a) * 9 - 1, cy + Math.sin(a) * 9 - 1, 2, 2); }
        this.liveDecor.push({ k: 'glow', x: cx, y: cy, c: bio.spark, r: 14 });
        break;
      case 'cracks':
        g.strokeStyle = '#00000088'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(x + 3, y + 5 + r(1) * 20); g.lineTo(cx, cy); g.lineTo(x + TILE - 3, y + 4 + r(2) * 22); g.moveTo(cx, cy); g.lineTo(cx + (r(3) - 0.5) * 10, y + TILE - 2); g.stroke();
        break;
      case 'torch':
      case 'banner': {
        const [dx, dy] = d.d ?? [0, -1];
        const wx = cx + dx * TILE * 0.42;
        const wy = cy + dy * TILE * 0.42;
        if (d.k === 'torch') {
          g.fillStyle = '#5a3a22'; g.fillRect(wx - 1.5, wy - 2, 3, 8);
          this.liveDecor.push({ k: 'flame', x: wx, y: wy - 4, c: '#ffb02e', r: 34 });
        } else {
          const col = this.room.isBoss ? '#ff2e63' : bio.wall;
          g.fillStyle = '#2a1f3a'; g.fillRect(wx - 6, wy - 9, 12, 2);
          g.fillStyle = col; g.fillRect(wx - 5, wy - 7, 10, 14);
          g.beginPath(); g.moveTo(wx - 5, wy + 7); g.lineTo(wx, wy + 11); g.lineTo(wx + 5, wy + 7); g.fill();
          g.fillStyle = '#ffffffaa'; g.fillRect(wx - 1, wy - 3, 2, 6);
        }
        break;
      }
      case 'brazier':
        g.fillStyle = '#2a2230'; g.fillRect(cx - 7, cy - 1, 14, 6); g.fillRect(cx - 5, cy + 5, 2, 5); g.fillRect(cx + 3, cy + 5, 2, 5);
        g.fillStyle = '#8a5a2b'; g.fillRect(cx - 8, cy - 3, 16, 3);
        this.liveDecor.push({ k: 'flame', x: cx, y: cy - 5, c: '#ff8a3d', r: 46, big: 1 });
        break;
      case 'rug':
        g.fillStyle = '#5a1a2a'; g.fillRect(x + 3, y + 5, TILE * 3 - 6, TILE * 2 - 10);
        g.strokeStyle = '#ffb02e'; g.lineWidth = 2; g.strokeRect(x + 6, y + 8, TILE * 3 - 12, TILE * 2 - 16);
        g.fillStyle = '#ffb02e66'; g.fillRect(x + TILE * 1.5 - 4, y + TILE - 4, 8, 8);
        break;
      case 'dais':
        g.fillStyle = shade(bio.block[0], 0.1); g.fillRect(x + 2, y + 4, TILE * 3 - 4, TILE * 2 - 6);
        g.fillStyle = shade(bio.block[1], -0.2); g.fillRect(x + 2, y + TILE * 2 - 6, TILE * 3 - 4, 4);
        g.strokeStyle = `${bio.spark}88`; g.strokeRect(x + 8, y + 9, TILE * 3 - 16, TILE * 2 - 18);
        break;
      case 'steps': {
        // marches taillées dans la paroi (décor : changement de niveau du sol)
        const [dx, dy] = d.d ?? [0, -1];
        for (let i = 0; i < 4; i++) {
          g.fillStyle = shade(bio.block[0], -0.05 - i * 0.12);
          if (dy) g.fillRect(x + 3, cy + dy * (TILE * 0.5 - 3 - i * 6) - 3, TILE - 6, 5);
          else g.fillRect(cx + dx * (TILE * 0.5 - 3 - i * 6) - 3, y + 3, 5, TILE - 6);
        }
        break;
      }
      case 'crystal': {
        const col = bio.spark;
        for (const [ox, h] of [[-5, 14], [0, 20], [5, 11]]) {
          g.fillStyle = col; g.beginPath(); g.moveTo(cx + ox - 3, cy + 8); g.lineTo(cx + ox, cy + 8 - h); g.lineTo(cx + ox + 3, cy + 8); g.fill();
          g.fillStyle = '#ffffff66'; g.fillRect(cx + ox - 1, cy + 6 - h * 0.6, 1, h * 0.4);
        }
        this.liveDecor.push({ k: 'glow', x: cx, y: cy, c: col, r: 22 });
        break;
      }
      default:
    }
  }

  /** Escalier vers l'étage inférieur : marches qui s'enfoncent dans l'ombre (2 × 2 cases). */
  drawStairs(g, st, bio) {
    const x = (st.x - 1) * TILE;
    const y = (st.y - 1) * TILE;
    const S = TILE * 2;
    g.fillStyle = '#05030c';
    g.fillRect(x, y, S, S);
    for (let i = 0; i < 6; i++) {
      g.fillStyle = shade(bio.block[0], 0.2 - i * 0.14);
      g.fillRect(x + 3 + i * 2, y + 4 + i * 9, S - 6 - i * 4, 7);
      g.fillStyle = '#00000066';
      g.fillRect(x + 3 + i * 2, y + 10 + i * 9, S - 6 - i * 4, 1);
    }
    g.strokeStyle = shade(bio.block[0], 0.4);
    g.lineWidth = 2;
    g.strokeRect(x + 1, y + 1, S - 2, S - 2);
  }

  /** Positions interpolées entre les deux états qui encadrent (maintenant − 100 ms). */
  interpolated() {
    const n = this.snaps.length;
    if (n === 0) return null;
    const t = performance.now() - INTERP_DELAY;
    let a = this.snaps[0];
    let b = this.snaps[0];
    for (let i = n - 1; i >= 0; i--) {
      if (this.snaps[i].recv <= t) { a = this.snaps[i]; b = this.snaps[Math.min(i + 1, n - 1)]; break; }
    }
    if (a.room !== b.room) b = a;
    const span = b.recv - a.recv;
    const k = span > 0 ? Math.min(1, Math.max(0, (t - a.recv) / span)) : 1;
    const lerpList = (la, lb) => {
      const map = new Map(la.map((e) => [e.id, e]));
      return lb.map((e) => {
        const p = map.get(e.id);
        return p ? { ...e, x: p.x + (e.x - p.x) * k, y: p.y + (e.y - p.y) * k } : e;
      });
    };
    return {
      ...b,
      players: lerpList(a.players, b.players),
      enemies: lerpList(a.enemies, b.enemies),
      proj: lerpList(a.proj, b.proj),
      allies: lerpList(a.allies ?? [], b.allies ?? []),
      boss: b.boss && a.boss ? { ...b.boss, x: a.boss.x + (b.boss.x - a.boss.x) * k, y: a.boss.y + (b.boss.y - a.boss.y) * k } : b.boss,
    };
  }

  animFor(id) {
    let a = this.anim.get(id);
    if (!a) { a = { px: null, py: null, walk: 0, moving: false, face: 0, atk: null, hurt: 0, seed: Math.random() * 10, ghosts: [] }; this.anim.set(id, a); }
    return a;
  }

  /** Met à jour l'état d'animation d'une entité à partir de sa position affichée. */
  stepAnim(id, x, y, dt, face) {
    const a = this.animFor(id);
    a.seen = performance.now();
    if (a.px !== null) {
      const d = Math.hypot(x - a.px, y - a.py);
      const v = d / Math.max(dt, 0.001);
      a.moving = v > 12;
      a.walk += d * 0.35;
      if (face === undefined && d > 0.3) a.face = Math.atan2(y - a.py, x - a.px);
    }
    if (face !== undefined) a.face = face;
    a.px = x;
    a.py = y;
    return a;
  }

  animArgs(a, now) {
    return {
      t: now / 1000,
      face: a.face,
      walk: a.walk,
      moving: a.moving,
      atk: a.atk ? { age: (now - a.atk.t0) / 1000, kind: a.atk.kind } : null,
      hurt: now - a.hurt < 110 ? 1 : 0,
      seed: a.seed,
    };
  }

  frame(now) {
    this.raf = requestAnimationFrame((t) => this.frame(t));
    this.pollGamepad();
    if (!this.room) return;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const ctx = this.ctx;
    const s = this.interpolated();
    const v = this.view;
    if (!v.w) this.resize();
    this.vfx.update(dt);
    this.updateCamera(s, dt);
    this.updateMouseWorld();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05030f';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    let sx = 0;
    let sy = 0;
    if (this.vfx.shake > 0) {
      const m = Math.min(6, this.vfx.shake / 60);
      sx = (Math.random() - 0.5) * m;
      sy = (Math.random() - 0.5) * m;
    }
    const k = v.dpr * v.scale;
    ctx.setTransform(k, 0, 0, k, v.dpr * (v.ox + sx * v.scale), v.dpr * (v.oy + sy * v.scale));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.floor, 0, 0, this.room.width * TILE, this.room.height * TILE);
    ctx.imageSmoothingEnabled = true;
    this.drawLiveDecor(ctx, now);
    if (!s) return;
    this.vfx.drawDecals(ctx);
    this.drawStairsGlow(ctx, s, now);
    this.drawDoors(ctx, s, now);
    this.drawChests(ctx, s, now);
    for (const t of s.tele) this.drawTelegraph(ctx, t, now);

    // entités triées par profondeur (y)
    const ents = [];
    for (const e of s.enemies) ents.push({ y: e.y, draw: () => this.drawEnemyEnt(ctx, e, dt, now) });
    if (s.boss) ents.push({ y: s.boss.y, draw: () => this.drawBossEnt(ctx, s.boss, dt, now) });
    for (const p of s.players) ents.push({ y: p.y, draw: () => this.drawPlayer(ctx, p, dt, now) });
    for (const al of s.allies ?? []) ents.push({ y: al.y, draw: () => this.drawAlly(ctx, al, dt, now) });
    ents.sort((a, b) => a.y - b.y);
    for (const e of ents) e.draw();

    for (const p of s.proj) this.drawProjectile(ctx, p, now);
    this.vfx.drawParticles(ctx);
    this.vfx.drawTimed(ctx, TILE);
    // barres de vie et noms par-dessus tout
    for (const e of s.enemies) this.drawEnemyBar(ctx, e);
    for (const p of s.players) this.drawNameplate(ctx, p);
    this.drawCursor(ctx, now);

    // ---- couche écran : vignette, compte à rebours des portails, minimap
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    if (!this.vignette || this.vignetteFor !== `${v.w}x${v.h}`) {
      const vg = ctx.createRadialGradient(v.w / 2, v.h / 2, Math.min(v.w, v.h) * 0.35, v.w / 2, v.h / 2, Math.max(v.w, v.h) * 0.72);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.5)');
      this.vignette = vg;
      this.vignetteFor = `${v.w}x${v.h}`;
    }
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, v.w, v.h);
    if (this.lowHp) { // PV bas : bords rouges qui pulsent
      const a = 0.25 + 0.15 * Math.sin(now / 180);
      const lg = ctx.createRadialGradient(v.w / 2, v.h / 2, Math.min(v.w, v.h) * 0.3, v.w / 2, v.h / 2, Math.max(v.w, v.h) * 0.7);
      lg.addColorStop(0, 'rgba(255,0,40,0)');
      lg.addColorStop(1, `rgba(255,0,40,${a})`);
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, v.w, v.h);
    }
    // minimap et équipiers estompés quand le héros ou le curseur passe dessous
    const meS = s.players.find((p) => p.id === this.myId);
    if (meS) {
      const px = meS.x * TILE * v.scale + v.ox;
      const py = meS.y * TILE * v.scale + v.oy;
      const under = (x, y) => x > v.w - 250 && y < 200;
      $('#hud-map').classList.toggle('faded', under(px, py) || under(this.mouseCss.x, this.mouseCss.y));
      $('#hud-party').classList.toggle('faded', px < 230 && py < 70 + 50 * (s.players.length - 1));
    }
    if (s.door && s.dl > 0) {
      ctx.font = '11px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000';
      ctx.fillStyle = '#e3f2ff';
      const txt = `Choix du portail : ${Math.ceil(s.dl)} s`;
      ctx.strokeText(txt, v.w / 2, 64);
      ctx.fillText(txt, v.w / 2, 64);
    }
    this.drawOffscreen(ctx, s);
    if (now - (this.mmAt ?? 0) > 100) { this.mmAt = now; this.drawMinimap(s); }
    // projectiles disparus : on oublie leurs traînées
    if (this.trails.size > 200) this.trails.clear();
    // animations d'entités disparues
    if (this.anim.size > 300) for (const [id, a] of this.anim) if (now - (a.seen ?? 0) > 3000) this.anim.delete(id);
  }

  /** Flèches au bord de l'écran vers les équipiers et le boss hors champ. */
  drawOffscreen(ctx, s) {
    const v = this.view;
    const marks = s.players.filter((p) => p.id !== this.myId).map((p) => ({ x: p.x, y: p.y, c: CLASS_COLOR[p.c] ?? '#fff' }));
    if (s.boss) marks.push({ x: s.boss.x, y: s.boss.y, c: '#ff2e63', big: 1 });
    for (const m of marks) {
      const px = m.x * TILE * v.scale + v.ox;
      const py = m.y * TILE * v.scale + v.oy;
      if (px > 0 && py > 0 && px < v.w && py < v.h) continue;
      const cx = Math.min(v.w - 16, Math.max(16, px));
      const cy = Math.min(v.h - 16, Math.max(16, py));
      const a = Math.atan2(py - cy, px - cx);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = m.c;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(10 + (m.big ? 4 : 0), 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath();
      ctx.stroke(); ctx.fill();
      ctx.restore();
    }
  }

  /** Minimap : zones explorées (vision partagée du groupe), coffres repérés ; les salles suivantes restent inconnues. */
  drawMinimap(s) {
    const c = this.minimap;
    const g = this.mm;
    const R = this.room;
    if (!c || !R || !this.explored) return;
    const vision = this.data.rules.dungeon?.vision ?? 8;
    const seers = s.players.filter((p) => p.a);
    for (const p of seers) {
      const x0 = Math.max(0, Math.floor(p.x - vision));
      const x1 = Math.min(R.width - 1, Math.ceil(p.x + vision));
      const y0 = Math.max(0, Math.floor(p.y - vision));
      const y1 = Math.min(R.height - 1, Math.ceil(p.y + vision));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if ((x + 0.5 - p.x) ** 2 + (y + 0.5 - p.y) ** 2 <= vision * vision) this.explored[y * R.width + x] = 1;
    }
    const cell = Math.min(c.width / R.width, c.height / R.height);
    const ox = (c.width - cell * R.width) / 2;
    const oy = (c.height - cell * R.height) / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#05030fdd';
    g.fillRect(0, 0, c.width, c.height);
    g.translate(ox, oy);
    if (!this.blockedGrid || this.blockedFor !== R) {
      this.blockedGrid = new Uint8Array(R.width * R.height);
      for (const o of R.obstacles) for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) this.blockedGrid[y * R.width + x] = o.v ? 2 : 1;
      this.blockedFor = R;
    }
    const col = this.mmColors ?? { floor: '#2a2450', block: '#5b4a9a', wall: '#6f4fd8' };
    for (let y = 0; y < R.height; y++) {
      for (let x = 0; x < R.width; x++) {
        const i = y * R.width + x;
        if (!this.explored[i]) continue;
        const b = this.blockedGrid[i];
        if (b === 2) continue; // vide : reste noir
        g.fillStyle = b ? col.block : col.floor;
        g.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5);
      }
    }
    g.strokeStyle = col.wall;
    g.lineWidth = 2;
    g.strokeRect(0, 0, R.width * cell, R.height * cell);
    const seen = (x, y) => this.explored[Math.floor(y) * R.width + Math.floor(x)];
    const visible = (x, y) => seers.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 <= vision * vision);
    // portails : position seulement (le rang se lit sur place)
    for (const d of R.doors ?? []) {
      if (!seen(d.x + 0.5, d.y + 1)) continue;
      g.fillStyle = s.door ? '#e3f2ff' : '#6b6390';
      g.fillRect(d.x * cell - 1, d.y * cell, cell + 1, d.h * cell);
    }
    // escalier : connu dès qu'il s'ouvre (étage terminé), sinon une fois aperçu
    if (R.stairs && (s.phase === 'stairs' || seen(R.stairs.x, R.stairs.y))) {
      g.fillStyle = s.phase === 'stairs' ? '#3ea6ff' : '#6b6390';
      g.beginPath();
      g.moveTo(R.stairs.x * cell - 5, R.stairs.y * cell - 4); g.lineTo(R.stairs.x * cell + 5, R.stairs.y * cell - 4); g.lineTo(R.stairs.x * cell, R.stairs.y * cell + 5);
      g.closePath(); g.fill();
    }
    for (const ch of s.ch ?? []) {
      if (ch.o || !seen(ch.x, ch.y)) continue;
      g.fillStyle = CHEST_COLOR[ch.k]?.[2] ?? '#ffd54f';
      g.fillRect(ch.x * cell - 3, ch.y * cell - 3, 6, 6);
    }
    for (const e of s.enemies) {
      if (!visible(e.x, e.y)) continue;
      g.fillStyle = e.el ? '#ffb02e' : '#ff2e63';
      g.beginPath(); g.arc(e.x * cell, e.y * cell, e.el ? 4 : 2.6, 0, Math.PI * 2); g.fill();
    }
    if (s.boss && visible(s.boss.x, s.boss.y)) {
      g.fillStyle = '#ff2e63';
      g.strokeStyle = '#fff';
      g.beginPath(); g.arc(s.boss.x * cell, s.boss.y * cell, 7, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    for (const al of s.allies ?? []) { g.fillStyle = '#b388ff'; g.fillRect(al.x * cell - 1.5, al.y * cell - 1.5, 3, 3); }
    for (const p of s.players) {
      g.fillStyle = CLASS_COLOR[p.c] ?? '#fff';
      g.strokeStyle = p.id === this.myId ? '#fff' : '#000';
      g.lineWidth = 2;
      g.beginPath(); g.arc(p.x * cell, p.y * cell, p.id === this.myId ? 5 : 4, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    // champ de la caméra
    const v = this.view;
    g.strokeStyle = '#ffffff55';
    g.lineWidth = 1;
    g.strokeRect((-v.ox / v.scale / TILE) * cell, (-v.oy / v.scale / TILE) * cell, (v.w / v.scale / TILE) * cell, (v.h / v.scale / TILE) * cell);
  }

  /** Coffres : couleur selon la rareté, couvercle ouvert une fois ramassés. */
  drawChests(ctx, s, now) {
    for (const c of s.ch ?? []) {
      const x = c.x * TILE;
      const y = c.y * TILE;
      const [body, dark, glow] = CHEST_COLOR[c.k] ?? CHEST_COLOR.bois;
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(0, 8, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
      if (!c.o) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 300 + c.x);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
        g.addColorStop(0, `${glow}${c.k === 'bois' ? '33' : '77'}`);
        g.addColorStop(1, `${glow}00`);
        ctx.globalAlpha = 0.5 + 0.5 * pulse;
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        if ((c.k === 'systeme' || c.k === 'eclat' || c.k === 'or') && Math.random() < 0.08) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 14, y: y - 4, vx: 0, vy: -30, life: 600, size: 1.4, color: glow, shape: 'line' });
      }
      ctx.globalAlpha = c.o ? 0.55 : 1;
      ctx.fillStyle = body;
      ctx.fillRect(-9, -3, 18, 11);
      ctx.fillStyle = dark;
      ctx.fillRect(-9, 1, 18, 2);
      ctx.fillRect(-1.5, -3, 3, 11);
      if (c.o) {
        ctx.fillStyle = shade(body, 0.15);
        ctx.fillRect(-9, -11, 18, 5);
        ctx.fillStyle = '#05030c';
        ctx.fillRect(-8, -3, 16, 3);
      } else {
        ctx.fillStyle = shade(body, 0.15);
        ctx.beginPath(); ctx.moveTo(-9, -3); ctx.quadraticCurveTo(0, -11, 9, -3); ctx.fill();
        ctx.fillStyle = glow;
        ctx.fillRect(-2, -2, 4, 4);
        if (c.l) { // coffre scellé : chaînes et cadenas
          ctx.strokeStyle = '#9aa3c7';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(-10, -6); ctx.lineTo(10, 6); ctx.moveTo(10, -6); ctx.lineTo(-10, 6); ctx.stroke();
          ctx.fillStyle = '#ffd54f';
          ctx.fillRect(-3, 0, 6, 5);
        }
        if (c.k === 'mystere') {
          ctx.font = '10px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ff8a1f';
          ctx.fillText('?', 0, -14 - Math.sin(now / 200) * 2);
        }
        if (c.k === 'systeme') {
          ctx.font = '9px "Press Start 2P", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#7cc4ff';
          ctx.fillText('!', 0, -14 - Math.sin(now / 200) * 2);
        }
      }
      ctx.restore();
    }
  }

  /** Portails de sortie (rang E à S) : fermés pendant le combat, tourbillon coloré une fois la salle terminée. */
  drawDoors(ctx, s, now) {
    const doors = this.room.doors?.length ? this.room.doors : (this.room.door ? [this.room.door] : []);
    const open = s.door;
    const mColor = this.data.rules.mystery?.color ?? '#c26bff';
    doors.forEach((d, i) => {
      const g = d.mystery ? { color: mColor, rank: '?' } : gateInfo(d.rank);
      const x = d.x * TILE + 4;
      const y = d.y * TILE;
      const hh = d.h * TILE;
      const cx = x + (TILE - 8) / 2;
      const cy = y + hh / 2;
      ctx.fillStyle = '#0b0820';
      ctx.fillRect(x - 2, y - 4, TILE - 4, hh + 8);
      if (open) {
        const pulse = 0.6 + 0.4 * Math.sin(now / 200 + i);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const grd = ctx.createRadialGradient(cx, cy, 2, cx, cy, hh * 0.75);
        grd.addColorStop(0, '#ffffff');
        grd.addColorStop(0.3, g.color);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grd;
        ctx.globalAlpha = 0.55 + 0.35 * pulse;
        ctx.beginPath(); ctx.ellipse(cx, cy, 14, hh * 0.62, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = g.color;
        ctx.lineWidth = 2;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.ellipse(cx, cy, 6 + k * 4, hh * (0.2 + k * 0.14), 0, now / 300 + k * 2, now / 300 + k * 2 + 4);
          ctx.stroke();
        }
        ctx.restore();
        if (Math.random() < 0.35) this.vfx.spawn({ x: cx + (Math.random() - 0.5) * 10, y: y + Math.random() * hh, vx: -20 - Math.random() * 40, vy: (Math.random() - 0.5) * 20, life: 600, size: 1.8, color: g.color });
      } else {
        ctx.fillStyle = '#2a1257';
        ctx.fillRect(x, y, TILE - 8, hh);
        ctx.fillStyle = '#140827';
        for (let k = 1; k < d.h * 2; k++) ctx.fillRect(x, y + (k * hh) / (d.h * 2), TILE - 8, 2);
      }
      // plaque du rang
      ctx.font = '10px "Press Start 2P", monospace';
      ctx.textAlign = 'right';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000';
      const label = d.mystery ? '?' : d.boss ? `${d.rank} ☠` : d.rank;
      if (d.mystery && open && Math.random() < 0.4) this.vfx.spawn({ x: cx + (Math.random() - 0.5) * 30, y: cy + (Math.random() - 0.5) * hh, vx: 0, vy: -40, life: 700, size: 2, color: Math.random() < 0.5 ? mColor : '#fff2b0', shape: 'plus' });
      ctx.strokeText(label, x - 6, cy + 4);
      ctx.fillStyle = g.color;
      ctx.fillText(label, x - 6, cy + 4);
      // votes : un point par joueur devant ce portail
      if (open) {
        const voters = s.players.filter((p) => p.dr === i);
        voters.forEach((p, k) => {
          ctx.fillStyle = CLASS_COLOR[p.c] ?? '#fff';
          ctx.fillRect(x - 12 - k * 8, cy + 9, 6, 6);
        });
      }
    });
  }

  drawAlly(ctx, al, dt, now) {
    const x = al.x * TILE;
    const y = al.y * TILE;
    const a = this.stepAnim(al.id, x, y, dt, al.f);
    if (al.at && (!a.atk || now - a.atk.t0 > 300)) a.atk = { t0: now, kind: 'slash' };
    const fade = al.ttl < 1.5 ? 0.4 + 0.6 * Math.abs(Math.sin(now / 90)) : 1;
    drawShadowAlly(ctx, al.k, { ...this.animArgs(a, now), x, y, alpha: fade });
    if (Math.random() < 0.2) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 12, y: y + 6, vx: 0, vy: -25, life: 500, size: 2, color: '#7c4dff', shape: 'smoke', glow: false });
  }

  drawTelegraph(ctx, t, now) {
    const x = t.x * TILE;
    const y = t.y * TILE;
    const r = t.r * TILE;
    const zone = (rgb, total) => {
      const k = 1 - Math.min(1, Math.max(0, t.in / (total || 1)));
      ctx.fillStyle = `rgba(${rgb},${0.1 + 0.22 * k})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(${rgb},${0.25 * k})`;
      ctx.beginPath(); ctx.arc(x, y, r * k, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(now / 600);
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return k;
    };
    const rgbOf = (c) => ({ ice: '120,210,255', void: '178,107,255', holy: '255,220,120', fire: '255,90,30' }[c]);
    if (t.k === 'nova') {
      zone('255,60,20', t.tt ?? 1.5);
    } else if (t.k === 'ecast') {
      const tdef = this.data.enemies.types?.[t.c];
      const hex = tdef?.palette?.[2] ?? '#c89bff';
      const n = parseInt(hex.slice(1), 16);
      zone(`${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`, 1.1);
    } else if (t.k === 'eblast') {
      zone('255,138,61', t.tt ?? 0.7);
    } else if (t.k === 'bslash') {
      const k = zone('255,46,99', t.tt ?? 0.5);
      ctx.strokeStyle = `rgba(255,255,255,${0.3 + 0.6 * k})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - r * 0.6, y - r * 0.6); ctx.lineTo(x + r * 0.6, y + r * 0.6); ctx.moveTo(x + r * 0.6, y - r * 0.6); ctx.lineTo(x - r * 0.6, y + r * 0.6); ctx.stroke();
    } else if (t.k === 'rain') {
      ctx.strokeStyle = '#d9ffb0aa';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#9be36b18';
      ctx.fill();
    } else if (t.k === 'meteor' || t.k === 'bmeteor') {
      const hostile = t.k === 'bmeteor';
      const total = hostile ? (t.tt ?? 1.2) : 1;
      const k = 1 - Math.min(1, t.in / total);
      const rgb = rgbOf(t.c) ?? '255,100,30';
      ctx.fillStyle = `rgba(${rgb},${0.1 + 0.2 * k})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hostile ? `rgb(${rgb})` : '#ff8a3d';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, r * k, 0, Math.PI * 2); ctx.stroke();
      // le projectile tombe en diagonale
      const mx = x - 150 * (1 - k);
      const my = y - 260 * (1 - k);
      const trailKind = t.c === 'ice' ? 'frost' : t.c === 'void' ? 'void' : 'fireball';
      this.vfx.trail(trailKind, mx, my, Math.atan2(260, 150));
      const g = ctx.createRadialGradient(mx, my, 2, mx, my, 16);
      g.addColorStop(0, '#fff2c0');
      g.addColorStop(0.5, `rgb(${rgb})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(mx, my, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = t.c === 'ice' ? '#d9f6ff' : '#3a2420';
      ctx.beginPath(); ctx.arc(mx, my, 7, 0, Math.PI * 2); ctx.fill();
    }
  }

  hpBar(ctx, x, y, w, ratio, color = '#e53935') {
    ctx.fillStyle = '#000a';
    ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 6);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y, w * Math.max(0, ratio), 4);
  }

  drawPlayer(ctx, p, dt, now) {
    const x = p.x * TILE;
    const y = p.y * TILE;
    const a = this.stepAnim(p.id, x, y, dt, p.f);
    const stealth = p.st ? (p.id === this.myId ? 0.4 : 0.14) : 1;
    const args = { ...this.animArgs(a, now), cls: p.c, skin: this.skins.get(p.id) ?? DEFAULT_SKIN[p.c], x, y, alpha: (p.a ? (p.on ? 1 : 0.5) : 0.35) * stealth, dash: p.ds, spin: p.sn };
    // aura d'évolution (Éveil bleu, Ascension violette)
    if (p.ev > 0 && p.a) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const c = p.ev >= 2 ? '178,107,255' : '62,166,255';
      const grd = ctx.createRadialGradient(x, y + 6, 2, x, y + 6, 20);
      grd.addColorStop(0, `rgba(${c},${0.25 + 0.1 * Math.sin(now / 250)})`);
      grd.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.ellipse(x, y + 6, 20, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      if (Math.random() < 0.08 * p.ev) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 16, y: y + 8, vx: 0, vy: -50, life: 600, size: 1.4, color: p.ev >= 2 ? '#b388ff' : '#7cc4ff', shape: 'line' });
    }
    // statuts au sol
    if (p.wc) {
      ctx.strokeStyle = `rgba(255,213,79,${0.5 + 0.3 * Math.sin(now / 120)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(x, y + 9, 15, 6, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (p.tn) { // provocation : bouclier doré qui pulse
      ctx.strokeStyle = `rgba(255,176,46,${0.55 + 0.35 * Math.sin(now / 90)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, y + 8, 19, 8, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (p.mo) { // élan : cumul de charges après chaque élimination
      for (let i = 0; i < p.mo; i++) {
        ctx.fillStyle = '#ff8a3d';
        ctx.fillRect(x - p.mo * 3 + i * 6, y + 15, 4, 2);
      }
    }
    if (p.dh > 0) { // vote en cours devant un portail
      ctx.strokeStyle = '#e3f2ff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y - 2, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p.dh); ctx.stroke();
    }
    if (p.sl) {
      ctx.strokeStyle = 'rgba(200,200,255,0.6)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) { const aa = now / 400 + i * 2.1; ctx.beginPath(); ctx.moveTo(x + Math.cos(aa) * 14, y + Math.sin(aa) * 6); ctx.lineTo(x - Math.cos(aa) * 14, y - Math.sin(aa) * 6); ctx.stroke(); }
    }
    if (p.id === this.myId) {
      ctx.strokeStyle = '#ffffff55';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(x, y + 9, 12, 4.5, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // images rémanentes pendant charge / roulade
    if (p.ds) {
      a.ghosts.push({ x, y, t: now });
      this.vfx.spawn({ x: x + (Math.random() - 0.5) * 8, y: y + 8, vx: (Math.random() - 0.5) * 30, vy: -Math.random() * 20, life: 400, size: 3, color: '#6e5c4e', glow: false, shape: 'smoke' });
    }
    a.ghosts = a.ghosts.filter((g) => now - g.t < 160);
    for (const g of a.ghosts) drawHero(ctx, { ...args, x: g.x, y: g.y, alpha: 0.25 * (1 - (now - g.t) / 160), hurt: 0 });
    if (p.sn) this.drawSpin(ctx, x, y, now, p.c);
    if (!p.a) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 2);
      drawHero(ctx, { ...args, x: 0, y: 0, moving: false });
      ctx.restore();
    } else {
      drawHero(ctx, args);
    }
    if (p.sh > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.5 + 0.5 * Math.sin(now / 150);
      ctx.strokeStyle = `rgba(120,180,255,${0.5 + 0.3 * pulse})`;
      ctx.fillStyle = 'rgba(90,140,255,0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + now / 900;
        const px = x + Math.cos(ang) * 17;
        const py = y - 3 + Math.sin(ang) * 17;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if (p.el && Math.random() < 0.25) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 14, y: y + 6, vx: 0, vy: -40, life: 400, size: 1.6, color: '#ff5252', shape: 'line' });
    if (p.hs && Math.random() < 0.4) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 18, y: y + (Math.random() - 0.5) * 16, vx: -Math.cos(p.f) * 60, vy: -Math.sin(p.f) * 60, life: 250, size: 1.4, color: '#2fd6c6', shape: 'line' });
  }

  drawSpin(ctx, x, y, now, cls) {
    const sk = this.data.classes[cls].skills.find((k) => k.type === 'spin');
    const R = (sk?.radius ?? 2.4) * TILE;
    ctx.save();
    ctx.translate(x, y - 2);
    ctx.globalCompositeOperation = 'lighter';
    const rot = now / 55;
    for (let i = 0; i < 3; i++) {
      const g = ctx.createRadialGradient(0, 0, R * 0.3, 0, 0, R);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(255,240,210,0.55)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, R * (0.8 + i * 0.1), rot + i * 2.1, rot + i * 2.1 + 1.2);
      ctx.arc(0, 0, R * 0.35, rot + i * 2.1 + 1.2, rot + i * 2.1, true);
      ctx.fill();
    }
    ctx.restore();
    if (Math.random() < 0.6) {
      const ang = Math.random() * Math.PI * 2;
      this.vfx.spawn({ x: x + Math.cos(ang) * R * 0.9, y: y + Math.sin(ang) * R * 0.9, vx: -Math.sin(ang) * 120, vy: Math.cos(ang) * 120, life: 200, size: 1.8, color: '#fff3c4', shape: 'line' });
    }
  }

  drawNameplate(ctx, p) {
    const x = p.x * TILE;
    const y = p.y * TILE;
    if (p.st && p.id !== this.myId) return; // un assassin furtif n'affiche pas son nom
    ctx.fillStyle = p.id === this.myId ? '#7cc4ff' : '#fff';
    ctx.font = '16px VT323, monospace';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000b';
    const label = `${p.a ? '' : '✝ '}${p.n} · ${p.lv}`;
    ctx.strokeText(label, x, y - 34);
    ctx.fillText(label, x, y - 34);
    this.hpBar(ctx, x, y - 30, 30, p.hp / p.mhp, '#43a047');
    if (p.sh > 0) {
      ctx.fillStyle = '#8fc6ff';
      ctx.fillRect(x - 15, y - 26, 30 * Math.min(1, p.sh / p.mhp), 2);
    }
  }

  nearestPlayer(x, y) {
    const s = this.latest();
    let best = null;
    let bd = Infinity;
    for (const p of s?.players ?? []) {
      if (!p.a) continue;
      const d = Math.hypot(p.x * TILE - x, p.y * TILE - y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  drawEnemyEnt(ctx, e, dt, now) {
    const x = e.x * TILE;
    const y = e.y * TILE;
    const def = this.data.enemies.types?.[e.ty] ?? {};
    const a = this.stepAnim(e.id, x, y, dt);
    if (!a.moving && !e.z) {
      const t = this.nearestPlayer(x, y);
      if (t) a.face = Math.atan2(t.y * TILE - y, t.x * TILE - x);
    }
    if (e.ca !== undefined) a.face = e.ca;
    // élan de charge : couloir annoncé au sol
    if (e.st === 'w') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(e.ca);
      const w = (def.radius ?? 0.5) * TILE * 2;
      ctx.fillStyle = `rgba(255,46,99,${0.15 + 0.15 * Math.sin(now / 50)})`;
      ctx.fillRect(0, -w / 2, TILE * 5, w);
      ctx.strokeStyle = '#ff2e6399';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(0, -w / 2, TILE * 5, w);
      ctx.restore();
    }
    if (e.st === 'f') { // mèche : zone d'explosion qui clignote
      const r = (def.blastRadius ?? 1.5) * TILE;
      ctx.strokeStyle = Math.sin(now / 45) > 0 ? '#ff8a3d' : '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,90,30,0.15)';
      ctx.fill();
      if (Math.random() < 0.5) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 6, y: y - 14, vx: (Math.random() - 0.5) * 60, vy: -60, life: 250, size: 1.5, color: '#ffd27a' });
    }
    if (e.sl) {
      ctx.fillStyle = 'rgba(130,210,255,0.25)';
      ctx.beginPath(); ctx.ellipse(x, y + 8, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.15) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 16, y: y - 10, vx: 0, vy: 15, life: 500, size: 1.8, color: '#e6fbff', shape: 'shard' });
    }
    const base = FAMILY_BASE[def.family] ?? 0.4;
    const scale = Math.max(0.8, Math.min(1.7, (def.radius ?? base) / base)) * (e.el ? 1.2 : 1);
    if (e.st === 'c') { a.ghosts.push({ x, y, t: now }); }
    a.ghosts = a.ghosts.filter((g) => now - g.t < 160);
    for (const g of a.ghosts) drawMonster(ctx, def, { ...this.animArgs(a, now), x: g.x, y: g.y, alpha: 0.25, hurt: 0 }, { scale });
    drawMonster(ctx, def, { ...this.animArgs(a, now), x, y, moving: a.moving && !e.sn }, { scale, elite: e.el, state: e.st });
    if (e.bu && Math.random() < 0.35) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 14, y: y - 4, vx: 0, vy: -50, life: 350, size: 2, color: Math.random() < 0.5 ? '#ff8a3d' : '#ffd27a' });
    if (e.sl) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(80,160,255,0.18)';
      ctx.beginPath(); ctx.arc(x, y - 3, 12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (e.z) { // au repos : n'a pas encore repéré les chasseurs
      ctx.font = '9px "Press Start 2P", monospace';
      ctx.fillStyle = '#9aa3c7aa';
      ctx.textAlign = 'center';
      ctx.fillText('z', x + 8, y - 20 - ((now / 400 + e.x) % 1) * 6);
    }
    if (e.sn) this.drawStun(ctx, x, y - 22, now);
  }

  drawEnemyBar(ctx, e) {
    const def = this.data.enemies.types?.[e.ty] ?? {};
    const base = FAMILY_BASE[def.family] ?? 0.4;
    const big = Math.max(0.8, Math.min(1.7, (def.radius ?? base) / base)) * (e.el ? 1.2 : 1);
    const x = e.x * TILE;
    const y = e.y * TILE - 18 * big - 6;
    if (e.hp < e.mhp || e.el) this.hpBar(ctx, x, y, 26 * Math.min(1.5, big), e.hp / e.mhp, e.el ? '#ffb02e' : '#e53935');
    if (e.el) {
      const aff = this.data.enemies.elites?.affixes?.[e.el];
      ctx.font = '13px VT323, monospace';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000';
      const label = `★ ${aff?.name ?? 'Élite'}`;
      ctx.strokeText(label, x, y - 3);
      ctx.fillStyle = ELITE_COLOR[e.el] ?? '#ffd54f';
      ctx.fillText(label, x, y - 3);
    }
    // intelligence (rusé / stratège) et provocation subie
    if (e.q || e.tb) {
      ctx.font = '12px VT323, monospace';
      ctx.textAlign = 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000';
      const lab = e.tb ? '!' : e.q >= 3 ? '◆◆' : '◆';
      const xx = x + 13 * Math.min(1.5, big) + 2;
      ctx.strokeText(lab, xx, y + 3);
      ctx.fillStyle = e.tb ? '#ffd54f' : e.q >= 3 ? '#ff2e63' : '#b26bff';
      ctx.fillText(lab, xx, y + 3);
    }
  }

  drawStun(ctx, x, y, now) {
    for (let i = 0; i < 3; i++) {
      const ang = now / 200 + (i * Math.PI * 2) / 3;
      const sx = x + Math.cos(ang) * 9;
      const sy = y + Math.sin(ang) * 3;
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      for (let j = 0; j < 10; j++) {
        const r = j % 2 ? 1.3 : 3.2;
        const aa = (j / 10) * Math.PI * 2;
        if (j === 0) ctx.moveTo(sx + Math.cos(aa) * r, sy + Math.sin(aa) * r);
        else ctx.lineTo(sx + Math.cos(aa) * r, sy + Math.sin(aa) * r);
      }
      ctx.fill();
    }
  }

  drawBossEnt(ctx, b, dt, now) {
    const x = b.x * TILE;
    const y = b.y * TILE;
    const def = this.data.enemies.bosses?.[b.bid] ?? { sprite: 'colosse', radius: 0.9 };
    const a = this.stepAnim('boss', x, y, dt);
    if (b.st !== 'charging') { // en charge, il regarde où il fonce (déduit du déplacement)
      const t = this.nearestPlayer(x, y);
      if (t) a.face = Math.atan2(t.y * TILE - y, t.x * TILE - x);
    }
    const ember = def.palette?.[2] ?? '#ff8a3d';
    if (b.st === 'charging') {
      a.ghosts.push({ x, y, t: now });
      this.vfx.trail('ember', x, y + 10, a.face);
    }
    a.ghosts = a.ghosts.filter((g) => now - g.t < 200);
    const rc = this.data.enemies.bossRarities?.colors?.[def.rarity] ?? '#ff2e63';
    const draw = (args) => (def.sprite === 'colosse' ? drawBoss(ctx, b, args) : drawBossSprite(ctx, b, def, args, { rarityColor: rc, phase: b.ph, state: b.st }));
    for (const g of a.ghosts) { ctx.globalAlpha = 0.2; draw({ ...this.animArgs(a, now), x: g.x, y: g.y, hurt: 0, alpha: 0.2 }); }
    ctx.globalAlpha = 1;
    if ((b.st === 'novaWindup' || b.st === 'spiral') && Math.random() < 0.8) {
      const ang = Math.random() * Math.PI * 2;
      this.vfx.spawn({ x: x + Math.cos(ang) * 60, y: y + Math.sin(ang) * 60, vx: -Math.cos(ang) * 150, vy: -Math.sin(ang) * 150, life: 380, size: 2.4, color: ember });
    }
    if (b.ph === 2 && Math.random() < 0.4) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 40, y: y - 20, vx: 0, vy: -60, life: 500, size: 2, color: ember, shape: 'line' });
    if (b.bu && Math.random() < 0.4) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 30, y: y - 10, vx: 0, vy: -50, life: 350, size: 2, color: '#ff8a3d' });
    draw({ ...this.animArgs(a, now), x, y });
    if (b.sl) {
      ctx.fillStyle = 'rgba(130,210,255,0.18)';
      ctx.beginPath(); ctx.arc(x, y - 10, 34, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawProjectile(ctx, p, now) {
    const x = p.x * TILE;
    const y = p.y * TILE;
    this.vfx.trail(p.k, x, y, p.a);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(p.a);
    switch (p.k) {
      case 'arrow':
      case 'volley':
      case 'pierce': {
        const glow = p.k === 'pierce';
        if (glow) { ctx.shadowColor = '#9be36b'; ctx.shadowBlur = 10; }
        ctx.strokeStyle = glow ? '#d9ffb0' : '#d8c8a0';
        ctx.lineWidth = glow ? 2.2 : 1.6;
        ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(4, 0); ctx.stroke();
        ctx.fillStyle = glow ? '#eaffd0' : '#cfd6dd';
        ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(3, -3); ctx.lineTo(3, 3); ctx.fill();
        ctx.fillStyle = glow ? '#9be36b' : '#b8322a';
        ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-15, -3); ctx.lineTo(-9, 0); ctx.lineTo(-15, 3); ctx.fill();
        break;
      }
      case 'fireball': {
        const f = 1 + Math.sin(now / 40) * 0.12;
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 12 * f);
        g.addColorStop(0, '#fff6d0');
        g.addColorStop(0.35, '#ffb347');
        g.addColorStop(0.7, '#ff5a1f');
        g.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(-2, 0, 13 * f, 9 * f, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'ember': {
        const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 9);
        g.addColorStop(0, '#ffe0a0');
        g.addColorStop(0.5, '#ff4b2b');
        g.addColorStop(1, 'rgba(255,40,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'soul': {
        const f = 1 + Math.sin(now / 50) * 0.15;
        const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 9 * f);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.35, '#b388ff');
        g.addColorStop(1, 'rgba(60,20,140,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(-2, 0, 10 * f, 6 * f, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1a0b33';
        ctx.fillRect(1, -2, 2, 1.5);
        ctx.fillRect(1, 1, 2, 1.5);
        break;
      }
      case 'orb':
      case 'holy': {
        const c = p.k === 'orb' ? ['#ffffff', '#8fb0ff', 'rgba(95,125,255,0)'] : ['#ffffff', '#c89bff', 'rgba(155,92,255,0)'];
        const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 7);
        g.addColorStop(0, c[0]);
        g.addColorStop(0.45, c[1]);
        g.addColorStop(1, c[2]);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'bone':
      case 'bolt': {
        ctx.strokeStyle = p.k === 'bone' ? '#e6e0cf' : '#3a2a1a';
        ctx.lineWidth = p.k === 'bone' ? 2 : 2.6;
        ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(4, 0); ctx.stroke();
        ctx.fillStyle = p.k === 'bone' ? '#fff' : '#8a8f99';
        ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(3, -3); ctx.lineTo(3, 3); ctx.fill();
        break;
      }
      case 'web': {
        ctx.strokeStyle = '#f2f2f2cc';
        ctx.lineWidth = 1;
        for (let i = 0; i < 6; i++) { const aa = (i / 6) * Math.PI * 2 + now / 300; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(aa) * 7, Math.sin(aa) * 7); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.stroke();
        break;
      }
      case 'void':
      case 'spore':
      case 'blood': {
        const c = { void: ['#ffffff', '#b26bff', 'rgba(60,10,80,0)'], spore: ['#f2ffe0', '#9be36b', 'rgba(40,90,20,0)'], blood: ['#ffd0d8', '#ff2e63', 'rgba(120,0,20,0)'] }[p.k];
        const f = 1 + Math.sin(now / 50) * 0.12;
        const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 8 * f);
        g.addColorStop(0, c[0]); g.addColorStop(0.45, c[1]); g.addColorStop(1, c[2]);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, 8 * f, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'frost': {
        ctx.shadowColor = '#9fe7ff'; ctx.shadowBlur = 8;
        ctx.fillStyle = '#e6fbff';
        ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(0, -3.5); ctx.lineTo(-8, 0); ctx.lineTo(0, 3.5); ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;
        break;
      }
      case 'coin': {
        const w = Math.abs(Math.cos(now / 80 + p.x)) * 5 + 1;
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath(); ctx.ellipse(0, 0, w, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1; ctx.stroke();
        break;
      }
      default: { // cendre
        ctx.fillStyle = '#7a726c';
        ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff8a3d';
        ctx.beginPath(); ctx.arc(1, 0, 1.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  drawCursor(ctx, now) {
    const x = this.mouse.x * TILE;
    const y = this.mouse.y * TILE;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(now / 1200);
    ctx.strokeStyle = '#ff2e63dd';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(13, 0); ctx.stroke();
    }
    ctx.restore();
  }
}

