import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { HttpError } from '../http/errors.js';
import { logger } from '../logger.js';
import { createIncident, getIncident } from '../incidents/service.js';
import { currentUser, requireAuth, requireRole } from '../auth/middleware.js';
import { findActiveToken, generateToken, hashToken, tokenFromRequest } from './tokens.js';

/**
 * Webhook intake for monitoring tools (SIEM, EDR, uptime checks).
 * POST /api/webhooks/alerts with a token; a valid alert becomes an incident on the live board.
 */
export const webhooksRouter = Router();

const SEVERITY_ALIASES: Record<string, 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4'> = {
  sev1: 'SEV1', critical: 'SEV1', p1: 'SEV1',
  sev2: 'SEV2', high: 'SEV2', p2: 'SEV2',
  sev3: 'SEV3', medium: 'SEV3', p3: 'SEV3',
  sev4: 'SEV4', low: 'SEV4', p4: 'SEV4', info: 'SEV4',
};

export const alertSchema = z.object({
  title: z.string().trim().min(3, 'title must be at least 3 characters').max(200, 'title must be at most 200 characters'),
  description: z.string().trim().max(5000).default(''),
  severity: z
    .string()
    .transform((s) => SEVERITY_ALIASES[s.trim().toLowerCase()])
    .refine((s) => s !== undefined, 'severity must be SEV1-SEV4, P1-P4 or critical, high, medium, low'),
  client: z.string().trim().min(1, 'client is required (the client name as shown in Aegis)'),
  affectedSystems: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  /** The alert id in the monitoring tool. The same id never creates two incidents. */
  alertId: z.string().trim().min(1).max(200).optional(),
});

const limiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many alerts from this address. Try again in a minute.' },
});

webhooksRouter.post('/alerts', limiter, async (req, res) => {
  const token = tokenFromRequest(req);
  if (!token) throw new HttpError(401, 'Missing webhook token. Send it as "Authorization: Bearer <token>".');
  const record = await findActiveToken(token);
  if (!record) {
    logger.warn({ ip: req.ip }, 'Webhook rejected: invalid or revoked token');
    throw new HttpError(401, 'The webhook token is not valid or has been revoked.');
  }

  const alert = alertSchema.parse(req.body);
  const client = await prisma.client.findFirst({ where: { name: { equals: alert.client, mode: 'insensitive' } } });
  if (!client) {
    throw new HttpError(422, `Unknown client "${alert.client}". Use a client name that exists in Aegis.`, [
      { field: 'client', message: 'No client with this name' },
    ]);
  }

  await prisma.webhookToken.update({ where: { id: record.id }, data: { lastUsedAt: new Date() } });

  if (alert.alertId) {
    const existing = await prisma.incident.findUnique({
      where: { clientId_externalId: { clientId: client.id, externalId: alert.alertId } },
      select: { id: true },
    });
    if (existing) {
      logger.info({ alertId: alert.alertId, incidentId: existing.id }, 'Duplicate alert ignored');
      res.status(200).json({ duplicate: true, incident: await getIncident(existing.id) });
      return;
    }
  }

  let incident;
  try {
    incident = await createIncident(
      {
        title: alert.title,
        description: alert.description,
        severity: alert.severity!,
        clientId: client.id,
        affectedSystems: [...new Set(alert.affectedSystems)],
        externalId: alert.alertId ?? null,
      },
      null,
      'WEBHOOK',
    );
  } catch (err) {
    // The same alert arrived twice at the same moment: the database kept one, so return that one.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && alert.alertId) {
      const existing = await prisma.incident.findUniqueOrThrow({
        where: { clientId_externalId: { clientId: client.id, externalId: alert.alertId } },
        select: { id: true },
      });
      res.status(200).json({ duplicate: true, incident: await getIncident(existing.id) });
      return;
    }
    throw err;
  }
  logger.info({ tokenName: record.name, key: incident.key }, 'Incident created from webhook');
  res.status(201).json({ duplicate: false, incident });
});

/* ---------- Token management (admins only) ---------- */

const tokenNameSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name must be at most 80 characters'),
});

/** Lists tokens without their secret values. */
webhooksRouter.get('/tokens', requireAuth, requireRole('ADMIN'), async (_req, res) => {
  const tokens = await prisma.webhookToken.findMany({
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true, revokedAt: true },
  });
  res.json({ tokens });
});

/** Creates a token. The plain value is in this response only; it cannot be shown again. */
webhooksRouter.post('/tokens', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const { name } = tokenNameSchema.parse(req.body);
  const token = generateToken();
  const record = await prisma.webhookToken.create({
    data: { name, tokenHash: hashToken(token) },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true, revokedAt: true },
  });
  logger.info({ tokenId: record.id, name, by: currentUser(req).id }, 'Webhook token created');
  res.status(201).json({ token: record, secret: token });
});

/** Revokes a token. Alerts sent with it are rejected from now on. */
webhooksRouter.delete('/tokens/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const id = String(req.params.id);
  const result = await prisma.webhookToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (result.count === 0) throw new HttpError(404, 'Token not found or already revoked');
  logger.info({ tokenId: id, by: currentUser(req).id }, 'Webhook token revoked');
  res.status(204).end();
});
