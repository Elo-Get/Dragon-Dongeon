// Appels REST + petites aides d'affichage.
import { itemIcon } from './itemIcons.js';
export const state = {
  token: sessionStorage.getItem('token'),
  me: null,
  data: null,
  selectedClass: localStorage.getItem('cls') || 'guerrier',
};

export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(state.token ? { authorization: `Bearer ${state.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.error || `Erreur ${res.status}`);
    err.code = json.code;
    err.status = res.status;
    throw err;
  }
  return json;
}

export function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  const root = document.getElementById('toasts');
  root.append(el);
  while (root.children.length > 5) root.firstChild.remove(); // pas plus de 5 notifications à la fois
  setTimeout(() => el.remove(), 4000);
}

export function $(sel, root = document) {
  return root.querySelector(sel);
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export const CLASS_ICON = { guerrier: '🛡️', mage: '🔮', archer: '🏹', assassin: '🗡️', necromancien: '💀' };
export const CLASS_COLOR = { guerrier: '#ff4d6d', mage: '#3ea6ff', archer: '#33d6a6', assassin: '#ff7aa2', necromancien: '#b26bff' };
export const TYPE_ICON = { weapon: '⚔️', armor: '🥋', relic: '💍', consumable: '🧪', material: '💎' };
export const SLOT_NAME = { weapon: 'Arme', armor: 'Armure', relic: 'Relique' };

/** Bonus passif lisible : « +12 % Attaque », « +1 Ombres invoquées ». */
export function modText(key, v) {
  const names = state.data?.rules?.mods?.names ?? {};
  const flat = state.data?.rules?.mods?.flat ?? [];
  const val = flat.includes(key) ? `+${v}` : `+${Math.round(v * 1000) / 10} %`;
  return `${val} ${names[key] ?? key}`;
}

export function modsList(mods) {
  return Object.entries(mods ?? {}).filter(([, v]) => v).map(([k, v]) => modText(k, v));
}

export function item(id) {
  return state.data.items.items.find((i) => i.id === id);
}

export function itemLabel(it) {
  const parts = [];
  if (it.bonus?.attaque) parts.push(`Att. +${it.bonus.attaque}`);
  if (it.bonus?.defense) parts.push(`Déf. +${it.bonus.defense}`);
  if (it.bonus?.pv) parts.push(`PV +${it.bonus.pv}`);
  if (it.effect?.kind === 'heal') parts.push(`Rend ${it.effect.ratio * 100} % des PV`);
  if (it.effect?.kind === 'attackBuff') parts.push(`Attaque +${it.effect.ratio * 100} % ${it.effect.duration} s`);
  if (it.type === 'material') parts.push(it.desc ?? 'Matériau de fusion');
  parts.push(...modsList(it.mods));
  if (it.type === 'relic') parts.push('Relique (toutes classes)');
  if ((it.minLevel ?? 1) > 1) parts.push(`Niveau ${it.minLevel} requis`);
  if (it.unique) parts.push('UNIQUE : un seul exemplaire par compte');
  if (it.desc && it.type !== 'material') parts.push(`« ${it.desc} »`);
  return parts.join(', ');
}

/** Image pixel art d'un objet. */
export function itemImg(id, size = 32) {
  const it = typeof id === 'string' ? item(id) : id;
  return h('img', { class: 'item-img', src: itemIcon(it), width: size, height: size, alt: it?.name ?? '', draggable: 'false' });
}

export function lootTag(id) {
  const it = item(id);
  return h('span', { class: `loot-tag r-${it.rarity}`, title: itemLabel(it) }, itemImg(it, 16), it.name);
}

export function sellValue(it) {
  return Math.floor(it.value * state.data.rules.economy.sellRatio);
}

// ---------- sorts à rangs (mêmes règles que src/game/skills.js, pour l'affichage)
export const SLOTS = ['q', 'w', 'e', 'r'];

export function skillValue(skill, key, rank) {
  const v = skill[key];
  if (!Array.isArray(v)) return v;
  return v[Math.min(v.length, Math.max(1, rank)) - 1];
}

export function maxRankAt(skill, level) {
  if (skill.slot === 'r') return Math.min(skill.maxRank, state.data.rules.progression.ultimateLevels.filter((l) => level >= l).length);
  return Math.min(skill.maxRank, Math.ceil(level / 2));
}

export function pointsAvailable(ranks, level) {
  return Math.max(0, level - SLOTS.reduce((s, k) => s + (ranks[k] ?? 0), 0));
}

export function canUpgrade(ranks, skill, level) {
  return pointsAvailable(ranks, level) > 0 && (ranks[skill.slot] ?? 0) < maxRankAt(skill, level);
}

/** Description d'un sort avec ses valeurs au rang donné (ou à tous les rangs). */
export function skillDetails(skill, rank) {
  const fmt = (key, unit = '', mul = 1) => {
    const v = skill[key];
    if (v === undefined) return null;
    if (!Array.isArray(v)) return `${Math.round(v * mul * 100) / 100}${unit}`;
    return rank ? `${Math.round(skillValue(skill, key, rank) * mul * 100) / 100}${unit}` : v.map((x) => Math.round(x * mul * 100) / 100).join(' / ') + unit;
  };
  const parts = [];
  if (skill.multiplier !== undefined) parts.push(`Puissance ×${fmt('multiplier')}`);
  if (skill.damageReduction !== undefined) parts.push(`Réduction ${fmt('damageReduction', ' %', 100)}`);
  if (skill.absorbRatio !== undefined) parts.push(`Bouclier ${fmt('absorbRatio', ' % PV', 100)}`);
  if (skill.stun !== undefined) parts.push(`Étourdit ${fmt('stun', ' s')}`);
  if (skill.slowDuration !== undefined) parts.push(`Ralentit ${fmt('slowDuration', ' s')}`);
  if (skill.hasteDuration !== undefined) parts.push(`Cadence +${Math.round(skill.haste * 100)} % ${fmt('hasteDuration', ' s')}`);
  if (skill.arrows !== undefined) parts.push(`${fmt('arrows')} flèches`);
  if (skill.type === 'summon' || skill.type === 'domain') parts.push(`${fmt('count')} ombre(s)`);
  if (skill.ambush !== undefined) parts.push(`Embuscade ×${fmt('ambush')}`);
  if (skill.fear !== undefined) parts.push(`Terreur ${fmt('fear', ' s')}`);
  if (skill.lifesteal !== undefined) parts.push(`Vol de vie ${Math.round(skill.lifesteal * 100)} %`);
  if (skill.targets !== undefined) parts.push(`${skill.targets} cibles`);
  if (skill.duration !== undefined && skill.type !== 'shield') parts.push(`Durée ${fmt('duration', ' s')}`);
  parts.push(`Recharge ${fmt('cooldown', ' s')}`);
  return parts.join(' · ');
}

// ---------- évolutions des sorts (mêmes règles que src/game/skills.js)
const SCALED = ['multiplier', 'damageReduction', 'absorbRatio'];
const CAPS = { damageReduction: 0.6, absorbRatio: 0.7 };
const scaleV = (v, f, cap) => (Array.isArray(v) ? v.map((x) => scaleV(x, f, cap)) : Math.min(cap ?? Infinity, Math.round(v * f * 1000) / 1000));

export function resolveSkill(skill, level) {
  let out = { ...skill, tier: 0, baseName: skill.name };
  for (const ev of skill.evolutions ?? []) {
    if (level < ev.level) break;
    out = { ...out, ...(ev.set ?? {}), name: ev.name ?? out.name, icon: ev.icon ?? out.icon, desc: ev.desc ?? out.desc, tier: out.tier + 1 };
    if (ev.power) for (const k of SCALED) if (out[k] !== undefined) out[k] = scaleV(out[k], ev.power, CAPS[k]);
    if (ev.cdr) out.cooldown = scaleV(out.cooldown, ev.cdr);
  }
  return out;
}

export const TIER_NAME = ['', 'Éveil', 'Ascension'];

/** Titre de classe selon le niveau (changement de classe aux niveaux d'évolution). */
export function classTitle(classDef, level, rules) {
  const tier = (rules?.progression?.evolutionLevels ?? [8, 15]).filter((l) => level >= l).length;
  const t = classDef.titles ?? [classDef.name];
  return t[Math.min(t.length - 1, tier)];
}

/** Couleur et nom d'un rang de portail (E à S). */
export function gateInfo(rank) {
  const g = state.data?.rules?.gates?.def?.[rank];
  return g ? { rank, name: g.name, color: g.color } : { rank: rank ?? '?', name: `Portail ${rank ?? '?'}`, color: '#9aa3c7' };
}
