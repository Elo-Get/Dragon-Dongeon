// Icônes d'objets en pixel art, générées une fois en Canvas (24 × 24) puis agrandies sans lissage.
// Chaque objet a sa forme (épée, hache, bâton, arc, armure, robe, potion, matériau…) et ses couleurs ;
// la rareté ajoute halo, gemmes et contour.

export const RARITY_COLOR = { commun: '#9aa3c7', rare: '#3ea6ff', epique: '#b26bff', legendaire: '#ffb02e', mythique: '#ff2e63', unique: '#ff8a1f' };

// forme par défaut selon la classe et le type (objets ajoutés sans icône dédiée)
const CLASS_SHAPE = {
  guerrier: { weapon: 'sword', armor: 'plate' }, mage: { weapon: 'staff', armor: 'robe' }, archer: { weapon: 'bow', armor: 'vest' },
  assassin: { weapon: 'daggers', armor: 'vest' }, necromancien: { weapon: 'tome', armor: 'robe' },
};
function fallbackIcon(item, rc) {
  const shape = CLASS_SHAPE[item.class]?.[item.type] ?? { relic: 'ring', material: 'shard', consumable: 'potion' }[item.type] ?? 'sword';
  return [shape, { blade: rc, hilt: '#333', gem: '#ffffff', wood: '#3a2a5a', orb: rc, string: '#ddd', metal: rc, trim: '#333', cloth: rc, leather: '#3a2f2a', cover: '#2a1f3a', page: '#eee', glyph: rc, band: rc, c1: rc, c2: '#ffffff', liquid: rc }];
}

// métal / bois / tissu / gemme par objet
const SPEC = {
  'epee-fer': ['sword', { blade: '#c9ced9', hilt: '#6b4a2e', gem: null }],
  'epee-acier': ['sword', { blade: '#e6ecff', hilt: '#2f4b8a', gem: '#3ea6ff' }],
  'epee-runique': ['sword', { blade: '#cdb8ff', hilt: '#3a2466', gem: '#b26bff', rune: '#e3d4ff' }],
  'lame-braises': ['sword', { blade: '#ffd27a', hilt: '#7a1d0f', gem: '#ff5a1f', flame: true }],
  'croc-dragon': ['fang', { blade: '#ffe9e9', hilt: '#5a0f24', gem: '#ff2e63', flame: true }],
  'baton-chene': ['staff', { wood: '#8a5a2b', orb: '#9aa3c7' }],
  'baton-cristal': ['staff', { wood: '#5b4a8a', orb: '#3ea6ff' }],
  'baton-arcanique': ['staff', { wood: '#3a2466', orb: '#b26bff', ring: '#e3d4ff' }],
  'sceptre-aldor': ['staff', { wood: '#d9a334', orb: '#ffb02e', ring: '#fff2b0' }],
  'baton-neant': ['staff', { wood: '#1b1030', orb: '#ff2e63', ring: '#b26bff', void: true }],
  'arc-court': ['bow', { wood: '#8a5a2b', string: '#ddd' }],
  'arc-long': ['bow', { wood: '#2f4b8a', string: '#cfe6ff', gem: '#3ea6ff' }],
  'arc-vents': ['bow', { wood: '#3a2466', string: '#e3d4ff', gem: '#b26bff' }],
  'arc-aube': ['bow', { wood: '#d9a334', string: '#fff2b0', gem: '#ffb02e' }],
  'arc-wyrm': ['bow', { wood: '#5a0f24', string: '#ff9ab3', gem: '#ff2e63', wing: true }],
  'cotte-mailles': ['plate', { metal: '#9aa3b5', trim: '#6b7385' }],
  'plastron-acier': ['plate', { metal: '#cfd8f0', trim: '#2f4b8a', gem: '#3ea6ff' }],
  'armure-runique': ['plate', { metal: '#a995e6', trim: '#3a2466', gem: '#b26bff' }],
  'armure-phenix': ['plate', { metal: '#ffcf70', trim: '#b8322a', gem: '#ff5a1f' }],
  'ecailles-dragon': ['plate', { metal: '#c2185b', trim: '#4a0820', gem: '#ffd1dc', scales: true }],
  'robe-lin': ['robe', { cloth: '#c9c2a8', trim: '#8a7a5a' }],
  'robe-brodee': ['robe', { cloth: '#2f5fb8', trim: '#9fd0ff' }],
  'robe-arcanique': ['robe', { cloth: '#5b2a99', trim: '#e3d4ff' }],
  'robe-cendres': ['robe', { cloth: '#8e1f17', trim: '#ffb02e' }],
  'robe-neant': ['robe', { cloth: '#150c26', trim: '#ff2e63', void: true }],
  'veste-cuir': ['vest', { leather: '#8a5a2b', trim: '#5b3a1c' }],
  'cuir-renforce': ['vest', { leather: '#6b4a2e', trim: '#3ea6ff' }],
  'cuir-ecailles': ['vest', { leather: '#3f6b5a', trim: '#b26bff' }],
  'manteau-chasseur': ['vest', { leather: '#2f5d2c', trim: '#ffb02e', hood: true }],
  'cape-wyrm': ['vest', { leather: '#4a0820', trim: '#ff2e63', hood: true, wing: true }],
  'dagues-fer': ['daggers', { blade: '#c9ced9', hilt: '#5b3a1c' }],
  'dagues-acier': ['daggers', { blade: '#e6ecff', hilt: '#2f4b8a', gem: '#3ea6ff' }],
  'lames-venin': ['daggers', { blade: '#b9ffcf', hilt: '#3a2466', gem: '#b26bff', drip: '#5fe08a' }],
  'crocs-nuit': ['daggers', { blade: '#ffd27a', hilt: '#1b1030', gem: '#ffb02e' }],
  'crocs-neant': ['daggers', { blade: '#ff9ab3', hilt: '#0b0820', gem: '#ff2e63', drip: '#b26bff' }],
  'tunique-sombre': ['vest', { leather: '#3a3f4c', trim: '#6b7385' }],
  'cuir-ombre': ['vest', { leather: '#2a2d36', trim: '#3ea6ff', hood: true }],
  'manteau-nuit': ['vest', { leather: '#1d1530', trim: '#b26bff', hood: true }],
  'voile-assassin': ['vest', { leather: '#14101f', trim: '#ffb02e', hood: true }],
  'suaire-eclipse': ['vest', { leather: '#0b0820', trim: '#ff2e63', hood: true, wing: true }],
  'grimoire-os': ['tome', { cover: '#5b4a3a', page: '#e8e0d0', glyph: '#9aa3c7' }],
  'grimoire-ames': ['tome', { cover: '#2f3f6b', page: '#e3ecff', glyph: '#3ea6ff' }],
  'faux-spectrale': ['scythe', { wood: '#2a1d3d', blade: '#cdb8ff', gem: '#b26bff' }],
  'sceptre-tombes': ['staff', { wood: '#3a3328', orb: '#ffb02e', ring: '#fff2b0' }],
  'relique-monarque': ['tome', { cover: '#0b0820', page: '#2a1257', glyph: '#ff2e63', crown: true }],
  'linceul': ['robe', { cloth: '#8f8a80', trim: '#5b564d' }],
  'robe-ossuaire': ['robe', { cloth: '#3b3346', trim: '#3ea6ff' }],
  'manteau-spectral': ['robe', { cloth: '#1f3340', trim: '#b26bff' }],
  'robe-liche': ['robe', { cloth: '#1a2a20', trim: '#ffb02e' }],
  'habit-monarque': ['robe', { cloth: '#0b0820', trim: '#ff2e63', void: true }],
  'potion-soin': ['potion', { liquid: '#ff3b5c' }],
  'elixir-force': ['flask', { liquid: '#ff8a1f' }],
  'anneau-cuivre': ['ring', { band: '#c07a3a', gem: '#e8b07a' }],
  'pendentif-chasseur': ['amulet', { chain: '#9aa3c7', gem: '#d9a334' }],
  'amulette-vigueur': ['amulet', { chain: '#cfd6dd', gem: '#ff3b5c' }],
  'bague-celerite': ['ring', { band: '#cfd6dd', gem: '#33d6a6' }],
  'talisman-loup': ['fang', { blade: '#f2e6d0', hilt: '#5b3a1c', gem: '#3ea6ff' }],
  'pierre-mana': ['gem', { c1: '#3ea6ff', c2: '#c6e6ff' }],
  'oeil-predateur': ['eye', { c1: '#ffb02e', c2: '#3a1a0a' }],
  'coeur-golem': ['heart', { c1: '#6b7385', c2: '#3ea6ff' }],
  'plume-phenix': ['feather', { c1: '#ff8a3d', c2: '#ffd27a' }],
  'sablier-fele': ['hourglass', { frame: '#d9a334', sand: '#b26bff' }],
  'couronne-chasseur': ['crown', { metal: '#ffd54f', gem: '#3ea6ff' }],
  'croc-roi-loup': ['fang', { blade: '#fff3c4', hilt: '#5a0f24', gem: '#ffb02e' }],
  'egide-runique': ['shield', { metal: '#a995e6', trim: '#ffb02e' }],
  'croc-serpent-roi': ['fang', { blade: '#b9ffcf', hilt: '#0b0820', gem: '#ff2e63' }],
  'coeur-monarque': ['heart', { c1: '#3d1a78', c2: '#b26bff' }],
  'cle-systeme': ['key', { metal: '#7cc4ff', gem: '#e3f2ff' }],
  'oeil-neant': ['eye', { c1: '#ff2e63', c2: '#0b0820' }],
  'eclat-braise': ['shard', { c1: '#ff8a3d', c2: '#ffd27a' }],
  'coeur-gardien': ['heart', { c1: '#ff2e63', c2: '#ffb02e' }],
};

const cache = new Map();

function px(g, x, y, w, h, c) {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), w, h);
}

function drawShape(g, shape, s) {
  switch (shape) {
    case 'sword':
    case 'fang': {
      // lame en diagonale, pixel par pixel
      for (let i = 0; i < 13; i++) {
        const w = shape === 'fang' ? (i < 4 ? 3 : 2) : 2;
        px(g, 6 + i, 15 - i - (shape === 'fang' && i > 8 ? 1 : 0), w, w, s.blade);
      }
      px(g, 7, 13, 1, 1, '#ffffff');
      px(g, 9, 11, 1, 1, '#ffffff');
      if (s.rune) for (let i = 2; i < 12; i += 3) px(g, 7 + i, 14 - i, 1, 1, s.rune);
      // garde, poignée, pommeau
      for (let i = 0; i < 6; i++) px(g, 3 + i, 13 + i - 3, 2, 2, s.hilt === '#6b4a2e' ? '#8a8f99' : s.hilt);
      for (let i = 0; i < 4; i++) px(g, 3 - i + 2, 17 + i, 2, 2, s.hilt);
      if (s.gem) px(g, 5, 15, 2, 2, s.gem);
      if (s.flame) { px(g, 18, 2, 2, 2, '#ffd27a'); px(g, 20, 4, 1, 1, '#ff5a1f'); px(g, 16, 1, 1, 1, '#ff5a1f'); }
      break;
    }
    case 'staff':
      for (let i = 0; i < 15; i++) px(g, 5 + i * 0.7, 20 - i, 2, 2, s.wood);
      if (s.ring) { px(g, 13, 7, 6, 1, s.ring); px(g, 13, 7, 1, 4, s.ring); px(g, 18, 7, 1, 4, s.ring); }
      px(g, 14, 2, 5, 5, s.orb);
      px(g, 13, 3, 7, 3, s.orb);
      px(g, 15, 1, 3, 7, s.orb);
      px(g, 15, 3, 2, 2, '#ffffff');
      if (s.void) { px(g, 16, 4, 2, 2, '#0b0820'); }
      break;
    case 'bow':
      for (let i = 0; i < 18; i++) {
        const x = 7 + Math.round(Math.sin((i / 17) * Math.PI) * 7);
        px(g, x, 3 + i, 2, 1, s.wood);
      }
      px(g, 7, 3, 1, 18, s.string);
      px(g, 8, 11, 11, 1, '#e9e2c9'); // flèche encochée
      px(g, 19, 10, 2, 3, '#cfd6dd');
      px(g, 6, 10, 2, 3, '#ff2e63');
      if (s.gem) px(g, 13, 11, 2, 2, s.gem);
      if (s.wing) { px(g, 15, 3, 3, 2, s.gem); px(g, 15, 19, 3, 2, s.gem); }
      break;
    case 'plate':
      px(g, 5, 5, 14, 14, s.metal);
      px(g, 3, 5, 4, 6, s.trim);
      px(g, 17, 5, 4, 6, s.trim);
      px(g, 9, 4, 6, 3, '#0b0820');
      px(g, 11, 7, 2, 11, s.trim);
      px(g, 5, 17, 14, 2, s.trim);
      px(g, 6, 6, 2, 6, '#ffffff55');
      if (s.scales) for (let y = 9; y < 16; y += 3) for (let x = 6; x < 18; x += 3) px(g, x, y, 2, 1, s.trim);
      if (s.gem) px(g, 11, 10, 2, 2, s.gem);
      break;
    case 'robe':
      px(g, 8, 3, 8, 4, s.cloth);
      px(g, 7, 7, 10, 6, s.cloth);
      px(g, 5, 13, 14, 8, s.cloth);
      px(g, 11, 4, 2, 17, s.trim);
      px(g, 5, 19, 14, 2, s.trim);
      px(g, 9, 3, 6, 1, s.trim);
      if (s.void) { px(g, 7, 14, 1, 1, '#ff2e63'); px(g, 15, 16, 1, 1, '#b26bff'); px(g, 9, 17, 1, 1, '#ffffff'); }
      break;
    case 'vest':
      if (s.hood) { px(g, 8, 2, 8, 4, s.leather); px(g, 7, 4, 10, 2, s.leather); }
      px(g, 6, 6, 12, 14, s.leather);
      px(g, 4, 6, 3, 8, s.leather);
      px(g, 17, 6, 3, 8, s.leather);
      px(g, 11, 6, 2, 14, s.trim);
      px(g, 6, 13, 12, 2, s.trim);
      if (s.wing) { px(g, 2, 8, 2, 6, s.trim); px(g, 20, 8, 2, 6, s.trim); }
      break;
    case 'daggers':
      for (const [ox, oy, dir] of [[3, 19, 1], [13, 19, -1]]) {
        for (let i = 0; i < 9; i++) px(g, ox + (dir > 0 ? i : 8 - i) * 0.9, oy - 6 - i, 2, 1, s.blade);
        px(g, ox + (dir > 0 ? 0 : 6), oy - 6, 3, 2, s.hilt);
        px(g, ox + (dir > 0 ? -1 : 7), oy - 4, 2, 3, s.hilt);
      }
      if (s.gem) { px(g, 4, 13, 2, 2, s.gem); px(g, 18, 13, 2, 2, s.gem); }
      if (s.drip) { px(g, 11, 4, 1, 2, s.drip); px(g, 12, 7, 1, 1, s.drip); }
      break;
    case 'tome':
      px(g, 4, 5, 16, 15, s.cover);
      px(g, 6, 6, 12, 12, s.page);
      px(g, 11, 5, 2, 15, s.cover);
      px(g, 8, 9, 2, 2, s.glyph);
      px(g, 14, 9, 2, 2, s.glyph);
      px(g, 8, 13, 8, 1, s.glyph);
      if (s.crown) { px(g, 7, 1, 10, 2, '#ffb02e'); px(g, 7, 0, 1, 1, '#ffb02e'); px(g, 11, 0, 2, 1, '#ffb02e'); px(g, 16, 0, 1, 1, '#ffb02e'); }
      break;
    case 'scythe':
      for (let i = 0; i < 17; i++) px(g, 6 + i * 0.5, 21 - i, 2, 1, s.wood);
      for (let i = 0; i < 10; i++) px(g, 14 - i, 4 + Math.round(Math.sin((i / 9) * Math.PI) * 3) - (i > 6 ? i - 6 : 0), 2, 2, s.blade);
      if (s.gem) px(g, 13, 6, 2, 2, s.gem);
      break;
    case 'potion':
    case 'flask':
      px(g, 10, 3, 4, 3, '#c9b48a');
      px(g, 9, 6, 6, 2, '#cfe6ff');
      if (shape === 'potion') { px(g, 6, 8, 12, 12, '#cfe6ff'); px(g, 7, 11, 10, 8, s.liquid); }
      else { px(g, 8, 8, 8, 4, '#cfe6ff'); px(g, 6, 12, 12, 8, '#cfe6ff'); px(g, 7, 13, 10, 6, s.liquid); }
      px(g, 8, 12, 2, 3, '#ffffffaa');
      break;
    case 'shard':
      px(g, 10, 3, 4, 3, s.c2);
      px(g, 8, 6, 8, 8, s.c1);
      px(g, 10, 14, 4, 4, s.c1);
      px(g, 11, 18, 2, 3, s.c1);
      px(g, 10, 7, 2, 5, s.c2);
      break;
    case 'heart':
      px(g, 5, 6, 6, 6, s.c1);
      px(g, 13, 6, 6, 6, s.c1);
      px(g, 5, 10, 14, 4, s.c1);
      px(g, 7, 14, 10, 3, s.c1);
      px(g, 9, 17, 6, 2, s.c1);
      px(g, 11, 19, 2, 2, s.c1);
      px(g, 7, 8, 3, 3, s.c2);
      px(g, 11, 11, 2, 2, '#ffffff');
      break;
    case 'ring':
      for (let a = 0; a < 16; a++) {
        const x = 12 + Math.cos((a / 16) * Math.PI * 2) * 5;
        const y = 14 + Math.sin((a / 16) * Math.PI * 2) * 4;
        px(g, x, y, 2, 2, s.band);
      }
      px(g, 9, 5, 6, 5, s.gem);
      px(g, 10, 6, 2, 2, '#ffffff');
      break;
    case 'amulet':
      for (let i = 0; i < 7; i++) { px(g, 5 + i, 3 + i, 1, 1, s.chain); px(g, 18 - i, 3 + i, 1, 1, s.chain); }
      px(g, 8, 10, 8, 9, '#3a2a1a');
      px(g, 9, 11, 6, 7, s.gem);
      px(g, 10, 12, 2, 2, '#ffffff');
      break;
    case 'gem':
      px(g, 9, 4, 6, 3, s.c2);
      px(g, 6, 7, 12, 6, s.c1);
      px(g, 8, 13, 8, 3, s.c1);
      px(g, 10, 16, 4, 3, s.c1);
      px(g, 8, 8, 3, 3, '#ffffff');
      break;
    case 'eye':
      px(g, 4, 10, 16, 5, '#f2ecff');
      px(g, 6, 8, 12, 9, '#f2ecff');
      px(g, 9, 9, 6, 7, s.c1);
      px(g, 11, 10, 2, 5, s.c2);
      px(g, 3, 12, 2, 1, s.c2); px(g, 19, 12, 2, 1, s.c2);
      break;
    case 'feather':
      for (let i = 0; i < 14; i++) px(g, 6 + i * 0.8, 19 - i, 1, 1, '#7a4a1a');
      for (let i = 2; i < 14; i++) { px(g, 7 + i * 0.8 - 3, 18 - i, 3, 1, s.c1); px(g, 7 + i * 0.8, 17 - i, 3, 1, s.c2); }
      break;
    case 'hourglass':
      px(g, 6, 3, 12, 2, s.frame); px(g, 6, 19, 12, 2, s.frame);
      px(g, 8, 5, 8, 3, '#ffffff55'); px(g, 9, 8, 6, 3, s.sand); px(g, 11, 11, 2, 2, s.sand);
      px(g, 9, 13, 6, 2, '#ffffff55'); px(g, 8, 15, 8, 4, s.sand);
      px(g, 14, 9, 1, 6, '#00000088');
      break;
    case 'crown':
      px(g, 4, 14, 16, 5, s.metal);
      px(g, 4, 8, 3, 6, s.metal); px(g, 10, 6, 4, 8, s.metal); px(g, 17, 8, 3, 6, s.metal);
      px(g, 11, 15, 2, 2, s.gem); px(g, 6, 16, 2, 2, s.gem); px(g, 16, 16, 2, 2, s.gem);
      break;
    case 'shield':
      px(g, 5, 4, 14, 10, s.metal);
      px(g, 7, 14, 10, 3, s.metal); px(g, 9, 17, 6, 2, s.metal); px(g, 11, 19, 2, 2, s.metal);
      px(g, 11, 5, 2, 13, s.trim); px(g, 6, 8, 12, 2, s.trim);
      break;
    case 'key':
      px(g, 4, 5, 7, 7, s.metal); px(g, 6, 7, 3, 3, '#0b0820');
      for (let i = 0; i < 10; i++) px(g, 10 + i, 10 + i * 0.4, 2, 2, s.metal);
      px(g, 16, 14, 2, 4, s.metal); px(g, 19, 15, 2, 3, s.metal);
      px(g, 6, 7, 1, 1, s.gem);
      break;
    default:
      px(g, 6, 6, 12, 12, '#888');
  }
}

/** URL d'image (data:) de l'icône d'un objet ; mise en cache. */
export function itemIcon(item) {
  if (!item) return '';
  if (cache.has(item.id)) return cache.get(item.id);
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 24;
  const g = c.getContext('2d');
  const rc = RARITY_COLOR[item.rarity] ?? '#9aa3c7';
  // fond : halo de rareté
  const grd = g.createRadialGradient(12, 12, 1, 12, 12, 13);
  grd.addColorStop(0, `${rc}55`);
  grd.addColorStop(1, '#00000000');
  g.fillStyle = grd;
  g.fillRect(0, 0, 24, 24);
  // icône : définie dans items.json (« icon »), sinon dans SPEC, sinon forme de la classe aux couleurs de la rareté
  const [shape, spec] = item.icon ?? SPEC[item.id] ?? fallbackIcon(item, rc);
  // objet dessiné à part, puis ombre portée noire (décalage d'un pixel) et objet par-dessus
  const art = document.createElement('canvas');
  art.width = 24;
  art.height = 24;
  const a = art.getContext('2d');
  drawShape(a, shape, spec);
  const sh = document.createElement('canvas');
  sh.width = 24;
  sh.height = 24;
  const s2 = sh.getContext('2d');
  s2.drawImage(art, 0, 0);
  s2.globalCompositeOperation = 'source-in';
  s2.fillStyle = '#000000';
  s2.fillRect(0, 0, 24, 24);
  g.globalAlpha = 0.5;
  g.drawImage(sh, 1, 1);
  g.globalAlpha = 1;
  g.drawImage(art, 0, 0);
  // étincelles des raretés supérieures
  if (item.rarity === 'unique') { // cadre doré des objets uniques
    g.strokeStyle = '#ff8a1f';
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, 23, 23);
  }
  if (item.rarity === 'legendaire' || item.rarity === 'mythique' || item.rarity === 'unique') {
    px(g, 2, 3, 1, 1, '#ffffff');
    px(g, 21, 18, 1, 1, rc);
    px(g, 20, 2, 1, 1, rc);
  }
  const url = c.toDataURL();
  cache.set(item.id, url);
  return url;
}
