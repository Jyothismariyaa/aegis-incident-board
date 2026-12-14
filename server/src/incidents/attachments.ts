import { existsSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from '../http/errors.js';

/** Downloads an attachment. Only signed-in users can read evidence files. */
export const attachmentsRouter = Router();
attachmentsRouter.use(requireAuth);

const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain']);

attachmentsRouter.get('/:id', async (req, res) => {
  const file = await prisma.attachment.findUnique({ where: { id: String(req.params.id) } });
  if (!file) throw new HttpError(404, 'Attachment not found');
  const fullPath = path.join(path.resolve(config.UPLOAD_DIR), path.basename(file.storedName));
  if (!existsSync(fullPath)) throw new HttpError(410, 'The file is missing from the server storage.');

  // Pictures, PDFs and text open in the browser; everything else downloads.
  const inline = req.query.download === undefined && INLINE_TYPES.has(file.mimeType);
  res.setHeader('Content-Type', inline ? file.mimeType : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.sendFile(fullPath);
});
