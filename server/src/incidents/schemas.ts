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
