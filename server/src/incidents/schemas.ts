import { z } from 'zod';

export const severitySchema = z.enum(['SEV1', 'SEV2', 'SEV3', 'SEV4'], {
  message: 'Severity must be SEV1, SEV2, SEV3 or SEV4',
});
export const statusSchema = z.enum(['OPEN', 'ACKNOWLEDGED', 'MITIGATING', 'RESOLVED'], {
  message: 'Status must be OPEN, ACKNOWLEDGED, MITIGATING or RESOLVED',
});

/** Affected systems: trimmed, no empty or duplicate names, at most 20. */
const systemsSchema = z
  .array(z.string().trim().min(1).max(100))
  .max(20, 'List at most 20 affected systems')
  .default([])
  .transform((list) => [...new Set(list)]);

export const createIncidentSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200, 'Title must be at most 200 characters'),
  description: z.string().trim().max(5000, 'Description must be at most 5000 characters').default(''),
  clientId: z.string().min(1, 'Choose a client'),
  severity: severitySchema,
  ownerId: z.string().min(1).nullish(),
  affectedSystems: systemsSchema,
});
export type CreateIncidentInput = z.infer<typeof createIncidentSchema>;

export const listQuerySchema = z.object({
  clientId: z.string().optional(),
  severity: severitySchema.optional(),
  ownerId: z.string().optional(),
});

export const statusChangeSchema = z.object({ status: statusSchema });

export const assignSchema = z.object({ ownerId: z.string().min(1).nullable() });

const longText = (label: string) => z.string().trim().max(10_000, `${label} must be at most 10,000 characters`);

/** Every field is optional: send only what changed. */
export const updateIncidentSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200, 'Title must be at most 200 characters'),
    description: longText('Description'),
    severity: severitySchema,
    affectedSystems: z.array(z.string().trim().min(1).max(100)).max(20, 'List at most 20 affected systems').transform((l) => [...new Set(l)]),
    summary: longText('Summary'),
    rootCause: longText('Root cause'),
    lessonsLearned: longText('Lessons learned'),
  })
  .partial();
export type UpdateIncidentInput = z.infer<typeof updateIncidentSchema>;

export const noteSchema = z.object({
  body: z.string().trim().min(1, 'Write something before adding the note').max(5000, 'A note can be at most 5,000 characters'),
});
