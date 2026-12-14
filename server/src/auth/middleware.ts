import type { RequestHandler } from 'express';
import type { Role } from '@prisma/client';
import { HttpError } from '../http/errors.js';
import { SESSION_COOKIE, readSession, type SessionUser } from './session.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

/** Rejects requests without a valid login session (401), including sessions that were signed out. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const session = await readSession(req.cookies?.[SESSION_COOKIE]);
    if (!session) return next(new HttpError(401, 'Please sign in'));
    req.user = session.user;
    next();
  } catch (err) {
    next(err);
  }
};

/** Rejects signed-in users whose role is not in the list (403). */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Please sign in'));
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, 'Your role does not allow this action'));
    }
    next();
  };

/** The signed-in user. Use only in routes behind requireAuth. */
export function currentUser(req: Express.Request): SessionUser {
  if (!req.user) throw new HttpError(401, 'Please sign in');
  return req.user;
}
