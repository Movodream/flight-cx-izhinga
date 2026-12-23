export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getBoardingPass, removeBoardingPassRecord } from '@izhinga/database';
import { deleteObject } from '@izhinga/storage';
import { Types } from 'mongoose';
import { ApiError, idParam, noContent, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo, getStorage } from '@/lib/runtime';

/**
 * Deletes a boarding pass: the stored file first, then the record. If the file cannot be removed
 * the record stays, so the pass is still listed and the delete can simply be tried again.
 */
export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const storage = getStorage();
  if (!storage) {
    throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up yet.', true);
  }
  await ensureMongo();
  const pass = await getBoardingPass(id);
  await deleteObject(storage.client, storage.bucket, pass.objectKey);
  await removeBoardingPassRecord(pass, 'boarding_pass.delete', {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return noContent(ctx);
});
