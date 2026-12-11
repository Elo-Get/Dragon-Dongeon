// Touches configurables : 2 raccourcis par action (clavier ou souris), enregistrés dans le navigateur.
// Les codes sont physiques (KeyW = Z en AZERTY) ; l'étiquette affichée suit la disposition du clavier.
import { h, toast } from './api.js';

export const ACTIONS = [
  { id: 'up', label: 'Avancer', group: 'Déplacement', def: ['KeyW', 'ArrowUp'] },
  { id: 'down', label: 'Reculer', group: 'Déplacement', def: ['KeyS', 'ArrowDown'] },
  { id: 'left', label: 'Gauche', group: 'Déplacement', def: ['KeyA', 'ArrowLeft'] },
  { id: 'right', label: 'Droite', group: 'Déplacement', def: ['KeyD', 'ArrowRight'] },
  { id: 'attack', label: 'Attaque de base (maintenir)', group: 'Combat', def: ['Mouse0', 'Space'] },
  { id: 'spell1', label: 'Sort 1', group: 'Combat', def: ['Digit1', 'KeyQ'] },
  { id: 'spell2', label: 'Sort 2', group: 'Combat', def: ['Digit2', 'KeyE'] },
  { id: 'spell3', label: 'Sort 3', group: 'Combat', def: ['Digit3', 'KeyR'] },
  { id: 'spell4', label: 'Sort 4 (ultime)', group: 'Combat', def: ['Digit4', 'KeyF'] },
  { id: 'weaponSkill', label: 'Compétence d\'arme (arme d\'une autre classe)', group: 'Combat', def: ['KeyT', 'Digit7'] },
  { id: 'levelUp', label: 'Améliorer (maintenir + touche du sort)', group: 'Combat', def: ['ControlLeft', 'ControlRight'] },
  { id: 'potion', label: 'Potion de soin', group: 'Objets', def: ['Digit5', 'KeyC'] },
  { id: 'elixir', label: 'Élixir de force', group: 'Objets', def: ['Digit6', 'KeyV'] },
  { id: 'inventory', label: 'Inventaire / équipement', group: 'Interface', def: ['KeyI', null] },
  { id: 'scoreboard', label: 'Tableau des scores (maintenir)', group: 'Interface', def: ['Tab', null] },
  { id: 'chat', label: 'Chat (si activé dans les options)', group: 'Interface', def: ['Enter', null] },
  { id: 'minimap', label: 'Minimap (afficher / masquer)', group: 'Interface', def: ['KeyN', null] }, // N : même place en AZERTY et QWERTY
];

const STORAGE = 'dragon-dongeon.keybinds.v2';
const RESERVED = new Set(['Escape']); // Échap ouvre toujours le menu
let layout = null;

// étiquettes selon la disposition réelle du clavier (navigateurs qui le permettent)
navigator.keyboard?.getLayoutMap?.().then((m) => { layout = m; }).catch(() => {});

export function loadBinds() {
  const out = {};
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORAGE) || '{}'); } catch { saved = {}; }
  for (const a of ACTIONS) {
    const v = saved[a.id];
    out[a.id] = Array.isArray(v) && v.length === 2 ? v.slice(0, 2) : a.def.slice();
  }
  return out;
}

export function saveBinds(b) {
  localStorage.setItem(STORAGE, JSON.stringify(b));
  window.dispatchEvent(new CustomEvent('keybinds-changed'));
}

export function resetBinds() {
  localStorage.removeItem(STORAGE);
  window.dispatchEvent(new CustomEvent('keybinds-changed'));
  return loadBinds();
}

const NAMES = {
  Space: 'Espace', Enter: 'Entrée', Tab: 'Tab', Backspace: 'Retour', ShiftLeft: 'Maj g.', ShiftRight: 'Maj d.',
  ControlLeft: 'Ctrl g.', ControlRight: 'Ctrl d.', AltLeft: 'Alt', AltRight: 'Alt Gr', MetaLeft: 'Cmd', MetaRight: 'Cmd',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', CapsLock: 'Verr. maj',
  Mouse0: 'Clic gauche', Mouse1: 'Clic molette', Mouse2: 'Clic droit', Mouse3: 'Souris 4', Mouse4: 'Souris 5',
};

export function keyLabel(code) {
  if (!code) return '—';
  if (NAMES[code]) return NAMES[code];
  // rangée des chiffres : on affiche le chiffre (en AZERTY la touche produit « & », « é »… sans Maj)
  if (code.startsWith('Digit')) return code.slice(5);
  const fromLayout = layout?.get(code);
  if (fromLayout) return fromLayout.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Pavé ${code.slice(6)}`;
  return code;
}

/** Étiquette courte (HUD) : premier raccourci défini. */
export function shortLabel(binds, action) {
  const c = binds[action]?.find(Boolean);
  if (!c) return '';
  const l = keyLabel(c);
  return c.startsWith('Mouse') ? l.replace('Clic ', 'C. ') : l;
}

/** Index inversé code → actions. */
export function actionMap(binds) {
  const m = new Map();
  for (const [id, codes] of Object.entries(binds)) {
    for (const c of codes) if (c) { if (!m.has(c)) m.set(c, []); m.get(c).push(id); }
  }
  return m;
}

/**
 * Éditeur de touches. Clic sur une case, puis appui sur une touche ou un bouton de souris.
 * Échap annule, Retour arrière efface. Une touche déjà prise est retirée de l'autre action.
 */
export function renderKeybindEditor(root) {
  let binds = loadBinds();
  let capture = null; // { id, idx, el }

  const stopCapture = () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('mousedown', onMouse, true);
    capture = null;
  };
  const assign = (code) => {
    const { id, idx } = capture;
    stopCapture();
    if (code && RESERVED.has(code)) { toast('Échap est réservée au menu', 'err'); draw(); return; }
    if (code) {
      for (const [other, codes] of Object.entries(binds)) {
        codes.forEach((c, i) => {
          if (c === code && !(other === id && i === idx)) {
            codes[i] = null;
            toast(`${keyLabel(code)} retirée de « ${ACTIONS.find((a) => a.id === other).label} »`);
          }
        });
      }
    }
    binds[id][idx] = code;
    saveBinds(binds);
    draw();
  };
  function onKey(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') { stopCapture(); draw(); return; }
    if (e.code === 'Backspace' || e.code === 'Delete') { assign(null); return; }
    assign(e.code);
  }
  function onMouse(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.button === 2) window.addEventListener('contextmenu', (ev) => ev.preventDefault(), { once: true, capture: true });
    assign(`Mouse${e.button}`);
  }

  function draw() {
    root.innerHTML = '';
    let group = null;
    const table = h('table', { class: 'table keybinds' });
    const tb = h('tbody');
    for (const a of ACTIONS) {
      if (a.group !== group) {
        group = a.group;
        tb.append(h('tr', { class: 'group' }, h('th', { colspan: 3 }, group)));
      }
      const cells = binds[a.id].map((code, idx) => {
        const btn = h('button', { class: `bind ${code ? '' : 'empty'}`, type: 'button', title: 'Cliquer puis appuyer sur une touche (Retour arrière : effacer, Échap : annuler)' }, keyLabel(code));
        btn.addEventListener('click', () => {
          if (capture) stopCapture();
          draw();
          const fresh = root.querySelector(`[data-k="${a.id}:${idx}"]`);
          fresh.classList.add('capturing');
          fresh.textContent = 'Appuyez…';
          capture = { id: a.id, idx };
          window.addEventListener('keydown', onKey, true);
          // écouté après le clic d'ouverture : le prochain bouton de souris est capturé
          setTimeout(() => { if (capture) window.addEventListener('mousedown', onMouse, true); }, 0);
        });
        btn.dataset.k = `${a.id}:${idx}`;
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
        return h('td', {}, btn);
      });
      tb.append(h('tr', {}, h('td', {}, a.label), ...cells));
    }
    table.append(h('thead', {}, h('tr', {}, h('th', {}, 'Action'), h('th', {}, 'Touche 1'), h('th', {}, 'Touche 2'))), tb);
    root.append(table,
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: () => { binds = resetBinds(); draw(); toast('Touches par défaut restaurées', 'ok'); } }, 'Touches par défaut'),
        h('span', { class: 'hint' }, 'Échap ouvre le menu en partie. Les touches sont enregistrées dans ce navigateur.')));
  }
  draw();
  return { destroy: stopCapture };
}

// ---------- chat en partie : désactivé par défaut
const CHAT_KEY = 'dragon-dongeon.gameChat';
export function gameChatEnabled() {
  return localStorage.getItem(CHAT_KEY) === '1';
}
export function setGameChat(on) {
  localStorage.setItem(CHAT_KEY, on ? '1' : '0');
  window.dispatchEvent(new CustomEvent('game-chat-changed'));
}
