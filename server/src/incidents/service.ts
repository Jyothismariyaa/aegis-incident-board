import type { IncidentSource, IncidentStatus, Prisma, Severity } from '@prisma/client';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../http/errors.js';
import { logger } from '../logger.js';
import { emitTo } from '../realtime/io.js';
import { notify } from '../notifications/service.js';
import { computeDueDates, slaStatus } from '../sla/sla.js';
import type { CreateIncidentInput } from './schemas.js';

/** Who made a change: a signed-in user, or null for the system / a webhook. */
export type Actor = { id: string; name: string } | null;

const incidentInclude = {
  client: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true, email: true } },
} satisfies Prisma.IncidentInclude;

type IncidentWithRelations = Prisma.IncidentGetPayload<{ include: typeof incidentInclude }>;

async function warnPercentBySeverity(): Promise<Record<Severity, number>> {
  const policies = await prisma.slaPolicy.findMany();
  const map = { SEV1: 75, SEV2: 75, SEV3: 75, SEV4: 75 } as Record<Severity, number>;
  for (const p of policies) map[p.severity] = p.warnPercent;
  return map;
}

/** Human-friendly incident number, for example INC-0042. */
export const incidentKey = (n: number) => `INC-${String(n).padStart(4, '0')}`;

/** Shape sent to the browser: the stored incident plus its current SLA state. */
export function toDto(incident: IncidentWithRelations, warnPercent: number, now = new Date()) {
  return {
    ...incident,
    key: incidentKey(incident.number),
    sla: slaStatus(incident, now, warnPercent),
  };
}
export type IncidentDto = ReturnType<typeof toDto>;

async function loadDto(id: string): Promise<IncidentDto> {
  const incident = await prisma.incident.findUnique({ where: { id }, include: incidentInclude });
  if (!incident) throw notFound('Incident');
  const warn = await warnPercentBySeverity();
  return toDto(incident, warn[incident.severity]);
}

/** Tells everyone on the board, and everyone viewing this incident, that it changed. */
export function broadcastIncident(event: 'incident:created' | 'incident:updated', dto: IncidentDto) {
  emitTo('board', event, dto);
  emitTo(`incident:${dto.id}`, event, dto);
}

export async function listIncidents(filters: { clientId?: string; severity?: Severity; ownerId?: string }) {
  const [incidents, warn] = await Promise.all([
    prisma.incident.findMany({
      where: filters,
      include: incidentInclude,
      orderBy: [{ severity: 'asc' }, { createdAt: 'desc' }],
    }),
    warnPercentBySeverity(),
  ]);
  const now = new Date();
  return incidents.map((i) => toDto(i, warn[i.severity], now));
}

export const getIncident = loadDto;

export async function createIncident(
  input: CreateIncidentInput & { externalId?: string | null },
  actor: Actor,
  source: IncidentSource = 'MANUAL',
): Promise<IncidentDto> {
  const [policy, client, owner] = await Promise.all([
    prisma.slaPolicy.findUnique({ where: { severity: input.severity } }),
    prisma.client.findUnique({ where: { id: input.clientId } }),
    input.ownerId ? prisma.user.findUnique({ where: { id: input.ownerId } }) : null,
  ]);
  if (!policy) throw new HttpError(500, `No SLA policy is set for ${input.severity}. Ask an admin to add one.`);
  if (!client) throw new HttpError(400, 'The chosen client does not exist', [{ field: 'clientId', message: 'Choose a client' }]);
  if (input.ownerId && !owner) throw new HttpError(400, 'The chosen owner does not exist', [{ field: 'ownerId', message: 'Choose an owner' }]);

  const createdAt = new Date();
  const due = computeDueDates(createdAt, policy);

  const incident = await prisma.$transaction(async (tx) => {
    const created = await tx.incident.create({
      data: {
        title: input.title,
        description: input.description,
        severity: input.severity,
        affectedSystems: input.affectedSystems,
        clientId: client.id,
        ownerId: owner?.id ?? null,
        createdById: actor?.id ?? null,
        source,
        externalId: input.externalId ?? null,
        createdAt,
        ...due,
      },
    });
    await tx.incidentEvent.create({
      data: {
        incidentId: created.id,
        type: 'CREATED',
        actorId: actor?.id ?? null,
        createdAt,
        data: { source, severity: input.severity, title: input.title },
      },
    });
    if (owner) {
      await tx.incidentEvent.create({
        data: {
          incidentId: created.id,
          type: 'ASSIGNED',
          actorId: actor?.id ?? null,
          createdAt,
          data: { from: null, to: { id: owner.id, name: owner.name } },
        },
      });
    }
    return created;
  });

  logger.info({ incidentId: incident.id, number: incident.number, source, severity: incident.severity }, 'Incident created');
  const dto = await loadDto(incident.id);
  broadcastIncident('incident:created', dto);
  if (owner && owner.id !== actor?.id) {
    await notify({
      userIds: [owner.id],
      incident: dto,
      type: 'ASSIGNED',
      message: ` assigned new incident ${dto.key} (${dto.severity}, ${dto.client.name}) to you: ${dto.title}`,
    });
  }
  return dto;
}

export async function changeStatus(id: string, status: IncidentStatus, actor: Actor): Promise<IncidentDto> {
  const current = await prisma.incident.findUnique({ where: { id } });
  if (!current) throw notFound('Incident');
  if (current.status === status) return loadDto(id);

  const now = new Date();
  const data: Prisma.IncidentUpdateInput = { status };
  // Leaving OPEN for the first time stops the acknowledge clock.
  if (status !== 'OPEN' && !current.acknowledgedAt) data.acknowledgedAt = now;
  // Resolving stops the resolve clock; reopening starts it again.
  if (status === 'RESOLVED') data.resolvedAt = now;
  if (current.status === 'RESOLVED' && status !== 'RESOLVED') data.resolvedAt = null;

  await prisma.$transaction([
    prisma.incident.update({ where: { id }, data }),
    prisma.incidentEvent.create({
      data: { incidentId: id, type: 'STATUS_CHANGED', actorId: actor?.id ?? null, createdAt: now, data: { from: current.status, to: status } },
    }),
  ]);

  logger.info({ incidentId: id, from: current.status, to: status, actorId: actor?.id }, 'Incident status changed');
  const dto = await loadDto(id);
  broadcastIncident('incident:updated', dto);
  return dto;
}
