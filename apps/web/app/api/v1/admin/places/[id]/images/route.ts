export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { PLACE_IMAGE_MAX_BYTES, PLACE_IMAGE_MAX_COUNT } from '@izhinga/contracts';
import { addPlaceImage } from '@izhinga/database';
import { deleteObject, putPrivateObject, sniffImageType } from '@izhinga/storage';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { ApiError, idParam, ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { placeImageLinks } from '@/lib/place-images';
import { ensureMongo, getStorage } from '@/lib/runtime';

/**
 * Adds one photo to a place. The file is stored first, then recorded on the place; if recording
 * fails (for example the place already has the most photos allowed) the stored file is removed.
 */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const storage = getStorage();
  if (!storage) {
    throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up yet.', true);
  }
  if (!ctx.req.headers.get('content-type')?.includes('multipart/form-data')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the photo as a form upload.');
  }
  const declared = Number(ctx.req.headers.get('content-length') ?? 0);
  if (declared > PLACE_IMAGE_MAX_BYTES + 64 * 1024) {
    throw new ApiError(
      413,
      'BODY_TOO_LARGE',
      'That photo is too large to send. Try a smaller copy.',
    );
  }
  const form = await ctx.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Choose a photo to upload.');
  }
  if (file.size > PLACE_IMAGE_MAX_BYTES) {
    throw new ApiError(
      413,
      'BODY_TOO_LARGE',
      'That photo is too large to send. Try a smaller copy.',
    );
  }
  const body = Buffer.from(await file.arrayBuffer());
  const kind = sniffImageType(body);
  if (!kind) {
    throw new ApiError(400, 'INVALID_FILE', 'Upload the photo as a JPEG, PNG or WebP file.');
  }
  await ensureMongo();

  const key = `places/${randomUUID()}${kind.extension}`;
  await putPrivateObject(storage.client, storage.bucket, key, body, kind.contentType);
  try {
    const place = await addPlaceImage(
      id,
      { key, contentType: kind.contentType, sizeBytes: body.length },
      PLACE_IMAGE_MAX_COUNT,
      { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId },
    );
    return ok(ctx, { images: await placeImageLinks(place) }, 201);
  } catch (err) {
    await deleteObject(storage.client, storage.bucket, key).catch(() => undefined);
    throw err;
  }
});
