export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getTripPass, recordAudit } from '@izhinga/database';
import { signedDownloadUrl } from '@izhinga/storage';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { getStorage } from '@/lib/runtime';

const EXPIRES_IN_SECONDS = 120;

/** A short-lived link to one boarding pass of this booking. The bucket stays private. */
export const GET = route(
  async (ctx) => {
    const client = await requireApiClient(ctx.req);
    await rateLimit(ctx, 'trips-pass', 120, 60);
    const bookingId = ctx.params.bookingId ?? '';
    const passId = ctx.params.passId ?? '';
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(bookingId) || !/^[a-f0-9]{24}$/.test(passId)) {
      throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    }
    const storage = getStorage();
    if (!storage)
      throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up.', true);
    const pass = await getTripPass(bookingId, passId);
    if (!pass) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const url = await signedDownloadUrl(
      storage.client,
      storage.bucket,
      pass.objectKey,
      pass.fileName,
      {
        expiresInSeconds: EXPIRES_IN_SECONDS,
        inline: false,
        contentType: pass.contentType,
      },
    );
    await recordAudit({
      actorId: client._id,
      action: 'boarding_pass.app_download',
      outcome: 'success',
      requestId: ctx.requestId,
      resourceType: 'boarding_pass',
      resourceId: passId,
    });
    return ok(ctx, { url, expires_in_seconds: EXPIRES_IN_SECONDS }, 200, {
      'Cache-Control': 'no-store',
    });
  },
  { crossOrigin: true },
);
