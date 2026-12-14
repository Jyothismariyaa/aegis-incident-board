import type { Prisma } from '@prisma/client';
import type { SessionUser } from '../auth/session.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../http/errors.js';
import { logger } from '../logger.js';
import { notify } from '../notifications/service.js';
import { computeDueDates } from '../sla/sla.js';
import { broadcastIncident, getIncident, type IncidentDto } from './service.js';
import type { UpdateIncidentInput } from './schemas.js';

/**
 * Changes made from the incident page: assigning, editing, notes and attachments.
 * Every change is written to the timeline with who did it and when, and is pushed
 * live to everyone on the board and on the incident page.
 */

const canManage = (user: SessionUser) => user.role === 'LEAD' || user.role === 'ADMIN';

async function findOrThrow(id: string) {
  const incident = await prisma.incident.findUnique({ where: { id } });
  if (!incident) throw notFound('Incident');
  return incident;
}

/** Sets or clears the owner. Leads and admins can assign anyone; responders can only take an incident themselves. */
export async function assignIncident(id: string, ownerId: string | null, actor: SessionUser): Promise<IncidentDto> {
  const current = await findOrThrow(id);
  if (!canManage(actor) && ownerId !== actor.id) {
    throw new HttpError(403, 'Responders can only assign incidents to themselves. Ask a team lead to assign someone else.');
  }
  if (current.ownerId === ownerId) return getIncident(id);

  const [from, to] = await Promise.all([
    current.ownerId ? prisma.user.findUnique({ where: { id: current.ownerId }, select: { id: true, name: true } }) : null,
    ownerId ? prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, name: true } }) : null,
  ]);
  if (ownerId && !to) throw new HttpError(400, 'The chosen owner does not exist', [{ field: 'ownerId', message: 'Choose an owner' }]);

  await prisma.$transaction([
    prisma.incident.update({ where: { id }, data: { ownerId } }),
    prisma.incidentEvent.create({ data: { incidentId: id, type: 'ASSIGNED', actorId: actor.id, data: { from, to } } }),
  ]);
  logger.info({ incidentId: id, ownerId, actorId: actor.id }, 'Incident assigned');

  const dto = await getIncident(id);
  broadcastIncident('incident:updated', dto);
  if (to && to.id !== actor.id) {
    await notify({
      userIds: [to.id],
      incident: dto,
      type: 'ASSIGNED',
      message: `${actor.name} assigned ${dto.key} (${dto.severity}, ${dto.client.name}) to you: ${dto.title}`,
    });
  }
  return dto;
}

const TEXT_FIELDS = ['title', 'description', 'summary', 'rootCause', 'lessonsLearned'] as const;
const FIELD_LABEL: Record<string, string> = {
  title: 'title', description: 'description', affectedSystems: 'affected systems',
  summary: 'summary', rootCause: 'root cause', lessonsLearned: 'lessons learned',
};

/** Edits details and the post-incident review. Changing severity recalculates the SLA deadlines. */
export async function updateIncident(id: string, input: UpdateIncidentInput, actor: SessionUser): Promise<IncidentDto> {
  const current = await findOrThrow(id);
  const data: Prisma.IncidentUpdateInput = {};
  const events: Prisma.IncidentEventCreateManyInput[] = [];
  const now = new Date();

  for (const field of TEXT_FIELDS) {
    const value = input[field];
    if (value !== undefined && value !== current[field]) {
      data[field] = value;
      // Short values are kept in the timeline; long texts only record that they changed.
      const short = field === 'title';
      events.push({
        incidentId: id, type: 'FIELD_UPDATED', actorId: actor.id, createdAt: now,
        data: short ? { field: FIELD_LABEL[field], from: current[field], to: value } : { field: FIELD_LABEL[field] },
      });
    }
  }

  if (input.affectedSystems && input.affectedSystems.join('\n') !== current.affectedSystems.join('\n')) {
    data.affectedSystems = input.affectedSystems;
    events.push({
      incidentId: id, type: 'FIELD_UPDATED', actorId: actor.id, createdAt: now,
      data: { field: FIELD_LABEL.affectedSystems, from: current.affectedSystems.join(', '), to: input.affectedSystems.join(', ') },
    });
  }

  if (input.severity && input.severity !== current.severity) {
    if (!canManage(actor)) throw new HttpError(403, 'Only team leads and admins can change the severity.');
    if (current.status === 'RESOLVED') throw new HttpError(409, 'Reopen the incident before changing its severity.');
    const policy = await prisma.slaPolicy.findUnique({ where: { severity: input.severity } });
    if (!policy) throw new HttpError(500, `No SLA policy is set for ${input.severity}.`);
    Object.assign(data, { severity: input.severity, ...computeDueDates(current.createdAt, policy) });
    // Clocks that are still running start over under the new policy; the sweeper re-checks them at once.
    if (!current.acknowledgedAt) Object.assign(data, { ackWarnedAt: null, ackBreachedAt: null });
    Object.assign(data, { resolveWarnedAt: null, resolveBreachedAt: null });
    events.push({ incidentId: id, type: 'SEVERITY_CHANGED', actorId: actor.id, createdAt: now, data: { from: current.severity, to: input.severity } });
  }

  if (events.length === 0) return getIncident(id);
  await prisma.$transaction([prisma.incident.update({ where: { id }, data }), prisma.incidentEvent.createMany({ data: events })]);
  logger.info({ incidentId: id, fields: Object.keys(data), actorId: actor.id }, 'Incident updated');

  const dto = await getIncident(id);
  broadcastIncident('incident:updated', dto);
  return dto;
}

/** Marks the incident as changed so every open screen refreshes its timeline. */
async function touch(id: string) {
  await prisma.incident.update({ where: { id }, data: { updatedAt: new Date() } });
  broadcastIncident('incident:updated', await getIncident(id));
}

export async function addNote(id: string, body: string, actor: SessionUser) {
  await findOrThrow(id);
  const event = await prisma.incidentEvent.create({ data: { incidentId: id, type: 'NOTE', actorId: actor.id, data: { body } } });
  logger.info({ incidentId: id, eventId: event.id, actorId: actor.id }, 'Note added');
  await touch(id);
  return event;
}

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  filename: string;
}

export async function addAttachment(id: string, file: UploadedFile, caption: string, actor: SessionUser) {
  await findOrThrow(id);
  const event = await prisma.incidentEvent.create({
    data: {
      incidentId: id,
      type: 'ATTACHMENT',
      actorId: actor.id,
      data: caption ? { caption } : {},
      attachment: {
        create: { originalName: file.originalname, mimeType: file.mimetype, sizeBytes: file.size, storedName: file.filename },
      },
    },
  });
  logger.info({ incidentId: id, file: file.originalname, bytes: file.size, actorId: actor.id }, 'Attachment added');
  await touch(id);
  return event;
}

/** The full timeline, oldest first, with who did each step and any attached file. */
export async function listEvents(id: string) {
  await findOrThrow(id);
  const events = await prisma.incidentEvent.findMany({
    where: { incidentId: id },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      actor: { select: { id: true, name: true } },
      attachment: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
    },
  });
  return events;
}
