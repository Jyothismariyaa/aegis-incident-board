import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { currentUser, requireAuth } from '../auth/middleware.js';
import { config } from '../config.js';
import { HttpError } from '../http/errors.js';
import { changeStatus, createIncident, getIncident, listIncidents } from './service.js';
import { addAttachment, addNote, assignIncident, listEvents, updateIncident } from './actions.js';
import { assignSchema, createIncidentSchema, listQuerySchema, noteSchema, statusChangeSchema, updateIncidentSchema } from './schemas.js';

export const incidentsRouter = Router();
incidentsRouter.use(requireAuth);

const actorOf = (req: Express.Request) => {
  const user = currentUser(req);
  return { id: user.id, name: user.name };
};

incidentsRouter.get('/', async (req, res) => {
  const filters = listQuerySchema.parse(req.query);
  res.json({ incidents: await listIncidents(filters), serverTime: new Date().toISOString() });
});

incidentsRouter.post('/', async (req, res) => {
  const input = createIncidentSchema.parse(req.body);
  res.status(201).json({ incident: await createIncident(input, actorOf(req)) });
});

incidentsRouter.get('/:id', async (req, res) => {
  res.json({ incident: await getIncident(req.params.id), serverTime: new Date().toISOString() });
});

incidentsRouter.patch('/:id', async (req, res) => {
  const input = updateIncidentSchema.parse(req.body);
  res.json({ incident: await updateIncident(req.params.id, input, currentUser(req)) });
});

incidentsRouter.post('/:id/status', async (req, res) => {
  const { status } = statusChangeSchema.parse(req.body);
  res.json({ incident: await changeStatus(req.params.id, status, actorOf(req)) });
});

incidentsRouter.post('/:id/assign', async (req, res) => {
  const { ownerId } = assignSchema.parse(req.body);
  res.json({ incident: await assignIncident(req.params.id, ownerId, currentUser(req)) });
});

incidentsRouter.get('/:id/events', async (req, res) => {
  res.json({ events: await listEvents(req.params.id) });
});

incidentsRouter.post('/:id/notes', async (req, res) => {
  const { body } = noteSchema.parse(req.body);
  res.status(201).json({ event: await addNote(req.params.id, body, currentUser(req)) });
});

/* ---------- Attachments ---------- */

export const MAX_UPLOAD_MB = 10;
/** Evidence a SOC team usually attaches. Anything else is refused, so nobody uploads a program. */
export const ALLOWED_EXTENSIONS = [
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.txt', '.log', '.csv', '.json', '.xml',
  '.eml', '.pcap', '.pcapng', '.zip', '.docx', '.xlsx', '.md',
];

const uploadDir = path.resolve(config.UPLOAD_DIR);
mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    // Stored under a random name: the original name is only kept in the database.
    filename: (_req, file, cb) => cb(null, `${randomBytes(16).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXTENSIONS.includes(ext)) cb(null, true);
    else cb(new HttpError(400, `Files of type "${ext || 'unknown'}" cannot be attached. Allowed: ${ALLOWED_EXTENSIONS.join(' ')}`));
  },
});

incidentsRouter.post('/:id/attachments', (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? `The file is larger than ${MAX_UPLOAD_MB} MB.` : 'The upload could not be read.'));
    }
    if (err) return next(err);
    if (!req.file) return next(new HttpError(400, 'Choose a file to attach.'));
    const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 500) : '';
    // Browsers send file names as Latin-1; decode so names like "résumé.pdf" survive.
    req.file.originalname = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    addAttachment(req.params.id, req.file, caption, currentUser(req))
      .then((event) => res.status(201).json({ event }))
      .catch(next);
  });
});
