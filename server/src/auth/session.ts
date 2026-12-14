import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config, isProduction } from '../config.js';
import { prisma } from '../db.js';

/** What we keep in the signed session cookie. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

/** A verified session token: the user plus the token's own id and expiry, used for sign-out. */
export interface VerifiedSession {
  user: SessionUser;
  sessionId: string;
  expiresAt: Date;
}

export const SESSION_COOKIE = 'ib_session';
const SESSION_HOURS = 12;

export function signSession(user: SessionUser): string {
  return jwt.sign({ sub: user.id, name: user.name, email: user.email, role: user.role }, config.SESSION_SECRET, {
    expiresIn: `${SESSION_HOURS}h`,
    jwtid: randomUUID(),
  });
}

/**
 * Checks the signature and expiry only. Returns null if the token is missing, expired, tampered with,
 * or older than session ids (those cannot be signed out, so they are refused).
 */
export function verifySession(token: string | undefined): VerifiedSession | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.SESSION_SECRET) as jwt.JwtPayload;
    if (!payload.jti || !payload.exp) return null;
    return {
      user: { id: payload.sub as string, name: payload.name, email: payload.email, role: payload.role },
      sessionId: payload.jti,
      expiresAt: new Date(payload.exp * 1000),
    };
  } catch {
    return null;
  }
}

/** Full check used on every request: valid token and not signed out. */
export async function readSession(token: string | undefined): Promise<VerifiedSession | null> {
  const session = verifySession(token);
  if (!session) return null;
  const revoked = await prisma.revokedSession.findUnique({ where: { id: session.sessionId }, select: { id: true } });
  return revoked ? null : session;
}

/** Signs a session out for good, so a copied cookie stops working. Also clears out expired entries. */
export async function revokeSession(session: VerifiedSession): Promise<void> {
  await prisma.$transaction([
    prisma.revokedSession.upsert({
      where: { id: session.sessionId },
      update: {},
      create: { id: session.sessionId, expiresAt: session.expiresAt },
    }),
    prisma.revokedSession.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
  ]);
}

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: isProduction && config.APP_URL.startsWith('https://'),
  maxAge: SESSION_HOURS * 60 * 60 * 1000,
  path: '/',
};
