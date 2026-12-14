import { Router } from 'express';
import { currentUser, requireAuth } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { incidentKey } from '../incidents/service.js';

/** The signed-in person's notifications, for the bell menu. */
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req, res) => {
  const userId = currentUser(req).id;
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: { incident: { select: { number: true } } },
    }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  res.json({
    unread,
    notifications: items.map(({ incident, userId: _u, ...n }) => ({ ...n, key: incidentKey(incident.number) })),
  });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: currentUser(req).id, readAt: null }, data: { readAt: new Date() } });
  res.status(204).end();
});

notificationsRouter.post('/:id/read', async (req, res) => {
  await prisma.notification.updateMany({
    where: { id: String(req.params.id), userId: currentUser(req).id, readAt: null },
    data: { readAt: new Date() },
  });
  res.status(204).end();
});
