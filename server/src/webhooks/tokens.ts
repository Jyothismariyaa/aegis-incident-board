import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../db.js';

/** Tokens are stored only as a SHA-256 hash; the plain value is shown once when created. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** A new random token, prefixed so it is easy to recognise in a config file. */
export function generateToken(): string {
  return `aeg_${randomBytes(24).toString('base64url')}`;
}

/** Reads the token from "Authorization: Bearer <token>" or the "X-Webhook-Token" header. */
export function tokenFromRequest(req: Request): string | null {
  const auth = req.get('authorization');
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim() || null;
  return req.get('x-webhook-token')?.trim() || null;
}

/** Returns the active token record, or null when the token is unknown or revoked. */
export async function findActiveToken(token: string) {
  // Looking up by hash means the plain token never touches the database,
  // and a guess cannot be checked one character at a time.
  const record = await prisma.webhookToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!record || record.revokedAt) return null;
  return record;
}
