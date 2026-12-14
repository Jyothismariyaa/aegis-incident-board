import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { prisma } from '../db.js';

/** Lists the forms need: clients, people who can own incidents, and SLA policies. */
export const metaRouter = Router();
metaRouter.use(requireAuth);

metaRouter.get('/', async (_req, res) => {
  const [clients, users, slaPolicies] = await Promise.all([
    prisma.client.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.user.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, role: true } }),
    prisma.slaPolicy.findMany({ orderBy: { severity: 'asc' } }),
  ]);
  res.json({ clients, users, slaPolicies });
});
