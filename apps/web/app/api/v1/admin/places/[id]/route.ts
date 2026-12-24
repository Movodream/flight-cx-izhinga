export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { placeUpdateSchema } from '@izhinga/contracts';
import { updatePlace, type PlaceFields } from '@izhinga/database';
import { Types } from 'mongoose';
import { idParam, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toPlaceDto } from '@/lib/content-dto';
import { withImages } from '@/lib/place-images';
import { ensureMongo } from '@/lib/runtime';

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const { expectedVersion, ...input } = await readJson(ctx.req, placeUpdateSchema);
  await ensureMongo();
  const updated = await updatePlace(id, input as PlaceFields, expectedVersion, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { place: await withImages(toPlaceDto(updated), updated) });
});
