import { z } from 'zod';

export const loginRequestSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(256),
});

export const sessionUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: z.literal('admin'),
});

export type SessionUser = z.infer<typeof sessionUserSchema>;
