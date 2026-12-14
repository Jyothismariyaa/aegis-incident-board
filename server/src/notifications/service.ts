import nodemailer from 'nodemailer';
import type { NotificationType } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { logger } from '../logger.js';
import { emitTo } from '../realtime/io.js';

/**
 * Notifications reach people two ways: in the app (bell menu, live over the socket)
 * and by email through the SMTP server in .env (Mailpit when running locally).
 * Email is sent in the background: a mail problem is logged but never blocks the action.
 */

const transport = nodemailer.createTransport({
  host: config.SMTP_HOST,
  port: config.SMTP_PORT,
  secure: false,
  ignoreTLS: config.SMTP_PORT === 1025, // the local mail catcher has no TLS
});

export interface NotifyInput {
  userIds: string[];
  incident: { id: string; key: string; title: string };
  type: NotificationType;
  message: string;
}

const SUBJECT_PREFIX: Record<NotificationType, string> = {
  ASSIGNED: 'Assigned to you',
  SLA_WARNING: 'SLA warning',
  SLA_BREACH: 'SLA breached',
};

export function incidentUrl(id: string) {
  return `${config.APP_URL.replace(/\/$/, '')}/incidents/${id}`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Saves one notification per person, pushes it live, then emails them. */
export async function notify({ userIds, incident, type, message }: NotifyInput) {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;

  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true } });
  for (const user of users) {
    const n = await prisma.notification.create({ data: { userId: user.id, incidentId: incident.id, type, message } });
    emitTo(`user:${user.id}`, 'notification', {
      id: n.id, type, message, incidentId: incident.id, key: incident.key, readAt: null, createdAt: n.createdAt.toISOString(),
    });
  }
  void sendEmails(users, incident, type, message);
}

async function sendEmails(
  users: { name: string; email: string }[],
  incident: NotifyInput['incident'],
  type: NotificationType,
  message: string,
) {
  const link = incidentUrl(incident.id);
  for (const user of users) {
    try {
      await transport.sendMail({
        from: config.MAIL_FROM,
        to: `${user.name} <${user.email}>`,
        subject: `[${incident.key}] ${SUBJECT_PREFIX[type]}: ${incident.title}`,
        text: `Hello ${user.name},\n\n${message}\n\nOpen the incident: ${link}\n\nAegis`,
        html: `<p>Hello ${escapeHtml(user.name)},</p><p>${escapeHtml(message)}</p><p><a href="${link}">Open ${incident.key} in Aegis</a></p>`,
      });
      logger.info({ to: user.email, key: incident.key, type }, 'Notification email sent');
    } catch (err) {
      logger.warn({ err, to: user.email, key: incident.key }, 'Notification email could not be sent; the in-app notification was still saved');
    }
  }
}

/** True when the SMTP server answers. Used by the status page. */
export async function mailReachable(): Promise<boolean> {
  try {
    await transport.verify();
    return true;
  } catch {
    return false;
  }
}
