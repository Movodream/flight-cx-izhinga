export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getBoardingPass, recordAudit } from '@izhinga/database';
import { signedDownloadUrl } from '@izhinga/storage';
import { Types } from 'mongoose';
import { ApiError, idParam, ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo, getStorage } from '@/lib/runtime';

const EXPIRES_IN_SECONDS = 120;

/**
 * Returns a short-lived link. The bucket stays private, and every access is audited.
 * Add ?view=1 to open the file in the browser instead of downloading it.
 */
export const GET = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const view = new URL(ctx.req.url).searchParams.get('view') === '1';
  const storage = getStorage();
  if (!storage) {
    throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up yet.', true);
  }
  await ensureMongo();
  const pass = await getBoardingPass(id);
  const url = await signedDownloadUrl(
    storage.client,
    storage.bucket,
    pass.objectKey,
    pass.fileName,
    {
      expiresInSeconds: EXPIRES_IN_SECONDS,
      inline: view,
      contentType: pass.contentType,
    },
  );
  await recordAudit({
    actorId: new Types.ObjectId(admin.id),
    action: view ? 'boarding_pass.view' : 'boarding_pass.download',
    outcome: 'success',
    requestId: ctx.requestId,
    resourceType: 'boarding_pass',
    resourceId: id,
  });
  return ok(ctx, { url, expiresInSeconds: EXPIRES_IN_SECONDS });
});
