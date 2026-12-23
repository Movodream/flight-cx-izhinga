export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { MANUAL_PASS_MAX_BYTES } from '@izhinga/contracts';
import { completeJobManually, getCheckinJobForManual } from '@izhinga/database';
import { deleteObject, putPrivateObject, sniffBoardingPassType } from '@izhinga/storage';
import { createHash, randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { ApiError, idParam, noContent, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo, getStorage } from '@/lib/runtime';

/**
 * Finishes a stopped check-in by hand: a person checked the customer in on the airline's site and
 * uploads the boarding pass here. The file is stored first, then the job is marked done; if the job
 * has changed in the meantime the stored file is removed again, so nothing is left behind.
 */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const storage = getStorage();
  if (!storage) {
    throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up yet.', true);
  }
  if (!ctx.req.headers.get('content-type')?.includes('multipart/form-data')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the file as a form upload.');
  }
  const declared = Number(ctx.req.headers.get('content-length') ?? 0);
  if (declared > MANUAL_PASS_MAX_BYTES + 64 * 1024) {
    throw new ApiError(413, 'BODY_TOO_LARGE', 'That file is too large. The limit is 10 MB.');
  }
  await ensureMongo();
  // Check the job first, so nothing is read or stored for a job that cannot take a pass.
  const job = await getCheckinJobForManual(id);

  const form = await ctx.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Choose the boarding pass file to upload.');
  }
  if (file.size > MANUAL_PASS_MAX_BYTES) {
    throw new ApiError(413, 'BODY_TOO_LARGE', 'That file is too large. The limit is 10 MB.');
  }
  const body = Buffer.from(await file.arrayBuffer());
  // Judge the file by what it really is, not by its name or the type the browser claims.
  const kind = sniffBoardingPassType(body);
  if (!kind) {
    throw new ApiError(400, 'INVALID_FILE', 'Upload the boarding pass as a PDF, PNG or JPEG file.');
  }

  const objectKey = `boarding-passes/${randomUUID()}${kind.extension}`;
  const safeRef = job.customerRef.replace(/[^\w-]/g, '_').slice(0, 40);
  await putPrivateObject(storage.client, storage.bucket, objectKey, body, kind.contentType);
  try {
    await completeJobManually(
      job,
      {
        objectKey,
        fileName: `${job.airline}-boarding-pass-${safeRef}-manual${kind.extension}`,
        contentType: kind.contentType,
        sizeBytes: body.length,
        sha256: createHash('sha256').update(body).digest('hex'),
      },
      { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId },
    );
  } catch (err) {
    await deleteObject(storage.client, storage.bucket, objectKey).catch(() => undefined);
    throw err;
  }
  return noContent(ctx);
});
