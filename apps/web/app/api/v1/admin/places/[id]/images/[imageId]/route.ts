export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { removePlaceImage } from '@izhinga/database';
import { deleteObject } from '@izhinga/storage';
import { Types } from 'mongoose';
import { ApiError, idParam, noContent, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo, getStorage } from '@/lib/runtime';

/** Removes one photo from a place and deletes the stored file. */
export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const imageId = ctx.params.imageId ?? '';
  if (!/^[a-f0-9]{24}$/.test(imageId)) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  await ensureMongo();
  const removed = await removePlaceImage(id, imageId, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  const storage = getStorage();
  // The photo is already off the place; a leftover file is harmless and is not worth failing for.
  if (storage)
    await deleteObject(storage.client, storage.bucket, removed.key).catch(() => undefined);
  return noContent(ctx);
});
