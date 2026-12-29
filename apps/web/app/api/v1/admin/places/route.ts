export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { placeInputSchema, placeListQuerySchema } from '@izhinga/contracts';
import { createPlace, listPlaces, unknownCuisineCodes, type PlaceFields } from '@izhinga/database';
import { Types } from 'mongoose';
import { ApiError, ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toPlaceDto } from '@/lib/content-dto';
import { withImages } from '@/lib/place-images';
import { ensureMongo } from '@/lib/runtime';

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const query = readQuery(ctx.req, placeListQuerySchema);
  await ensureMongo();
  const page = await listPlaces(query);
  const items = await Promise.all(page.items.map((r) => withImages(toPlaceDto(r), r)));
  return ok(ctx, { ...page, items });
});

export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, placeInputSchema);
  await ensureMongo();
  if ((await unknownCuisineCodes(input.cuisines ?? [])).length > 0) {
    throw new ApiError(422, 'UNKNOWN_CUISINE', 'Choose cuisines from the list.');
  }
  const created = await createPlace(input as PlaceFields, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { place: await withImages(toPlaceDto(created), created) }, 201);
});
