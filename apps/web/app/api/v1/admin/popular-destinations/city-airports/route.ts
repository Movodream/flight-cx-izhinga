export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { cityAirportsSchema } from '@izhinga/contracts';
import { setCityAirports } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** Sets the airports for every destination of one city. */
export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, cityAirportsSchema);
  await ensureMongo();
  const updated = await setCityAirports(
    input.country,
    input.city,
    input.airportCodes,
    input.hotelCityCode,
    {
      actorId: new Types.ObjectId(admin.id),
      requestId: ctx.requestId,
    },
  );
  return ok(ctx, {
    city: input.city,
    airportCodes: input.airportCodes,
    ...(input.hotelCityCode ? { hotelCityCode: input.hotelCityCode } : {}),
    updated,
  });
});
