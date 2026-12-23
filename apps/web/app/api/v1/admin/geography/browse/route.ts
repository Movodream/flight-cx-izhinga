export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { browseGeo } from '@izhinga/database';
import { z } from 'zod';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

const schema = z.object({
  kind: z.enum(['countries', 'regions', 'airports']),
  q: z.string().max(60).optional(),
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .optional(),
  continent: z.string().max(40).optional(),
  size: z.enum(['large_airport', 'medium_airport', 'small_airport']).optional(),
  region: z
    .string()
    .regex(/^[A-Za-z0-9]{2}-[A-Za-z0-9]{1,4}$/)
    .optional(),
  climate: z.enum(['yes', 'no']).optional(),
  plugs: z.enum(['yes', 'no']).optional(),
  corrected: z.enum(['yes', 'no']).optional(),
  sort: z.string().max(20).optional(),
  dir: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const q = readQuery(ctx.req, schema);
  await ensureMongo();
  return ok(ctx, await browseGeo(q));
});
