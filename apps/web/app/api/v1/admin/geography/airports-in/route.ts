export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { airportsInPlace } from '@izhinga/database';
import { z } from 'zod';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

const querySchema = z.object({
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  city: z.string().trim().max(60).optional(),
});

/** Airports in a country, narrowed by city: the choices for a place's airport. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const q = readQuery(ctx.req, querySchema);
  await ensureMongo();
  const rows = await airportsInPlace(q.country, q.city, 500);
  return ok(ctx, {
    airports: rows.map((a) => ({
      iata: a.iata,
      name: a.name,
      ...(a.municipality ? { city: a.municipality } : {}),
      size: a.kind,
    })),
  });
});
