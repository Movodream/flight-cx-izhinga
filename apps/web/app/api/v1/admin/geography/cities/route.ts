export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { citiesInCountry } from '@izhinga/database';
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
});

/** The cities of a country that have an airport: the city list of the place form. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const { country } = readQuery(ctx.req, querySchema);
  await ensureMongo();
  return ok(ctx, { cities: await citiesInCountry(country) });
});
