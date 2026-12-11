// Rendu Canvas 2D (vue de dessus, cases de 32 px), interpolation des états et envoi des intentions.
// Le client n'est qu'un terminal : il envoie direction, visée, attaque, sort, amélioration, équipement ; le serveur décide.
import { $, h, CLASS_COLOR, item, itemLabel, toast, SLOTS, skillValue, canUpgrade, pointsAvailable, skillDetails, itemImg, resolveSkill, TIER_NAME, gateInfo } from './api.js';
import { loadBinds, actionMap, shortLabel, renderKeybindEditor, gameChatEnabled, setGameChat } from './keybinds.js';
import { drawHero, drawEnemy, drawBoss, drawShadowAlly, DEFAULT_SKIN } from './sprites.js';
import { Vfx } from './vfx.js';

const TILE = 32;
const RES = 2; // résolution interne doublée : sprites et effets plus nets
const INTERP_DELAY = 100; // ms de retard d'affichage pour interpoler entre deux états (20 Hz)
const ATTACK_FX = new Set(['slash', 'cast', 'claw', 'dash']);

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
    this.lastFrame = performance.now();
    this.reloadBinds();
    this.bindInput();
    this.sendTimer = setInterval(() => this.sendInput(), 50);
    this.pingTimer = setInterval(() => this.measurePing(), 2000);
    this.raf = requestAnimationFrame((t) => this.frame(t));
    $('#game-inventory').hidden = true;
    $('#game-menu').hidden = true;
    $('#game-score').hidden = true;
    this.applyChatSetting();
    const diff = this.data.rules.gates?.difficulties?.[this.difficulty];
    this.banner('[SYSTÈME] Un donjon s\'est ouvert', `${info.players.length} chasseur(s) · difficulté ${diff?.name ?? this.difficulty}`, true);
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

  /** Le hub (boutique, forge…) est ouvert par-dessus la partie : le jeu ne lit plus le clavier. */
  hubOpen() {
    return document.body.classList.contains('hub-open');
  }

  // ---------------------------------------------------------------- entrées
  reloadBinds() {
    this.binds = loadBinds();
    this.amap = actionMap(this.binds);
    this.skillKey = null; // HUD reconstruit avec les nouvelles étiquettes
    const b = this.binds;
    const lbl = (a) => shortLabel(b, a) || '—';
    $('#game-help').textContent = `${['up', 'left', 'down', 'right'].map(lbl).join('')} : se déplacer · ${lbl('attack')} : attaquer · ${['spell1', 'spell2', 'spell3', 'spell4'].map(lbl).join(' ')} : sorts · ${lbl('levelUp')} + sort : améliorer · ${lbl('potion')} / ${lbl('elixir')} : potion / élixir · ${lbl('inventory')} : équipement · Échap : menu`;
  }

  isHeld(action) {
    return this.binds[action].some((c) => c && this.held.has(c));
  }

  press(code, e) {
    const actions = this.amap.get(code) ?? [];
    if (actions.length && e) e.preventDefault();
    for (const a of actions) {
      const n = { spell1: 1, spell2: 2, spell3: 3, spell4: 4 }[a];
      if (n) {
        if (this.isHeld('levelUp')) this.pending.upgrade = SLOTS[n - 1];
        else this.pending.skill = n;
      } else if (a === 'potion') this.pending.use = 'potion-soin';
      else if (a === 'elixir') this.pending.use = 'elixir-force';
      else if (a === 'inventory') this.toggleInventory();
      else if (a === 'scoreboard') this.showScore(true);
      else if (a === 'chat') {
        if (gameChatEnabled()) $('#game-chat-input').focus();
        else toast('Chat en partie désactivé : activez-le dans le menu (Échap) ou les options');
      }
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
      if (this.hubOpen()) {
        if (e.code === 'Escape') { e.preventDefault(); window.dispatchEvent(new CustomEvent('close-hub')); }
        return;
      }
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'Escape') { e.preventDefault(); this.toggleMenu(); return; }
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
      if (!this.room) return;
      const r = this.canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * this.room.width;
      this.mouse.y = ((e.clientY - r.top) / r.height) * this.room.height;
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
    const base = {
      move: menu ? { x: 0, y: 0 } : this.moveVector(),
      aim: { x: Math.round(this.mouse.x * 100) / 100, y: Math.round(this.mouse.y * 100) / 100 },
      attack: !menu && this.isHeld('attack'),
    };
    const key = JSON.stringify(base);
    const hasAction = this.pending.skill || this.pending.use || this.pending.upgrade || this.pending.equip;
    const now = performance.now();
    // au plus 20 envois/s (limite serveur : 30), seulement si quelque chose change
    if (!hasAction && key === this.lastSent && now - this.lastSentAt < 250) return;
    const input = { seq: this.seq++, ...base, ...this.pending };
    this.pending = {};
    this.lastSent = key;
    this.lastSentAt = now;
    this.socket.emit('game:input', input);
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
      h('h3', {}, 'Équipement'),
      h('button', { class: 'link', onclick: () => this.toggleInventory(false) }, `Fermer (${shortLabel(this.binds, 'inventory')})`)));
    if (!lo) { el.append(h('p', { class: 'hint' }, 'Chargement…')); return; }
    const cur = (type) => (lo.equipment[type] ? item(lo.equipment[type]) : null);
    el.append(h('div', { class: 'equip' }, ['weapon', 'armor'].map((type) => {
      const it = cur(type);
      const pend = lo.pending[type] ? item(lo.pending[type]) : null;
      return h('div', { class: 'eslot' },
        h('small', {}, type === 'weapon' ? 'Arme portée' : 'Armure portée'),
        it ? h('div', { class: `r-${it.rarity} with-img` }, itemImg(it, 32), it.name) : h('div', { class: 'hint' }, 'Vide'),
        it ? h('div', { class: 'hint' }, itemLabel(it)) : null,
        pend ? h('div', { class: 'pending' }, '⟳ Salle suivante : ', h('span', { class: `r-${pend.rarity}` }, pend.name)) : null);
    })));
    el.append(h('p', {}, `Potions de soin : ${meSnap?.it[0] ?? 0} · Élixirs de force : ${meSnap?.it[1] ?? 0}`));
    // sac : équipements de la classe (inventaire + butin de la partie)
    const counts = new Map();
    for (const id of lo.bag) counts.set(id, (counts.get(id) ?? 0) + 1);
    const ids = [...counts.keys()].sort((a, b) => item(b).value - item(a).value);
    const list = h('div', { class: 'stock' });
    if (!ids.length) list.append(h('p', { class: 'hint' }, 'Aucun équipement de rechange. Terminez des salles pour gagner du butin !'));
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
        h('span', { class: `name r-${it.rarity}` }, `${it.name}${counts.get(id) > 1 ? ` ×${counts.get(id)}` : ''} `, h('small', {}, itemLabel(it))),
        h('span', { class: 'diff' }, diff),
        h('button', { class: isPending ? '' : 'primary', onclick: () => { this.pending.equip = id; } }, isPending ? 'Annuler' : 'Équiper (salle suiv.)')));
    }
    el.append(h('h4', {}, 'Sac'), list,
      h('p', { class: 'hint' }, 'L\'équipement choisi est porté dès le début de la salle suivante, puis sauvegardé sur votre personnage. Achats, ventes et fusions restent possibles en partie via le menu du haut (Marchand, Forge).'));
  }

  // ---------------------------------------------------------------- réseau
  setRoom(index, room, meta = {}) {
    if (this.room && this.roomIndex === index) return; // déjà reçue (game:start puis game:room)
    this.roomIndex = index;
    this.room = room;
    if (meta.path) this.path = meta.path;
    else if (room.rank && this.path.length <= index) this.path.push(room.rank);
    this.snaps = [];
    this.trails.clear();
    this.vfx.decals = [];
    this.resize();
    this.prerender();
    const g = gateInfo(room.rank);
    const total = (this.data.rules.dungeon?.rooms ?? 4) + 1;
    const hud = $('#hud-room');
    hud.innerHTML = '';
    hud.append(h('span', { class: 'rank-badge', style: `--rc:${g.color}` }, g.rank), room.isBoss ? ` Salle du Gardien (${index + 1}/${total})` : ` Salle ${index + 1} / ${total}`);
    if (room.isBoss) this.banner(`[SYSTÈME] Portail ${g.rank} — Le Gardien des Braises`, ['A', 'S'].includes(g.rank) ? 'Gardien renforcé — butin d\'exception' : ['B', 'C'].includes(g.rank) ? 'Gardien aguerri' : 'Phase 1', true);
    else if (index > 0) this.banner(`[SYSTÈME] ${g.name}`, 'Éliminez tous les ennemis', true);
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
    if (e.type === 'loadout') {
      if (e.playerId !== this.myId) return;
      this.loadout = e;
      this.renderInventory();
    } else if (e.type === 'evolved') {
      const skills = e.skills.join(', ');
      if (e.playerId === this.myId) {
        this.banner(`[SYSTÈME] Changement de classe : ${e.title}`, `${TIER_NAME[e.tier]} — nouveaux sorts : ${skills}`, true);
        this.skillKey = null;
      } else toast(`${name(e.playerId)} devient ${e.title} !`, 'ok');
    } else if (e.type === 'gateChosen') {
      const g = gateInfo(e.rank);
      toast(`Portail ${g.rank} franchi${e.boss ? ' — le Gardien vous attend' : ''}`, 'ok');
    } else if (e.type === 'roomCleared') {
      const mine = e.rewards[this.myId];
      const nDoors = this.room?.doors?.length ?? 1;
      if (!e.isBoss) this.banner('[SYSTÈME] Salle terminée', `${nDoors} portails ouverts : placez-vous devant celui de votre choix (vote du groupe)${mine ? ` · +${mine.xp} XP · +${mine.gold} or` : ''}`, true);
      if (mine) {
        for (const id of mine.loot) toast(`Butin : ${item(id).name} (${this.data.items.rarities[item(id).rarity].name})`, 'ok');
        const mats = {};
        for (const id of mine.materials ?? []) mats[id] = (mats[id] ?? 0) + 1;
        for (const [id, q] of Object.entries(mats)) toast(`Matériau : ${item(id).name} × ${q}`, 'ok');
        const cls = this.info.players.find((p) => p.playerId === this.myId)?.cls;
        if (!e.isBoss && mine.loot.some((id) => item(id).class === cls)) toast(`Nouvel équipement : ${shortLabel(this.binds, 'inventory')} pour l'équiper dès la salle suivante`);
      }
    } else if (e.type === 'bossPhase2') {
      this.banner('Le Gardien s\'embrase !', 'Phase 2 : nova de feu et invocations');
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
    this.banner(r.success ? 'Victoire !' : 'Défaite…', r.success ? 'Le Gardien des Braises est vaincu' : 'Les gains des salles terminées sont conservés');
  }

  banner(title, sub = '', system = false) {
    const el = $('#game-banner');
    el.innerHTML = '';
    el.append(title, h('small', {}, sub));
    el.classList.toggle('system', system);
    el.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => el.classList.remove('show'), 2600);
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
      const buffs = [me.el && 'Élixir', me.wc && 'Cri de guerre', me.hs && 'Hâte', me.st && 'Furtif'].filter(Boolean).join(' · ');
      $('#hud-hp-text').textContent = `${me.a ? '' : 'HORS COMBAT — '}${me.hp} / ${me.mhp} PV · niv. ${me.lv} · ${me.ti ?? ''}${buffs ? ` · ${buffs}` : ''}`;
      this.renderSkills(me);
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
      bossEl.querySelector('.bar div').style.width = `${(s.boss.hp / s.boss.mhp) * 100}%`;
      bossEl.querySelector('span').textContent = `[${s.rank ?? '?'}] Gardien des Braises${s.boss.ph === 2 ? ' — phase 2' : ''}`;
    }
  }

  renderSkills(me) {
    const cls = this.data.classes[me.c];
    const skills = cls.skills.map((sk) => resolveSkill(sk, me.lv));
    const root = $('#hud-skills');
    const key = `${me.c}:${me.ev ?? 0}`;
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
      root.append(h('div', { class: 'skill item', title: 'Potion de soin' }, h('span', { class: 'key' }, shortLabel(this.binds, 'potion')), h('span', { class: 'icon' }, '🧪'), h('span', { class: 'n' }), h('div', { class: 'cd', hidden: true })));
      root.append(h('div', { class: 'skill item', title: 'Élixir de force' }, h('span', { class: 'key' }, shortLabel(this.binds, 'elixir')), h('span', { class: 'icon' }, '⚗️'), h('span', { class: 'n' })));
      root.append(h('div', { class: 'points', hidden: true }));
    }
    const els = root.children;
    const ranks = Object.fromEntries(SLOTS.map((s, i) => [s, me.rk?.[i] ?? 0]));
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
    ptsEl.hidden = pts === 0;
    ptsEl.textContent = `${pts} point${pts > 1 ? 's' : ''} de compétence`;
  }

  // ---------------------------------------------------------------- rendu
  resize() {
    if (!this.room) return;
    this.canvas.width = this.room.width * TILE * RES;
    this.canvas.height = this.room.height * TILE * RES;
    const w = this.room.width * TILE;
    const hgt = this.room.height * TILE;
    const top = document.querySelector('.topbar')?.offsetHeight ?? 0;
    const scale = Math.min((window.innerWidth - 40) / w, (window.innerHeight - 70 - top) / hgt, 2.2);
    this.canvas.style.width = `${Math.floor(w * scale)}px`;
    this.canvas.style.height = `${Math.floor(hgt * scale)}px`;
  }

  prerender() {
    const c = document.createElement('canvas');
    const W = this.room.width * TILE;
    const H = this.room.height * TILE;
    c.width = W * RES;
    c.height = H * RES;
    const g = c.getContext('2d');
    g.scale(RES, RES);
    let seed = (this.roomIndex + 1) * 9301;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // dalles de pierre
    for (let y = 0; y < this.room.height; y++) {
      for (let x = 0; x < this.room.width; x++) {
        const n = rnd();
        g.fillStyle = this.room.isBoss ? `rgb(${40 + n * 14},${16 + n * 8},${42 + n * 10})` : `rgb(${22 + n * 10},${22 + n * 9},${46 + n * 14})`;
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
        if (rnd() < 0.05) { // braise au sol
          g.fillStyle = this.room.isBoss ? '#ff2e6366' : '#3ea6ff33';
          g.beginPath(); g.arc(x * TILE + rnd() * TILE, y * TILE + rnd() * TILE, 1.5, 0, Math.PI * 2); g.fill();
        }
      }
    }
    // blocs de pierre avec face supérieure et ombre
    for (const o of this.room.obstacles) {
      const px = o.x * TILE;
      const py = o.y * TILE;
      const w = o.w * TILE;
      const hh = o.h * TILE;
      g.fillStyle = '#05030caa';
      g.fillRect(px + 4, py + 8, w, hh);
      g.fillStyle = '#1c1238';
      g.fillRect(px, py + hh - 8, w, 8);
      const grd = g.createLinearGradient(px, py, px, py + hh);
      grd.addColorStop(0, '#4b3a86');
      grd.addColorStop(1, '#2a1f52');
      g.fillStyle = grd;
      g.fillRect(px, py, w, hh - 8);
      g.strokeStyle = '#00000055';
      for (let yy = py + 10; yy < py + hh - 8; yy += 10) {
        g.beginPath(); g.moveTo(px, yy); g.lineTo(px + w, yy); g.stroke();
        for (let xx = px + ((yy / 10) % 2 ? 8 : 16); xx < px + w; xx += 16) { g.beginPath(); g.moveTo(xx, yy - 10); g.lineTo(xx, yy); g.stroke(); }
      }
      g.strokeStyle = '#8f7bd6';
      g.strokeRect(px + 0.5, py + 0.5, w - 1, hh - 9);
    }
    // murs et vignette
    g.strokeStyle = this.room.isBoss ? '#ff2e63' : '#6f4fd8';
    g.lineWidth = 4;
    g.strokeRect(2, 2, W - 4, H - 4);
    const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    this.vignette = vg;
    this.floor = c;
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
    if (!this.room) return;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const ctx = this.ctx;
    const s = this.interpolated();
    this.vfx.update(dt);
    ctx.setTransform(RES, 0, 0, RES, 0, 0);
    if (this.vfx.shake > 0) {
      const m = Math.min(6, this.vfx.shake / 60);
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }
    ctx.drawImage(this.floor, 0, 0, this.room.width * TILE, this.room.height * TILE);
    if (!s) return;
    this.vfx.drawDecals(ctx);
    this.drawDoors(ctx, s, now);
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
    for (const e of s.enemies) this.hpBar(ctx, e.x * TILE, e.y * TILE - 24, 26, e.hp / e.mhp);
    for (const p of s.players) this.drawNameplate(ctx, p);
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, this.room.width * TILE, this.room.height * TILE);
    this.drawCursor(ctx, now);
    // projectiles disparus : on oublie leurs traînées
    if (this.trails.size > 200) this.trails.clear();
    // animations d'entités disparues
    if (this.anim.size > 300) for (const [id, a] of this.anim) if (now - (a.seen ?? 0) > 3000) this.anim.delete(id);
  }

  /** Portails de sortie (rang E à S) : fermés pendant le combat, tourbillon coloré une fois la salle terminée. */
  drawDoors(ctx, s, now) {
    const doors = this.room.doors?.length ? this.room.doors : (this.room.door ? [this.room.door] : []);
    const open = s.door;
    doors.forEach((d, i) => {
      const g = gateInfo(d.rank);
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
      const label = d.boss ? `${d.rank} ☠` : d.rank;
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
    if (open && s.dl > 0) {
      ctx.font = '9px "Press Start 2P", monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#e3f2ff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      const txt = `Choix du portail : ${Math.ceil(s.dl)} s`;
      ctx.textAlign = 'center';
      ctx.strokeText(txt, (this.room.width * TILE) / 2, 40);
      ctx.fillText(txt, (this.room.width * TILE) / 2, 40);
    }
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
    if (t.k === 'nova') {
      const k = 1 - Math.min(1, t.in / 1.5);
      ctx.fillStyle = `rgba(255,60,20,${0.12 + 0.3 * k})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r * k, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,120,40,${0.25 * k})`;
      ctx.fill();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(now / 600);
      ctx.strokeStyle = '#ff3c14';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    } else if (t.k === 'rain') {
      ctx.strokeStyle = '#d9ffb0aa';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#9be36b18';
      ctx.fill();
    } else if (t.k === 'meteor') {
      const k = 1 - Math.min(1, t.in / 1);
      ctx.fillStyle = `rgba(255,100,30,${0.1 + 0.2 * k})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ff8a3d';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, r * k, 0, Math.PI * 2); ctx.stroke();
      // le météore tombe en diagonale
      const mx = x - 150 * (1 - k);
      const my = y - 260 * (1 - k);
      this.vfx.trail('fireball', mx, my, Math.atan2(260, 150));
      this.vfx.trail('fireball', mx, my, Math.atan2(260, 150));
      const g = ctx.createRadialGradient(mx, my, 2, mx, my, 16);
      g.addColorStop(0, '#fff2c0');
      g.addColorStop(0.5, '#ff8a3d');
      g.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(mx, my, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a2420';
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
    const a = this.stepAnim(e.id, x, y, dt);
    if (!a.moving) {
      const t = this.nearestPlayer(x, y);
      if (t) a.face = Math.atan2(t.y * TILE - y, t.x * TILE - x);
    }
    if (e.sl) {
      ctx.fillStyle = 'rgba(130,210,255,0.25)';
      ctx.beginPath(); ctx.ellipse(x, y + 8, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.15) this.vfx.spawn({ x: x + (Math.random() - 0.5) * 16, y: y - 10, vx: 0, vy: 15, life: 500, size: 1.8, color: '#e6fbff', shape: 'shard' });
    }
    drawEnemy(ctx, e, { ...this.animArgs(a, now), x, y, moving: a.moving && !e.sn });
    if (e.sl) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(80,160,255,0.18)';
      ctx.beginPath(); ctx.arc(x, y - 3, 12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (e.sn) this.drawStun(ctx, x, y - 22, now);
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
    const a = this.stepAnim('boss', x, y, dt);
    if (b.st !== 'charging') { // en charge, il regarde où il fonce (déduit du déplacement)
      const t = this.nearestPlayer(x, y);
      if (t) a.face = Math.atan2(t.y * TILE - y, t.x * TILE - x);
    }
    if (b.st === 'charging') {
      a.ghosts.push({ x, y, t: now });
      this.vfx.trail('ember', x, y + 10, a.face);
    }
    a.ghosts = a.ghosts.filter((g) => now - g.t < 200);
    for (const g of a.ghosts) { ctx.globalAlpha = 0.2; drawBoss(ctx, b, { ...this.animArgs(a, now), x: g.x, y: g.y, hurt: 0 }); }
    ctx.globalAlpha = 1;
    if (b.st === 'novaWindup' && Math.random() < 0.8) {
      const ang = Math.random() * Math.PI * 2;
      this.vfx.spawn({ x: x + Math.cos(ang) * 60, y: y + Math.sin(ang) * 60, vx: -Math.cos(ang) * 150, vy: -Math.sin(ang) * 150, life: 380, size: 2.4, color: '#ff8a3d' });
    }
    if (b.ph === 2 && Math.random() < 0.5) this.vfx.trail('ember', x + (Math.random() - 0.5) * 40, y - 30, -Math.PI / 2);
    drawBoss(ctx, b, { ...this.animArgs(a, now), x, y });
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

