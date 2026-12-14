import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config, isProduction } from '../config.js';

/** What we keep in the signed session cookie. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export const SESSION_COOKIE = 'ib_session';
const SESSION_HOURS = 12;

export function signSession(user: SessionUser): string {
  return jwt.sign({ sub: user.id, name: user.name, email: user.email, role: user.role }, config.SESSION_SECRET, {
    expiresIn: `${SESSION_HOURS}h`,
  });
}

/** Returns the user in a session token, or null if it is missing, expired or tampered with. */
export function verifySession(token: string | undefined): SessionUser | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.SESSION_SECRET) as jwt.JwtPayload;
    return { id: payload.sub as string, name: payload.name, email: payload.email, role: payload.role };
  } catch {
    return null;
  }
}

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: isProduction && config.APP_URL.startsWith('https://'),
  maxAge: SESSION_HOURS * 60 * 60 * 1000,
  path: '/',
};
