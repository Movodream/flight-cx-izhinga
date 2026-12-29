export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { placeUpdateSchema } from '@izhinga/contracts';
import { deletePlace, unknownCuisineCodes, updatePlace, type PlaceFields } from '@izhinga/database';
import { deleteObject } from '@izhinga/storage';
import { Types } from 'mongoose';
import { ApiError, idParam, noContent, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toPlaceDto } from '@/lib/content-dto';
import { withImages } from '@/lib/place-images';
import { ensureMongo, getStorage } from '@/lib/runtime';

export const PUT = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const { expectedVersion, ...input } = await readJson(ctx.req, placeUpdateSchema);
  await ensureMongo();
  if ((await unknownCuisineCodes(input.cuisines ?? [])).length > 0) {
    throw new ApiError(422, 'UNKNOWN_CUISINE', 'Choose cuisines from the list.');
  }
  const updated = await updatePlace(id, input as PlaceFields, expectedVersion, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { place: await withImages(toPlaceDto(updated), updated) });
});

export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  await ensureMongo();
  const removed = await deletePlace(id, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  const storage = getStorage();
  // The place is already gone; a leftover photo file is harmless and is not worth failing for.
  if (storage) {
    await Promise.all(
      (removed.images ?? []).map((i) =>
        deleteObject(storage.client, storage.bucket, i.key).catch(() => undefined),
      ),
    );
  }
  return noContent(ctx);
});
