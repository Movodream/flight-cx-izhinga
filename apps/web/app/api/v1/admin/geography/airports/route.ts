export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { airportCreateSchema } from '@izhinga/contracts';
import { addAirport, searchAirports } from '@izhinga/database';
import { Types } from 'mongoose';
import { z } from 'zod';
import { ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const { q } = readQuery(ctx.req, z.object({ q: z.string().max(60).default('') }));
  await ensureMongo();
  return ok(ctx, { airports: await searchAirports(q) });
});

/** The team adds an airport that is missing from the open data. */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, airportCreateSchema);
  await ensureMongo();
  const a = await addAirport(input, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(
    ctx,
    {
      airport: { iata: a.iata, name: a.name, ...(a.municipality ? { city: a.municipality } : {}) },
    },
    201,
  );
});
