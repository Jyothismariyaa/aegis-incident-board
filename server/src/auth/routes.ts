import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../http/errors.js';
import { logger } from '../logger.js';
import { currentUser, requireAuth } from './middleware.js';
import { disconnectSession } from '../realtime/io.js';
import { SESSION_COOKIE, revokeSession, sessionCookieOptions, signSession, verifySession } from './session.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string({ error: 'Enter your email address' }).trim().toLowerCase().email('Enter a valid email address'),
  password: z.string({ error: 'Enter your password' }).min(1, 'Enter your password'),
});

// Slows down password guessing: 20 attempts per 15 minutes per address.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in a few minutes.' },
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !ok) {
    logger.warn({ email }, 'Failed sign-in');
    throw new HttpError(401, 'Email or password is incorrect');
  }
  const session = { id: user.id, name: user.name, email: user.email, role: user.role };
  res.cookie(SESSION_COOKIE, signSession(session), sessionCookieOptions);
  logger.info({ userId: user.id }, 'User signed in');
  res.json({ user: session });
});

// Signing out revokes this session on the server, so a copied cookie stops working too.
authRouter.post('/logout', async (req, res) => {
  const session = verifySession(req.cookies?.[SESSION_COOKIE]);
  if (session) {
    await revokeSession(session);
    disconnectSession(session.sessionId);
    logger.info({ userId: session.user.id }, 'User signed out');
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.status(204).end();
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: currentUser(req) });
});
