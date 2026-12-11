// Application : écrans, hub (personnage, inventaire, marchand, classements, admin), salon, résultats.
import { state, api, toast, $, h, CLASS_ICON, CLASS_COLOR, TYPE_ICON, item, itemLabel, lootTag, sellValue, canUpgrade, pointsAvailable, maxRankAt, skillDetails, itemImg, resolveSkill, TIER_NAME, classTitle, gateInfo, SLOT_NAME, modsList, EQUIP_TYPES, affinityTag, donCard } from './api.js';
import { Game } from './game.js';
import { renderKeybindEditor, gameChatEnabled, setGameChat } from './keybinds.js';
import { drawHero, DEFAULT_SKIN } from './sprites.js';

let socket = null;
let party = null;
let game = null;
let trade = null; // échange en cours dans le salon
let selectedSlot = null;
let keyEditor = null;

// ------------------------------------------------------------------ aperçus animés des skins
const previews = new Set();
function preview(cls, skin, { size = 72, walk = true } = {}) {
  const c = h('canvas', { class: 'preview', width: size * 2, height: size * 2, style: `width:${size}px;height:${size}px` });
  previews.add({ c, cls, skin, walk, seed: Math.random() * 3 });
  return c;
}
function previewLoop(now) {
  requestAnimationFrame(previewLoop);
  if (!document.querySelector('#screen-hub.active, #screen-lobby.active')) return;
  for (const p of previews) {
    if (!p.c.isConnected) { previews.delete(p); continue; }
    const ctx = p.c.getContext('2d');
    const t = now / 1000 + p.seed;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, p.c.width, p.c.height);
    const s = p.c.width / 46;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    // cycle : marche, puis attaque toutes les 2,4 s
    const cycle = t % 2.4;
    drawHero(ctx, {
      cls: p.cls, skin: p.skin, x: 23, y: 31, t, face: Math.sin(t * 0.7) * 0.5, walk: t * 9, moving: p.walk && cycle < 1.6,
      atk: cycle > 1.8 ? { age: cycle - 1.8 } : null, hurt: 0,
    });
  }
}
requestAnimationFrame(previewLoop);

// ------------------------------------------------------------------ écrans
function syncTopbarHeight() {
  const hgt = document.querySelector('.topbar')?.offsetHeight ?? 0;
  document.documentElement.style.setProperty('--topbar-h', `${hgt}px`);
}
window.addEventListener('resize', syncTopbarHeight);

function show(screen) {
  document.body.dataset.screen = screen;
  requestAnimationFrame(syncTopbarHeight);
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${screen}`));
  if (screen === 'lobby') document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'play'));
  updatePlayTab();
  game?.resize();
}

/** Dans un groupe, l'onglet « Jouer » devient « Salon » et ramène au salon d'attente. */
function updatePlayTab() {
  const b = document.querySelector('#tabs [data-tab="play"]');
  if (b) b.textContent = party ? '⚑ Salon' : 'Jouer';
  const note = $('.party-note');
  if (note) note.hidden = !party || document.body.dataset.screen !== 'hub';
}

function showTab(tab) {
  // la barre du haut reste disponible dans le salon : les onglets s'ouvrent sans quitter le groupe
  if (party && tab === 'play') { renderLobby(); return; }
  if (document.body.dataset.screen !== 'hub') show('hub');
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${tab}`));
  if (tab === 'leaderboard') loadLeaderboards();
  if (tab === 'merchant') renderMerchant();
  if (tab === 'admin') loadBalance();
  if (tab === 'character') renderCharacter();
  if (tab === 'forge') renderForge();
  if (tab === 'options') {
    keyEditor?.destroy();
    keyEditor = renderKeybindEditor($('#keybinds-editor'));
    $('#opt-game-chat').checked = gameChatEnabled();
  }
}

// ------------------------------------------------------------------ connexion
$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = e.submitter?.dataset.mode ?? 'login';
  const f = new FormData(e.target);
  $('#auth-error').textContent = '';
  try {
    const r = await api('POST', mode === 'register' ? '/api/auth/register' : '/api/auth/login', { pseudo: f.get('pseudo'), password: f.get('password') });
    state.token = r.token;
    sessionStorage.setItem('token', r.token);
    await enter();
  } catch (err) {
    $('#auth-error').textContent = err.message;
  }
});

$('#btn-logout').addEventListener('click', async () => {
  await api('POST', '/api/auth/logout').catch(() => {});
  logoutLocal();
});

function logoutLocal(message) {
  sessionStorage.removeItem('token');
  state.token = null;
  socket?.close();
  socket = null;
  game?.destroy();
  game = null;
  show('auth');
  if (message) $('#auth-error').textContent = message;
}

async function enter() {
  if (!state.data) {
    state.data = await api('GET', '/api/data');
    classSelect($('#char-class'), state.selectedClass);
    classSelect($('#lobby-class'), state.selectedClass);
  }
  await refreshMe();
  $('#tab-admin').hidden = state.me.role !== 'admin';
  show('hub');
  showTab('play');
  connectSocket();
}

async function refreshMe() {
  state.me = await api('GET', '/api/me');
  $('#hub-pseudo').textContent = state.me.pseudo;
  $('#hub-gold').textContent = `${state.me.gold} or`;
  renderClassCards();
  renderHistory();
  if ($('#tab-character').classList.contains('active')) renderCharacter();
  if ($('#tab-merchant').classList.contains('active')) renderMerchant();
  if ($('#tab-forge').classList.contains('active')) renderForge();
}

document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ------------------------------------------------------------------ temps réel
function connectSocket() {
  socket?.close();
  socket = io({ auth: { token: state.token }, transports: ['websocket'] });
  socket.on('connect_error', (err) => {
    if (['SESSION_REVOKED', 'BAD_TOKEN', 'NO_TOKEN'].includes(err.data?.code)) logoutLocal('Session expirée ou révoquée.');
    else if (err.data?.code === 'ALREADY_CONNECTED') logoutLocal('Ce compte est déjà connecté ailleurs.');
  });
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') {
      // déconnexion décidée par le serveur (suspension, déconnexion, suppression)
      api('GET', '/api/me').catch(() => logoutLocal('Votre session a été fermée par le serveur.'));
    }
  });
  socket.on('party:update', (p) => {
    party = p;
    // pendant la partie ou sur l'écran de résultats, on met le salon à jour sans changer d'écran
    // (et dans les onglets du hub ouverts depuis le salon : on ne force pas le retour au salon)
    const busy = game !== null || $('#screen-results').classList.contains('active') || document.body.dataset.screen === 'hub';
    if (p.status === 'lobby') renderLobby(!busy);
    updatePlayTab();
  });
  socket.on('party:closed', () => { party = null; trade = null; updatePlayTab(); });
  socket.on('trade:state', (t) => { trade = t; renderTrade(); });
  socket.on('trade:done', (t) => { if (t.a === state.me?.id || t.b === state.me?.id) toast('Échange réalisé !', 'ok'); });
  socket.on('trade:failed', (r) => toast(`Échange annulé : ${r.error}`, 'err'));
  socket.on('profile:update', () => { refreshMe().catch(() => {}); });
  socket.on('chat:message', (m) => addChat(m));
  socket.on('game:start', (g) => startGame(g));
  socket.on('game:resume', (g) => { startGame(g); toast('Reconnecté à la partie', 'ok'); });
  socket.on('game:room', (r) => game?.setRoom(r.roomIndex, r.room, r));
  socket.on('game:state', (s) => game?.onState(s));
  socket.on('game:event', (e) => game?.onEvent(e));
  socket.on('game:end', (r) => endGame(r));
  socket.on('game:removed', () => { toast('Vous avez été retiré de la partie', 'err'); game?.destroy(); game = null; show('hub'); refreshMe(); });
}

function emit(event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err, res) => {
      if (err) return reject(new Error('Pas de réponse du serveur'));
      if (!res.ok) { const e = new Error(res.error); e.code = res.code; return reject(e); }
      resolve(res);
    });
  });
}

// ------------------------------------------------------------------ classes
function renderClassCards() {
  const root = $('#class-cards');
  root.innerHTML = '';
  for (const [cls, def] of Object.entries(state.data.classes)) {
    const ch = state.me.characters[cls];
    const xpCur = 100 * (ch.level - 1) ** 2;
    const xpNext = 100 * ch.level ** 2;
    const pct = ch.level >= 20 ? 100 : Math.round(((ch.xp - xpCur) / (xpNext - xpCur)) * 100);
    root.append(h('div', { class: `card ${state.selectedClass === cls ? 'selected' : ''}`, onclick: () => { state.selectedClass = cls; localStorage.setItem('cls', cls); renderClassCards(); } },
      h('div', { class: 'card-top' },
        preview(cls, ch.skin ?? DEFAULT_SKIN[cls], { size: 64 }),
        h('div', { class: 'grow' },
          h('h3', {}, `${CLASS_ICON[cls]} ${def.name}`, h('span', { class: 'gold' }, `Niv. ${ch.level}`)),
          h('p', { class: 'title-line', title: def.titles ? `Évolutions : ${def.titles.join(' → ')} (niveaux 8 et 15)` : '' }, `✦ ${classTitle(def, ch.level, state.data.rules)}`,
            (() => {
              const next = (state.data.rules.progression.evolutionLevels ?? []).find((l) => ch.level < l);
              return next && def.titles ? h('small', {}, ` → ${classTitle(def, next, state.data.rules)} (niv. ${next})`) : null;
            })()),
          h('p', { class: 'role' }, def.role))),
      h('div', { class: 'xpbar', title: `${ch.xp} XP` }, h('div', { style: `width:${pct}%` })),
      h('div', { class: 'stats' }, h('span', {}, 'PV ', h('b', {}, Math.round(ch.stats.maxHp))), h('span', {}, 'Att. ', h('b', {}, Math.round(ch.stats.attack))), h('span', {}, 'Déf. ', h('b', {}, Math.round(ch.stats.defense)))),
      h('ul', { class: 'skill-list' }, def.skills.map((s0) => resolveSkill(s0, ch.level)).map((s) => h('li', { title: s.desc }, `${s.icon} ${s.name} `, h('span', { class: 'pips' }, Array.from({ length: s.maxRank }, (_, i) => h('i', { class: i < ch.skillRanks[s.slot] ? 'on' : '' })))))),
      ch.skillPoints > 0 ? h('p', { class: 'gold points-badge' }, `${ch.skillPoints} point(s) de compétence à attribuer (onglet Personnage)`) : null,
    ));
  }
}

function renderHistory() {
  const tb = $('#history tbody');
  tb.innerHTML = '';
  if (!state.me.history.length) tb.append(h('tr', {}, h('td', { colspan: 5, class: 'hint' }, 'Aucune partie pour le moment.')));
  for (const g of state.me.history) {
    tb.append(h('tr', {},
      h('td', {}, new Date(g.endedAt).toLocaleString('fr-FR')),
      h('td', {}, state.data.classes[g.cls]?.name ?? '-'),
      h('td', {}, g.success ? 'Victoire' : 'Échec'),
      h('td', {}, `${g.roomsCleared}/4`),
      h('td', {}, g.score)));
  }
}

// ------------------------------------------------------------------ personnage et inventaire
function classSelect(sel, value) {
  sel.innerHTML = '';
  for (const [cls, def] of Object.entries(state.data.classes)) sel.append(h('option', { value: cls, selected: cls === value }, `${CLASS_ICON[cls]} ${def.name}`));
}
$('#char-class').addEventListener('change', () => renderCharacter());

function renderCharacter() {
  if (!state.me) return;
  const cls = $('#char-class').value;
  const ch = state.me.characters[cls];
  $('#char-stats').innerHTML = '';
  $('#char-stats').append(h('div', { class: 'stats' },
    h('span', {}, 'Titre ', h('b', {}, ch.title ?? classTitle(state.data.classes[cls], ch.level, state.data.rules))),
    h('span', {}, 'Niveau ', h('b', {}, ch.level)), h('span', {}, 'XP ', h('b', {}, ch.xp)),
    h('span', {}, 'PV ', h('b', {}, Math.round(ch.stats.maxHp))), h('span', {}, 'Att. ', h('b', {}, Math.round(ch.stats.attack))), h('span', {}, 'Déf. ', h('b', {}, Math.round(ch.stats.defense))),
    h('span', {}, 'Vitesse ', h('b', {}, ch.stats.speed))));
  const mods = modsList(ch.stats.mods);
  $('#char-stats').append(h('div', { class: 'mods' }, mods.length ? mods.map((m) => h('span', { class: 'mod' }, m)) : h('span', { class: 'hint' }, 'Aucun bonus passif : choisissez une voie (niveau 8), trouvez des reliques et des objets légendaires.')));
  const eq = $('#char-equipment');
  eq.innerHTML = '';
  for (const type of EQUIP_TYPES) {
    const id = ch.equipment[type];
    const it = id ? item(id) : null;
    eq.append(h('div', { class: 'eslot', title: it ? itemLabel(it) : '' },
      h('small', {}, `${TYPE_ICON[type] ?? ''} ${SLOT_NAME[type]}`),
      it ? h('div', { class: `r-${it.rarity} with-img` }, itemImg(it, 36), it.name) : h('div', { class: 'hint' }, 'Vide'),
      it ? affinityTag(it, cls) : null,
      it ? h('button', { class: 'link', onclick: () => doAction('POST', '/api/inventory/unequip', { cls, type }) }, 'Retirer') : null));
  }
  renderDon(cls, ch);
  renderBackpack();
  renderPaths(cls, ch);
  renderEnchant(cls, ch);
  renderMastery(cls, ch);
  renderSkins(cls, ch);
  renderSkillTree(cls, ch);
  renderInventory($('#inventory'), (idx) => { selectedSlot = idx; renderCharacter(); });
  const det = $('#item-detail');
  det.innerHTML = '';
  const slot = state.me.inventory[selectedSlot];
  if (slot) {
    const it = item(slot.itemId);
    det.append(h('div', { class: `r-${it.rarity} with-img` }, itemImg(it, 48), h('b', {}, it.name), ` — ${state.data.items.rarities[it.rarity].name}${it.class ? ` · ${state.data.classes[it.class].name}` : ''}`),
      h('div', { class: 'hint' }, itemLabel(it)),
      h('div', { class: 'row' },
        EQUIP_TYPES.includes(it.type) ? h('button', { class: 'primary', disabled: (it.minLevel ?? 1) > ch.level, title: (it.minLevel ?? 1) > ch.level ? `Niveau ${it.minLevel} requis` : '', onclick: () => doAction('POST', '/api/inventory/equip', { cls, slotIndex: selectedSlot }) }, `Équiper (${state.data.classes[cls].name})`) : null,
        EQUIP_TYPES.includes(it.type) ? affinityTag(it, cls) : null,
        h('button', { onclick: () => doAction('POST', '/api/merchant/sell', { slotIndex: selectedSlot, qty: 1 }) }, `Vendre (${sellValue(it)} or)`),
        h('button', { class: 'link', onclick: () => doAction('POST', '/api/inventory/discard', { slotIndex: selectedSlot, qty: slot.qty }) }, 'Jeter')));
  } else {
    det.append(h('p', { class: 'hint' }, 'Sélectionnez un objet.'));
  }
}

/** Don : passif unique, renforcé par la résonance ; relance avec une Pierre du destin. */
function renderDon(cls, ch) {
  const root = $('#char-don');
  if (!root) return;
  root.innerHTML = '';
  const stone = state.data.rules.dons?.rerollItem;
  const n = state.me.inventory.filter((s) => s.itemId === stone).reduce((a, s) => a + s.qty, 0);
  root.append(donCard(ch.don, h('div', { class: 'row' },
    h('button', {
      disabled: n < 1,
      title: n < 1 ? `Il faut une ${item(stone)?.name ?? 'Pierre du destin'} (butin rare des boss)` : 'Nouveau don au hasard (la résonance est conservée)',
      onclick: async () => {
        if (!window.confirm(`Relancer le don de ce personnage ? Une ${item(stone).name} sera consommée.`)) return;
        try {
          const r = await api('POST', '/api/character/don/reroll', { cls });
          toast(`Nouveau don : ${r.profile.characters[cls].don?.name ?? ''}`, 'ok');
          await refreshMe();
        } catch (err) { toast(err.message, 'err'); }
      },
    }, `✧ Relancer (${n} × ${item(stone)?.name ?? 'Pierre du destin'})`))));
}

/** Sac de donjon : nombre d'objets d'équipement rapportables par expédition ; amélioration payante. */
function renderBackpack() {
  const root = $('#char-backpack');
  if (!root) return;
  root.innerHTML = '';
  const B = state.me.backpack;
  if (!B) return;
  const inv = (id) => state.me.inventory.filter((s) => s.itemId === id).reduce((a, s) => a + s.qty, 0);
  const cost = B.next;
  const ok = cost && state.me.gold >= cost.gold && Object.entries(cost).every(([id, q]) => id === 'gold' || inv(id) >= q);
  root.append(h('div', { class: 'row wrap' },
    h('span', { class: 'tier-badge' }, `🎒 Niveau ${B.level}/${B.maxLevel} · ${B.capacity} objets par donjon`),
    cost ? h('span', { class: 'cost' }, Object.entries(cost).map(([id, q]) => (id === 'gold'
      ? h('span', { class: state.me.gold >= q ? '' : 'down' }, `${q} or`)
      : h('span', { class: inv(id) >= q ? '' : 'down' }, itemImg(id, 16), `${q} × ${item(id).name}`)))) : h('span', { class: 'gold' }, 'Sac au maximum'),
    cost ? h('button', { class: 'primary', disabled: !ok, onclick: () => doAction('POST', '/api/backpack/upgrade', {}) }, 'Agrandir le sac') : null),
  h('p', { class: 'hint' }, 'Pendant un donjon, seul l\'équipement qui tient dans le sac est rapporté ; un objet trouvé sac plein est perdu (abandonnez-en un depuis l\'inventaire de jeu).'));
}

/** Voies d'évolution : un choix à l'Éveil (niv. 8), un autre à l'Ascension (niv. 15). */
function renderPaths(cls, ch) {
  const def = state.data.classes[cls];
  const root = $('#char-paths');
  root.innerHTML = '';
  const levels = state.data.rules.progression.evolutionLevels;
  (def.paths ?? []).forEach((options, t) => {
    const unlocked = ch.level >= levels[t];
    const chosen = ch.paths?.[t];
    root.append(h('div', { class: `path-tier ${unlocked ? '' : 'locked'}` },
      h('small', {}, `${TIER_NAME[t + 1]} · niveau ${levels[t]}${unlocked ? '' : ' 🔒'}`),
      h('div', { class: 'path-options' }, options.map((o) => h('button', {
        class: `path-opt ${chosen === o.id ? 'sel' : ''}`,
        disabled: !unlocked || chosen === o.id,
        title: chosen && chosen !== o.id ? `Changer de voie coûte ${state.data.rules.mods?.respecCost ?? 300} or` : o.desc,
        onclick: () => doAction('POST', '/api/character/path', { cls, tier: t, path: o.id }),
      }, h('b', {}, o.name), h('span', {}, o.desc), h('em', {}, modsList(o.mods).join(' · ')),
      chosen === o.id ? h('small', { class: 'gold' }, 'Voie choisie') : chosen ? h('small', {}, `Changer (${state.data.rules.mods?.respecCost ?? 300} or)`) : unlocked ? h('small', { class: 'gold' }, 'Choisir (gratuit)') : null)))));
  });
}

/** Enchantement des 3 emplacements : chance, coût, bonus des paliers +5 / +10 / +15. */
function renderEnchant(cls, ch) {
  const root = $('#char-enchant');
  if (!root) return;
  root.innerHTML = '';
  const E = state.data.rules.enchant;
  if (!E) return;
  const inv = (id) => state.me.inventory.filter((s) => s.itemId === id).reduce((a, s) => a + s.qty, 0);
  for (const slot of EQUIP_TYPES) {
    if (!E.perLevel[slot]) continue;
    const lvl = ch.enchant?.[slot] ?? 0;
    const fails = ch.enchantFails?.[slot] ?? 0;
    const next = lvl + 1;
    const per = modsList(Object.fromEntries(Object.entries(E.perLevel[slot]).map(([k, v]) => [k, v * Math.max(1, lvl)])));
    const miles = Object.entries(E.milestones[slot]).map(([at, m]) => h('span', { class: `mod ${lvl >= Number(at) ? 'path' : 'off'}` }, `+${at} : ${modsList(m).join(', ')}`));
    let body;
    if (lvl >= E.max) body = h('p', { class: 'gold' }, 'Enchantement maximal !');
    else {
      const c = E.cost;
      const cost = { gold: Math.round(c.goldBase * next ** c.goldExponent), 'eclat-braise': Math.ceil(next * c.braisePerLevel) };
      if (next >= c.stoneFrom) cost['pierre-eveil'] = next - c.stoneFrom + 1;
      if (next >= c.uniqueShardFrom) cost['eclat-unique'] = next - c.uniqueShardFrom + 1;
      const chance = Math.min(1, (E.chance[next - 1] ?? 0) + (E.pityPerFail ?? 0) * fails);
      const ok = state.me.gold >= cost.gold && Object.entries(cost).every(([id, q]) => id === 'gold' || inv(id) >= q);
      body = h('div', {},
        h('div', { class: 'hint' }, `Vers +${next} : ${Math.round(chance * 100)} % de réussite${fails ? ` (dont +${Math.round(E.pityPerFail * fails * 100)} % après ${fails} échec${fails > 1 ? 's' : ''})` : ''}`),
        h('div', { class: 'cost' }, Object.entries(cost).map(([id, q]) => (id === 'gold'
          ? h('span', { class: state.me.gold >= q ? '' : 'down' }, `${q} or`)
          : h('span', { class: inv(id) >= q ? '' : 'down' }, itemImg(id, 16), `${q} × ${item(id).name}`)))),
        h('button', {
          class: 'primary', disabled: !ok,
          onclick: async () => {
            try {
              const r = await api('POST', '/api/character/enchant', { cls, slot });
              toast(r.success ? `Réussite : ${SLOT_NAME[slot]} +${r.to} !` : `Échec : l'enchantement reste à +${r.from} (chance augmentée)`, r.success ? 'ok' : 'err');
              await refreshMe();
            } catch (err) { toast(err.message, 'err'); }
          },
        }, `Enchanter (+${next})`));
    }
    root.append(h('div', { class: 'ench' },
      h('div', { class: 'row' }, h('b', {}, SLOT_NAME[slot]), h('span', { class: 'ench-lvl' }, `+${lvl}`)),
      h('div', { class: 'hint' }, lvl ? per.join(' · ') : modsList(E.perLevel[slot]).map((m) => `${m} par niveau`).join(' · ')),
      h('div', { class: 'mods' }, miles), body));
  }
}

/** Maîtrise : points gagnés au-delà du niveau 20, répartis dans des nœuds de bonus. */
function renderMastery(cls, ch) {
  const root = $('#char-mastery');
  if (!root) return;
  root.innerHTML = '';
  const M = state.data.rules.mastery;
  if (!M) return;
  const pts = ch.masteryPoints ?? 0;
  root.append(h('p', { class: 'hint full' }, ch.level <= M.fromLevel
    ? `Débloquée au niveau ${M.fromLevel + 1} (votre personnage est niveau ${ch.level}). Jusqu'au niveau ${state.data.rules.progression.maxLevel} : ${state.data.rules.progression.maxLevel - M.fromLevel} points à répartir.`
    : `${pts} point${pts > 1 ? 's' : ''} disponible${pts > 1 ? 's' : ''}.`,
  Object.keys(ch.mastery ?? {}).length ? h('button', { class: 'link', onclick: () => { if (window.confirm(`Réinitialiser la maîtrise pour ${M.resetCost} or ?`)) doAction('POST', '/api/character/mastery/reset', { cls }); } }, ` Réinitialiser (${M.resetCost} or)`) : null));
  for (const n of M.nodes) {
    const r = ch.mastery?.[n.id] ?? 0;
    root.append(h('button', {
      class: `mnode ${r ? 'on' : ''}`, disabled: pts <= 0 || r >= n.max,
      title: `${n.name} : ${modsList(n.mods).join(', ')} par rang`,
      onclick: () => doAction('POST', '/api/character/mastery', { cls, node: n.id }),
    }, h('b', {}, n.name), h('span', {}, modsList(Object.fromEntries(Object.entries(n.mods).map(([k, v]) => [k, v * Math.max(1, r)]))).join(', ')), h('small', {}, `${r} / ${n.max}`)));
  }
}

function renderSkins(cls, ch) {
  const root = $('#char-skins');
  root.innerHTML = '';
  for (const sk of state.data.classes[cls].skins) {
    const locked = ch.level < sk.level;
    const current = (ch.skin ?? DEFAULT_SKIN[cls]) === sk.id;
    root.append(h('button', {
      class: `skin ${current ? 'sel' : ''} ${locked ? 'locked' : ''}`,
      disabled: locked || current,
      title: locked ? `Débloqué au niveau ${sk.level}` : sk.name,
      onclick: () => doAction('POST', '/api/character/skin', { cls, skin: sk.id }),
    }, preview(cls, sk.id, { size: 64, walk: !locked }), h('span', {}, sk.name), locked ? h('small', {}, `🔒 niv. ${sk.level}`) : current ? h('small', { class: 'gold' }, 'Porté') : h('small', {}, 'Choisir')));
  }
}

function renderSkillTree(cls, ch) {
  const def = state.data.classes[cls];
  const ranks = ch.skillRanks;
  const pts = pointsAvailable(ranks, ch.level);
  $('#skill-points').textContent = pts ? `— ${pts} point(s) disponible(s)` : '';
  $('#btn-reset-skills').onclick = () => doAction('POST', '/api/character/skills/reset', { cls });
  const root = $('#char-skills');
  root.innerHTML = '';
  for (const base of def.skills) {
    const sk = resolveSkill(base, ch.level);
    const rank = ranks[sk.slot] ?? 0;
    const cap = maxRankAt(sk, ch.level);
    const can = canUpgrade(ranks, sk, ch.level);
    let why = '';
    if (!can && rank < sk.maxRank) {
      if (pts === 0) why = 'Aucun point disponible';
      else if (sk.slot === 'r') why = `Rang suivant au niveau ${state.data.rules.progression.ultimateLevels[rank] ?? '—'}`;
      else why = `Rang ${rank + 1} au niveau ${rank * 2 + 1}`;
    }
    root.append(h('div', { class: `skill-card ${sk.slot === 'r' ? 'ult' : ''} ${rank ? '' : 'unlearned'}` },
      h('div', { class: 'row' }, h('span', { class: 'big-icon' }, sk.icon), h('div', { class: 'grow' }, h('b', {}, sk.name), h('div', { class: 'hint' }, `${sk.slot === 'r' ? 'Ultime' : 'Sort'} ${sk.slot.toUpperCase()} · rang ${rank}/${sk.maxRank} (max. actuel ${cap})`))),
      h('div', { class: 'pips' }, Array.from({ length: sk.maxRank }, (_, i) => h('i', { class: i < rank ? 'on' : (i < cap ? 'avail' : '') }))),
      h('p', {}, sk.desc),
      h('div', { class: 'evo' }, [{ level: 1, name: base.name, icon: base.icon }, ...(base.evolutions ?? [])].map((e, i) => h('span', { class: `evo-step ${i === sk.tier ? 'cur' : ''} ${ch.level >= e.level ? 'done' : ''}`, title: e.desc ?? base.desc }, `${e.icon} ${e.name}`, h('small', {}, i ? `${TIER_NAME[i]} · niv. ${e.level}` : 'Base')))),
      h('p', { class: 'hint' }, rank ? `Actuel : ${skillDetails(sk, rank)}` : 'Non appris'),
      rank < sk.maxRank ? h('p', { class: 'hint' }, `Rang ${rank + 1} : ${skillDetails(sk, rank + 1)}`) : h('p', { class: 'gold' }, 'Rang maximal'),
      h('button', { class: 'primary', disabled: !can, title: why, onclick: () => doAction('POST', '/api/character/skill', { cls, slot: sk.slot }) }, can ? 'Améliorer (+1)' : (why || 'Maximum'))));
  }
}

function renderInventory(root, onPick) {
  root.innerHTML = '';
  const slots = state.me.inventorySlots;
  $('#inv-count').textContent = `${state.me.inventory.length}/${slots}`;
  for (let i = 0; i < slots; i++) {
    const s = state.me.inventory[i];
    if (!s) { root.append(h('div', { class: 'slot empty' })); continue; }
    const it = item(s.itemId);
    root.append(h('div', { class: `slot r-${it.rarity} ${selectedSlot === i ? 'sel' : ''}`, title: `${it.name} — ${itemLabel(it)}`, onclick: () => onPick(i) },
      itemImg(it, 40), h('span', { class: 'iname' }, it.name), s.qty > 1 ? h('span', { class: 'qty' }, s.qty) : null));
  }
}

async function doAction(method, path, body) {
  try {
    const r = await api(method, path, body);
    if (r.log) toast(r.log.kind === 'buy' ? `Acheté (−${-r.log.gold} or)` : `Vendu (+${r.log.gold} or)`, 'ok');
    if (!path.includes('/character/')) selectedSlot = null;
    await refreshMe();
  } catch (err) {
    toast(err.message, 'err');
  }
}

// ------------------------------------------------------------------ marchand
async function renderMerchant() {
  if (!state.me) return;
  const { stock, sellRatio } = await api('GET', '/api/merchant');
  $('#sell-ratio').textContent = `${Math.round(sellRatio * 100)} %`;
  const root = $('#merchant-stock');
  root.innerHTML = '';
  const groups = [['Consommables', (it) => it.type === 'consumable']];
  for (const [cls, def] of Object.entries(state.data.classes)) groups.push([`${CLASS_ICON[cls]} ${def.name}`, (it) => it.class === cls]);
  for (const [title, pred] of groups) {
    root.append(h('h4', {}, title));
    for (const s of stock) {
      const it = item(s.itemId);
      if (!pred(it)) continue;
      root.append(h('div', { class: 'line' },
        itemImg(it, 32),
        h('span', { class: `name r-${it.rarity}` }, `${it.name} `, h('small', {}, itemLabel(it))),
        h('span', { class: 'gold' }, `${s.price} or`),
        h('button', { disabled: state.me.gold < s.price, onclick: () => doAction('POST', '/api/merchant/buy', { itemId: it.id, qty: 1 }) }, 'Acheter')));
    }
  }
  const inv = $('#merchant-inventory');
  inv.innerHTML = '';
  if (!state.me.inventory.length) inv.append(h('p', { class: 'hint' }, 'Inventaire vide.'));
  state.me.inventory.forEach((s, i) => {
    const it = item(s.itemId);
    inv.append(h('div', { class: 'line' },
      itemImg(it, 28),
      h('span', { class: `name r-${it.rarity}` }, `${it.name}${s.qty > 1 ? ` ×${s.qty}` : ''}`),
      h('button', { onclick: () => doAction('POST', '/api/merchant/sell', { slotIndex: i, qty: 1 }) }, `Vendre ${sellValue(it)} or`)));
  });
}

// ------------------------------------------------------------------ forge (fusion)
let forgeSel = [];

function rarityName(r) { return state.data.items.rarities[r].name; }

function renderForge() {
  if (!state.me) return;
  const inv = state.me.inventory;
  const FUSE = state.data.rules.crafting.types ?? ['weapon', 'armor'];
  forgeSel = forgeSel.filter((i) => inv[i] && FUSE.includes(item(inv[i].itemId).type));
  const crafting = state.data.rules.crafting;
  const order = state.data.items.rarityOrder;
  // recettes
  const rec = $('#forge-recipes');
  rec.innerHTML = '';
  for (const [r, cost] of Object.entries(crafting.costs)) {
    const next = order[order.indexOf(r) + 1];
    rec.append(h('div', { class: 'recipe' },
      h('span', { class: `r-${r}` }, `${crafting.fuseCount} × ${rarityName(r)}`), ' → ', h('span', { class: `r-${next}` }, rarityName(next)),
      h('small', {}, ' · ', Object.entries(cost).map(([k, q]) => (k === 'gold' ? `${q} or` : `${q} × ${item(k).name}`)).join(' + '))));
  }
  // matériaux possédés
  const mats = $('#forge-materials');
  mats.innerHTML = '';
  for (const m of state.data.items.items.filter((i) => i.type === 'material')) {
    const q = inv.filter((s) => s.itemId === m.id).reduce((a, s) => a + s.qty, 0);
    mats.append(h('span', { class: `mat r-${m.rarity}`, title: m.desc }, itemImg(m, 28), `${m.name} × ${q}`));
  }
  // groupes fusionnables (suggestions)
  const groups = new Map();
  inv.forEach((s, i) => {
    const it = item(s.itemId);
    if (!FUSE.includes(it.type) || !crafting.costs[it.rarity]) return;
    const k = `${it.class}|${it.type}|${it.rarity}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  const sug = $('#forge-suggest');
  sug.innerHTML = '';
  const ready = [...groups.values()].filter((g) => g.length >= crafting.fuseCount);
  if (!ready.length) sug.append(h('p', { class: 'hint' }, `Aucun lot de ${crafting.fuseCount} objets identiques en classe, type et rareté pour l'instant.`));
  for (const g of ready) {
    const it = item(inv[g[0]].itemId);
    sug.append(h('button', { class: `suggest r-${it.rarity}`, onclick: () => { forgeSel = g.slice(0, crafting.fuseCount); renderForge(); } },
      itemImg(it, 24), `${g.length} × ${state.data.classes[it.class].name} · ${SLOT_NAME[it.type]?.toLowerCase() ?? it.type} ${rarityName(it.rarity).toLowerCase()}`));
  }
  // sélection dans l'inventaire
  const grid = $('#forge-inventory');
  grid.innerHTML = '';
  inv.forEach((s, i) => {
    const it = item(s.itemId);
    const ok = FUSE.includes(it.type);
    grid.append(h('div', {
      class: `slot r-${it.rarity} ${forgeSel.includes(i) ? 'sel' : ''} ${ok ? '' : 'disabled'}`, title: `${it.name} — ${itemLabel(it)}`,
      onclick: () => {
        if (!ok) return;
        if (forgeSel.includes(i)) forgeSel = forgeSel.filter((x) => x !== i);
        else if (forgeSel.length < crafting.fuseCount) forgeSel.push(i);
        renderForge();
      },
    }, itemImg(it, 36), h('span', { class: 'iname' }, it.name), s.qty > 1 ? h('span', { class: 'qty' }, s.qty) : null));
  });
  // aperçu du résultat
  const out = $('#forge-preview');
  out.innerHTML = '';
  const chosen = forgeSel.map((i) => item(inv[i].itemId));
  const slots = h('div', { class: 'forge-slots' }, Array.from({ length: crafting.fuseCount }, (_, k) => h('div', { class: `fslot ${chosen[k] ? `r-${chosen[k].rarity}` : ''}` }, chosen[k] ? itemImg(chosen[k], 48) : '?')));
  let result = null;
  let problem = chosen.length < crafting.fuseCount ? `Choisissez ${crafting.fuseCount - chosen.length} objet(s) de plus` : null;
  if (!problem) {
    const [a] = chosen;
    if (chosen.some((c) => c.class !== a.class || c.type !== a.type || c.rarity !== a.rarity)) problem = 'Même classe, même type et même rareté requis';
    else {
      const next = order[order.indexOf(a.rarity) + 1];
      result = state.data.items.items.find((x) => x.class === a.class && x.type === a.type && x.rarity === next);
      const cost = crafting.costs[a.rarity];
      const missing = [];
      if (state.me.gold < (cost.gold ?? 0)) missing.push(`${cost.gold} or`);
      for (const [k, q] of Object.entries(cost)) if (k !== 'gold' && inv.filter((x) => x.itemId === k).reduce((n, x) => n + x.qty, 0) < q) missing.push(`${q} × ${item(k).name}`);
      if (missing.length) problem = `Il manque : ${missing.join(', ')}`;
    }
  }
  out.append(slots, h('div', { class: 'forge-arrow' }, '⇒'),
    h('div', { class: `fslot big ${result ? `r-${result.rarity}` : ''}` }, result ? itemImg(result, 64) : '?'),
    h('div', { class: 'forge-info' },
      result ? h('div', { class: `r-${result.rarity}` }, h('b', {}, result.name), ` — ${rarityName(result.rarity)}`, h('div', { class: 'hint' }, itemLabel(result))) : null,
      problem ? h('p', { class: 'error' }, problem) : null,
      h('div', { class: 'row' },
        h('button', { class: 'primary', disabled: !!problem, onclick: doFuse }, 'Fusionner'),
        h('button', { class: 'link', onclick: () => { forgeSel = []; renderForge(); } }, 'Vider'))));
}

async function doFuse() {
  try {
    const r = await api('POST', '/api/craft/fuse', { slots: forgeSel });
    forgeSel = [];
    const it = item(r.log.itemId);
    toast(`Forgé : ${it.name} (${rarityName(it.rarity)}) !`, 'ok');
    await refreshMe();
    renderForge();
    const flash = $('#forge-preview');
    flash.classList.remove('forged');
    void flash.offsetWidth;
    flash.classList.add('forged');
  } catch (err) { toast(err.message, 'err'); }
}

// ------------------------------------------------------------------ classements
async function loadLeaderboards() {
  for (const type of ['global', 'weekly']) {
    const root = $(`#lb-${type}`);
    try {
      const lb = await api('GET', `/api/leaderboard/${type}`);
      root.innerHTML = '';
      const t = h('table', { class: 'table' }, h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Joueur'), h('th', {}, 'Meilleur score'))));
      const tb = h('tbody');
      for (const r of lb.top) tb.append(h('tr', { class: r.playerId === state.me.id ? 'me' : '' }, h('td', {}, r.rank), h('td', {}, r.pseudo), h('td', {}, r.score)));
      if (!lb.top.length) tb.append(h('tr', {}, h('td', { colspan: 3, class: 'hint' }, 'Aucun score pour le moment.')));
      t.append(tb);
      root.append(t, h('p', {}, lb.me ? `Votre rang : ${lb.me.rank} (${lb.me.score} points)` : 'Vous n\'êtes pas encore classé.'));
    } catch (err) {
      root.textContent = err.message;
    }
  }
}

// ------------------------------------------------------------------ compte
$('#delete-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (!window.confirm('Supprimer définitivement votre compte ?')) return;
  try {
    await api('DELETE', '/api/me', { password: f.get('password'), confirm: f.get('confirm') });
    logoutLocal('Compte supprimé.');
  } catch (err) {
    toast(err.message, 'err');
  }
});

// ------------------------------------------------------------------ administration
$('#admin-search').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = new FormData(e.target).get('q');
  const root = $('#admin-results');
  try {
    const { players } = await api('GET', `/api/admin/players?q=${encodeURIComponent(q)}`);
    root.innerHTML = '';
    if (!players.length) root.append(h('p', { class: 'error' }, 'Pseudo introuvable.'));
    for (const p of players) {
      root.append(h('div', { class: 'row', style: 'justify-content:space-between;border-bottom:1px solid var(--line);padding:6px 0' },
        h('span', {}, `${p.pseudo} ${p.role === 'admin' ? '(admin)' : ''} — meilleur score ${p.bestScore}`),
        h('button', { class: p.suspended ? '' : 'danger', disabled: p.id === state.me.id, onclick: async () => {
          try {
            const r = await api('POST', `/api/admin/players/${p.id}/suspend`, { suspended: !p.suspended });
            toast(`${r.pseudo} ${r.suspended ? `suspendu (${r.sessionsRevoked} session(s) révoquée(s))` : 'réactivé'}`, 'ok');
            $('#admin-search').requestSubmit();
          } catch (err) { toast(err.message, 'err'); }
        } }, p.suspended ? 'Réactiver' : 'Suspendre')));
    }
  } catch (err) {
    toast(err.message, 'err');
  }
});

async function loadBalance() {
  const { params, defaults } = await api('GET', '/api/admin/balance');
  const form = $('#admin-balance');
  form.innerHTML = '';
  for (const [k, v] of Object.entries(params)) {
    form.append(h('label', {}, `${k} (défaut ${defaults[k]})`, h('input', { name: k, type: 'number', step: '0.05', value: v })));
  }
  form.append(h('button', { class: 'primary', type: 'submit' }, 'Enregistrer'));
}
$('#admin-balance').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {};
  for (const [k, v] of new FormData(e.target)) body[k] = Number(v);
  try {
    await api('PUT', '/api/admin/balance', body);
    toast('Paramètres enregistrés : toutes les instances les rechargent.', 'ok');
  } catch (err) { toast(err.message, 'err'); }
});
$('#btn-rebuild').addEventListener('click', async () => {
  try {
    const r = await api('POST', '/api/admin/leaderboards/rebuild');
    toast(`Classements reconstruits (${r.global} joueurs, ${r.weekly} cette semaine)`, 'ok');
  } catch (err) { toast(err.message, 'err'); }
});

// ------------------------------------------------------------------ groupe et salon
$('#btn-create').addEventListener('click', async () => {
  try {
    const r = await emit('party:create', { cls: state.selectedClass });
    party = r.party;
    $('#lobby-chat').innerHTML = '';
    renderLobby();
  } catch (err) { toast(err.message, 'err'); }
});

$('#join-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = new FormData(e.target).get('code').trim().toUpperCase();
  try {
    const r = await emit('party:join', { code, cls: state.selectedClass });
    party = r.party;
    $('#lobby-chat').innerHTML = '';
    for (const m of r.history ?? []) addChat({ pseudo: m.pseudo, text: m.text });
    renderLobby();
  } catch (err) { toast(err.message, 'err'); }
});

$('#lobby-class').addEventListener('change', async (e) => {
  try { await emit('party:class', { cls: e.target.value }); state.selectedClass = e.target.value; localStorage.setItem('cls', e.target.value); }
  catch (err) { toast(err.message, 'err'); }
});
$('#btn-ready').addEventListener('click', async () => {
  const me = party?.members.find((m) => m.playerId === state.me.id);
  try { await emit('party:ready', { ready: !me?.ready }); } catch (err) { toast(err.message, 'err'); }
});
$('#btn-launch').addEventListener('click', async () => {
  $('#lobby-error').textContent = '';
  try { await emit('party:launch'); } catch (err) { $('#lobby-error').textContent = err.message; }
});
$('#btn-leave').addEventListener('click', leaveParty);
$('#btn-copy').addEventListener('click', () => navigator.clipboard?.writeText(party?.code ?? '').then(() => toast('Code copié', 'ok')));

async function leaveParty() {
  try { await emit('party:leave'); } catch (err) { toast(err.message, 'err'); }
  party = null;
  updatePlayTab();
  show('hub');
  refreshMe();
}

function renderLobby(switchScreen = true) {
  if (!party) return;
  if (switchScreen) show('lobby');
  $('#lobby-code').textContent = party.code;
  const ul = $('#lobby-members');
  ul.innerHTML = '';
  for (const m of party.members) {
    ul.append(h('li', {},
      m.playerId === state.me.id ? preview(m.cls, state.me.characters[m.cls]?.skin ?? DEFAULT_SKIN[m.cls], { size: 36 }) : h('span', { style: `color:${CLASS_COLOR[m.cls]}` }, CLASS_ICON[m.cls]),
      h('b', {}, m.pseudo), m.playerId === party.leaderId ? h('span', { class: 'gold' }, '★ chef') : null,
      h('span', { class: 'hint' }, state.data.classes[m.cls].name),
      h('span', { class: `ready ${m.ready ? 'yes' : ''}` }, m.ready ? 'Prêt' : 'En attente')));
  }
  const me = party.members.find((m) => m.playerId === state.me.id);
  if (me) $('#lobby-class').value = me.cls;
  $('#btn-ready').textContent = me?.ready ? 'Annuler « prêt »' : 'Je suis prêt';
  const leader = party.leaderId === state.me.id;
  renderTier(leader);
  renderDifficulty(leader);
  $('#btn-launch').hidden = !leader;
  $('#btn-launch').disabled = !party.members.every((m) => m.ready);
  renderTrade();
}

/** Échange d'objets entre deux membres du salon (offres, validation des deux côtés). */
function renderTrade() {
  const root = $('#lobby-trade');
  if (!root || !party || !state.me) return;
  root.innerHTML = '';
  const me = state.me.id;
  const name = (pid) => party.members.find((m) => m.playerId === pid)?.pseudo ?? '?';
  const others = party.members.filter((m) => m.playerId !== me);
  const act = async (ev, payload) => { try { await emit(ev, payload); } catch (err) { toast(err.message, 'err'); } };
  if (!trade) {
    if (!others.length) { root.append(h('p', { class: 'hint' }, 'Invitez un joueur dans le salon pour échanger.')); return; }
    root.append(h('div', { class: 'row wrap' }, others.map((m) => h('button', { onclick: () => act('trade:open', { with: m.playerId }) }, `⇄ Échanger avec ${m.pseudo}`))));
    return;
  }
  if (trade.a !== me && trade.b !== me) {
    root.append(h('p', { class: 'hint' }, `Échange en cours entre ${name(trade.a)} et ${name(trade.b)}…`));
    return;
  }
  const other = trade.a === me ? trade.b : trade.a;
  const mine = trade.offers[me] ?? { items: [], gold: 0 };
  const theirs = trade.offers[other] ?? { items: [], gold: 0 };
  const send = (items, gold) => act('trade:offer', { items, gold });
  const offerList = (o, editable) => h('div', { class: 'stock' },
    o.items.length ? o.items.map((e) => {
      const it = item(e.itemId);
      return h('div', { class: 'line' }, itemImg(it, 22), h('span', { class: `name r-${it.rarity}` }, `${it.name}${e.qty > 1 ? ` ×${e.qty}` : ''}`),
        editable ? h('button', { class: 'link', onclick: () => send(mine.items.filter((x) => x.itemId !== e.itemId), mine.gold) }, 'Retirer') : null);
    }) : h('p', { class: 'hint' }, 'Aucun objet'),
    h('div', { class: 'gold' }, `${o.gold ?? 0} or`));
  // inventaire : objets proposables (les uniques sont liés au compte)
  const counts = new Map();
  for (const sl of state.me.inventory) counts.set(sl.itemId, (counts.get(sl.itemId) ?? 0) + sl.qty);
  const offered = new Map(mine.items.map((e) => [e.itemId, e.qty]));
  const pick = h('div', { class: 'inventory small' });
  for (const [id, q] of counts) {
    const it = item(id);
    const left = q - (offered.get(id) ?? 0);
    pick.append(h('div', {
      class: `slot r-${it.rarity} ${it.unique || left <= 0 ? 'disabled' : ''}`,
      title: it.unique ? `${it.name} — lié au compte` : `${it.name} — cliquer pour proposer`,
      onclick: () => {
        if (it.unique || left <= 0 || mine.items.length >= 8 && !offered.has(id)) return;
        const items = offered.has(id) ? mine.items.map((e) => (e.itemId === id ? { ...e, qty: e.qty + 1 } : e)) : [...mine.items, { itemId: id, qty: 1 }];
        send(items, mine.gold);
      },
    }, itemImg(it, 28), left > 1 ? h('span', { class: 'qty' }, left) : null));
  }
  const goldIn = h('input', { type: 'number', min: 0, max: state.me.gold, value: mine.gold ?? 0, style: 'width:110px' });
  root.append(
    h('div', { class: 'trade-grid' },
      h('div', { class: `trade-side ${trade.ready[me] ? 'ready' : ''}` }, h('b', {}, `Vous donnez ${trade.ready[me] ? '✔' : ''}`), offerList(mine, true),
        h('div', { class: 'row' }, h('label', {}, 'Or ', goldIn), h('button', { onclick: () => send(mine.items, Math.max(0, Math.min(state.me.gold, Math.floor(Number(goldIn.value) || 0)))) }, 'Proposer'))),
      h('div', { class: `trade-side ${trade.ready[other] ? 'ready' : ''}` }, h('b', {}, `${name(other)} donne ${trade.ready[other] ? '✔' : ''}`), offerList(theirs, false))),
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: () => act('trade:ready', { ready: !trade.ready[me] }) }, trade.ready[me] ? 'Annuler ma validation' : 'Valider l\'échange'),
      h('button', { class: 'link', onclick: () => act('trade:cancel') }, 'Annuler l\'échange')),
    h('small', { class: 'hint' }, 'Cliquez sur un objet de votre inventaire pour l\'ajouter :'), pick);
}

/** Palier du donjon (progression longue) et nombre de salles selon la taille du groupe. */
function renderTier(leader) {
  const root = $('#lobby-tier');
  if (!root) return;
  root.innerHTML = '';
  const T = state.data.rules.tiers;
  const max = state.me.maxTier ?? 1;
  const cur = party.tier ?? 1;
  const n = party.members.length;
  const rooms = state.data.rules.dungeon.roomsByParty?.[n] ?? state.data.rules.dungeon.rooms;
  const rec = (t) => Math.min(state.data.rules.progression.maxLevel, Math.round(T.recommendedLevel.base + T.recommendedLevel.perTier * (t - 1)));
  const pct = (v) => `+${Math.round(v * 100)} %`;
  const sel = h('select', { disabled: !leader, onchange: async (e) => { try { await emit('party:tier', { tier: Number(e.target.value) }); } catch (err) { toast(err.message, 'err'); } } },
    Array.from({ length: Math.max(max, cur) }, (_, i) => h('option', { value: i + 1, selected: i + 1 === cur }, `Palier ${i + 1} (niveau conseillé ${rec(i + 1)})`)));
  root.append(
    h('div', { class: 'row' }, h('label', {}, 'Palier ', sel),
      h('span', { class: 'tier-badge' }, `${n} chasseur${n > 1 ? 's' : ''} : ${rooms} salles + boss`)),
    h('p', { class: 'hint' },
      `Palier ${cur} : PV des monstres ${pct(T.hpPerTier * (cur - 1))}, dégâts ${pct(T.attackPerTier * (cur - 1))}, XP et or ${pct(T.rewardPerTier * (cur - 1))}, butin ${pct(T.lootPerTier * (cur - 1))}. `,
      `Votre palier maximal : ${max} (battez le boss d'un palier pour débloquer le suivant ; le groupe est limité par son membre le moins avancé). `,
      n > 1 ? 'En groupe : donjon plus long, plus d\'élites, boss plus rares et meilleur butin.' : 'En solo : moins de salles, idéal pour farmer à son rythme.'));
}

function renderDifficulty(leader) {
  const root = $('#lobby-difficulty');
  root.innerHTML = '';
  const gates = state.data.rules.gates;
  const cur = party.difficulty ?? gates.default;
  root.classList.toggle('readonly', !leader);
  for (const [id, d] of Object.entries(gates.difficulties)) {
    const weights = Object.entries(d.weights).filter(([, w]) => w > 0);
    const total = weights.reduce((a, [, w]) => a + w, 0);
    const pct = (w) => Math.round((w / total) * 100);
    root.append(h('button', {
      class: `diff ${id === cur ? 'selected' : ''} d-${id}`,
      'aria-pressed': id === cur ? 'true' : 'false',
      title: leader ? `Choisir « ${d.name} »` : 'Seul le chef de groupe choisit la difficulté',
      onclick: async () => {
        if (!leader || id === cur) return;
        try { await emit('party:difficulty', { difficulty: id }); } catch (err) { toast(err.message, 'err'); }
      },
    },
    h('span', { class: 'diff-head' }, h('b', {}, d.name), id === cur ? h('span', { class: 'diff-cur' }, '✔ choisie') : null),
    h('small', {}, d.desc),
    // probabilité de chaque rang de portail : barre empilée + légende
    h('span', { class: 'odds-bar' }, weights.map(([r, w]) => h('i', { style: `width:${(w / total) * 100}%;background:${gateInfo(r).color}`, title: `${r} : ${pct(w)} %` }))),
    h('span', { class: 'odds-legend' }, weights.map(([r, w]) => h('span', { style: `--rc:${gateInfo(r).color}` }, h('i'), `${r} ${pct(w)}%`))),
    h('span', { class: 'diff-start' }, 'Premier portail : ', h('span', { class: 'rank-badge', style: `--rc:${gateInfo(d.start).color}` }, d.start))));
  }
  const note = $('#lobby-difficulty-note');
  if (note) note.textContent = leader ? 'Cliquez pour changer : les joueurs devront se remettre « prêts ».' : `Choisie par le chef de groupe : ${gates.difficulties[cur].name}.`;
}

function addChat(m) {
  for (const root of [$('#lobby-chat'), $('#game-chat-log')]) {
    root.append(h('div', { class: 'msg' }, h('b', {}, `${m.pseudo} : `), m.text));
    while (root.children.length > 80) root.firstChild.remove();
    root.scrollTop = root.scrollHeight;
  }
}

async function sendChat(text) {
  if (!text.trim()) return;
  try { await emit('chat:send', { text }); } catch (err) { toast(err.message, 'err'); }
}
$('#lobby-chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = e.target.elements.text;
  sendChat(input.value);
  input.value = '';
});

// ------------------------------------------------------------------ partie
function startGame(g) {
  game?.destroy();
  show('game');
  game = new Game({ canvas: $('#game-canvas'), socket, myId: state.me.id, data: state.data, info: g, me: state.me, onChat: sendChat });
  if (g.room) game.setRoom(g.roomIndex, g.room, g);
}

function endGame(r) {
  game?.finish(r);
  setTimeout(() => {
    game?.destroy();
    game = null;
    renderResults(r);
    show('results');
    refreshMe();
  }, 2500);
}

function renderResults(r) {
  const boss = r.boss ? state.data.enemies.bosses[r.boss] : null;
  $('#results-title').textContent = r.success ? `Victoire ! ${boss?.name ?? 'Le boss'} est vaincu` : (r.reason === 'abandon' ? 'Partie abandonnée' : 'Échec : le groupe est tombé');
  const diff = state.data.rules.gates.difficulties[r.difficulty]?.name ?? '';
  const sub = $('#results-sub');
  sub.innerHTML = '';
  const rooms = state.data.rules.dungeon.roomsByParty?.[r.partySize ?? r.players.length] ?? state.data.rules.dungeon.rooms;
  sub.append(`Palier ${r.tier ?? 1} · durée ${Math.floor(r.durationSeconds / 60)} min ${r.durationSeconds % 60} s · salles terminées : ${r.roomsCleared}/${rooms} · difficulté ${diff} · chemin `,
    ...(r.path ?? []).map((rk) => h('span', { class: 'rank-badge', style: `--rc:${gateInfo(rk).color}` }, rk)),
    ' · gains des salles terminées conservés.',
    r.success ? h('b', { class: 'gold' }, ` Palier ${(r.tier ?? 1) + 1} débloqué !`) : '');
  const tb = $('#results-table tbody');
  tb.innerHTML = '';
  for (const p of r.players) {
    tb.append(h('tr', { class: p.playerId === state.me.id ? 'me' : '' },
      h('td', {}, p.pseudo), h('td', {}, classTitle(state.data.classes[p.cls], p.levelAfter, state.data.rules)), h('td', {}, p.kills), h('td', {}, p.score),
      h('td', {}, p.xp), h('td', {}, p.gold),
      h('td', {}, p.levelAfter > p.levelBefore ? `${p.levelBefore} → ${p.levelAfter} ⬆` : p.levelAfter),
      h('td', {}, [...p.loot, ...(p.materials ?? [])].map(lootTag))));
  }
}

$('#opt-game-chat').addEventListener('change', (e) => setGameChat(e.target.checked));

$('#btn-results-back').addEventListener('click', () => { if (party) renderLobby(); else { show('hub'); } });
$('#btn-results-hub').addEventListener('click', leaveParty);

// ------------------------------------------------------------------ démarrage
if (state.token) enter().catch(() => logoutLocal());
else show('auth');
