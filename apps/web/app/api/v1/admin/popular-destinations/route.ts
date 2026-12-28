export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { destinationInputSchema, destinationListQuerySchema } from '@izhinga/contracts';
import { createDestination, listDestinations } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toDestinationDto } from '@/lib/destination-dto';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const query = readQuery(ctx.req, destinationListQuerySchema);
  await ensureMongo();
  const page = await listDestinations(query);
  return ok(ctx, { ...page, items: page.items.map(toDestinationDto) });
});

export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, destinationInputSchema);
  await ensureMongo();
  const created = await createDestination(input, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { destination: toDestinationDto(created) }, 201);
});
