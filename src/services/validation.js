// Validation de toutes les entrées REST et Socket.IO : schéma, taille, type (ENF-12).
import { z } from 'zod';
import { GameError } from '../game/errors.js';
import { getGameData } from '../game/gameData.js';

const GAME = getGameData();
const CLS = z.enum(Object.keys(GAME.classes));
const DIFFICULTY = z.enum(Object.keys(GAME.rules.gates.difficulties));

const finite = z.number().finite();

export const schemas = {
  register: z.object({
    pseudo: z.string().regex(/^[A-Za-z0-9_-]{3,16}$/, 'Pseudo : 3 à 16 caractères (lettres, chiffres, _ ou -)'),
    password: z.string().min(8, 'Mot de passe : 8 caractères minimum').max(72),
  }).strict(),
  login: z.object({ pseudo: z.string().min(1).max(16), password: z.string().min(1).max(72) }).strict(),
  deleteAccount: z.object({ password: z.string().min(1).max(72), confirm: z.literal('SUPPRIMER') }).strict(),
  equip: z.object({ cls: CLS, slotIndex: z.number().int().min(0).max(29) }).strict(),
  unequip: z.object({ cls: CLS, type: z.enum(['weapon', 'armor', 'relic']) }).strict(),
  path: z.object({ cls: CLS, tier: z.union([z.literal(0), z.literal(1)]), path: z.string().regex(/^[A-Za-z0-9-]{1,30}$/) }).strict(),
  discard: z.object({ slotIndex: z.number().int().min(0).max(29), qty: z.number().int().min(1).max(10).default(1) }).strict(),
  buy: z.object({ itemId: z.string().min(1).max(40), qty: z.number().int().min(1).max(10).default(1) }).strict(),
  sell: z.object({ slotIndex: z.number().int().min(0).max(29), qty: z.number().int().min(1).max(10).default(1) }).strict(),
  fuse: z.object({ slots: z.array(z.number().int().min(0).max(29)).length(3) }).strict(),
  skillUpgrade: z.object({ cls: CLS, slot: z.enum(['q', 'w', 'e', 'r']) }).strict(),
  skillReset: z.object({ cls: CLS }).strict(),
  skin: z.object({ cls: CLS, skin: z.string().regex(/^[a-z0-9-]{1,30}$/) }).strict(),
  leaderboardType: z.enum(['global', 'weekly']),
  adminSearch: z.object({ q: z.string().min(1).max(16) }),
  adminSuspend: z.object({ suspended: z.boolean() }).strict(),
  balance: z.object({
    multiplicateurDegats: finite.min(0.1).max(10),
    multiplicateurXP: finite.min(0).max(10),
    multiplicateurButinRare: finite.min(0).max(10),
    multiplicateurPVEnnemis: finite.min(0.1).max(10),
    pvEnnemisParJoueurSupp: finite.min(0).max(5),
    soinEntreSalles: finite.min(0).max(1),
  }).partial().strict(),

  // ---- Socket.IO ----
  partyCreate: z.object({ cls: CLS.optional() }).strict(),
  partyJoin: z.object({ code: z.string().regex(/^[A-Z0-9]{6}$/), cls: CLS.optional() }).strict(),
  partyClass: z.object({ cls: CLS }).strict(),
  partyReady: z.object({ ready: z.boolean() }).strict(),
  partyDifficulty: z.object({ difficulty: DIFFICULTY }).strict(),
  partyTier: z.object({ tier: z.number().int().min(1).max(100) }).strict(),
  enchant: z.object({ cls: CLS, slot: z.enum(['weapon', 'armor', 'relic']) }).strict(),
  mastery: z.object({ cls: CLS, node: z.string().regex(/^[A-Za-z0-9-]{1,30}$/) }).strict(),
  masteryReset: z.object({ cls: CLS }).strict(),
  chat: z.object({ text: z.string().trim().min(1).max(200) }).strict(),
  input: z.object({
    seq: z.number().int().nonnegative().optional(),
    move: z.object({ x: finite.min(-1.001).max(1.001), y: finite.min(-1.001).max(1.001) }).strict().optional(),
    aim: z.object({ x: finite.min(-2).max(60), y: finite.min(-2).max(45) }).strict().optional(),
    attack: z.boolean().optional(),
    skill: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
    use: z.enum(['potion-soin', 'elixir-force']).optional(),
    upgrade: z.enum(['q', 'w', 'e', 'r']).optional(),
    equip: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
    path: z.object({ t: z.union([z.literal(0), z.literal(1)]), id: z.string().regex(/^[A-Za-z0-9-]{1,30}$/) }).strict().optional(),
  }).strict(),
};

export function parse(schema, value) {
  const r = schema.safeParse(value ?? {});
  if (!r.success) {
    const msg = r.error.issues.map((i) => i.message).join(' ; ');
    throw new GameError('VALIDATION', msg || 'Entrée invalide', 400);
  }
  return r.data;
}

/**
 * Contrôle anti-triche des intentions de jeu : schéma strict + vecteur de déplacement de norme ≤ 1.
 * Le serveur applique lui-même la vitesse (4 cases/s) : un client ne peut pas aller plus vite.
 */
export function validateInput(raw) {
  const r = schemas.input.safeParse(raw);
  if (!r.success) return { ok: false, reason: 'schema' };
  const input = r.data;
  if (input.move && Math.hypot(input.move.x, input.move.y) > 1.001) return { ok: false, reason: 'speed' };
  return { ok: true, input };
}
