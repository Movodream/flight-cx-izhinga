export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { placeDetail } from '@izhinga/database';
import { z } from 'zod';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

const schema = z.object({
  airport: z
    .string()
    .regex(/^[A-Za-z]{3}$/)
    .optional(),
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .optional(),
});

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const q = readQuery(ctx.req, schema);
  await ensureMongo();
  return ok(ctx, await placeDetail(q));
});
