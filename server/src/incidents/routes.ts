import { Router } from 'express';
import { currentUser, requireAuth } from '../auth/middleware.js';
import { changeStatus, createIncident, getIncident, listIncidents } from './service.js';
import { createIncidentSchema, listQuerySchema, statusChangeSchema } from './schemas.js';

export const incidentsRouter = Router();
incidentsRouter.use(requireAuth);

incidentsRouter.get('/', async (req, res) => {
  const filters = listQuerySchema.parse(req.query);
  res.json({ incidents: await listIncidents(filters), serverTime: new Date().toISOString() });
});

incidentsRouter.post('/', async (req, res) => {
  const input = createIncidentSchema.parse(req.body);
  const user = currentUser(req);
  const incident = await createIncident(input, { id: user.id, name: user.name });
  res.status(201).json({ incident });
});

incidentsRouter.get('/:id', async (req, res) => {
  res.json({ incident: await getIncident(req.params.id) });
});

incidentsRouter.post('/:id/status', async (req, res) => {
  const { status } = statusChangeSchema.parse(req.body);
  const user = currentUser(req);
  res.json({ incident: await changeStatus(req.params.id, status, { id: user.id, name: user.name }) });
});
