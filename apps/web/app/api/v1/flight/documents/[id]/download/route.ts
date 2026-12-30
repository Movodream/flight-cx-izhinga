export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { findPassForDownload, recordAudit } from '@izhinga/database';
import { signedDownloadUrl } from '@izhinga/storage';
import { Types } from 'mongoose';
import { ApiError, idParam, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { ensureMongo, getStorage } from '@/lib/runtime';

const EXPIRES_IN_SECONDS = 60;

/**
 * Hands a customer their own boarding pass: a redirect to a link that lasts one minute. The
 * bucket stays private, no storage key is ever shown, and ownership is checked on every call: the
 * pass must belong to a booking stored for the customer named in X-User-Id. Anything else looks
 * the same as a pass that does not exist. Every access is audited with ids only.
 */
export const GET = route(
  async (ctx) => {
    const client = await requireApiClient(ctx.req);
    const id = idParam(ctx);
    const who = ctx.req.headers.get('x-user-id')?.trim();
    if (!who)
      throw new ApiError(401, 'UNAUTHENTICATED', 'Send the signed-in customer in X-User-Id.');
    await ensureMongo();
    const found = await findPassForDownload(id);
    if (!found || !found.booking.userId || found.booking.userId !== who) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'No such document.');
    }
    const storage = getStorage();
    if (!storage) {
      throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not set up yet.', true);
    }
    const url = await signedDownloadUrl(
      storage.client,
      storage.bucket,
      found.pass.objectKey,
      found.pass.fileName,
      { expiresInSeconds: EXPIRES_IN_SECONDS, inline: true, contentType: found.pass.contentType },
    );
    await recordAudit({
      actorId: client._id as Types.ObjectId,
      action: 'flight_document.access',
      outcome: 'success',
      requestId: ctx.requestId,
      resourceType: 'boarding_pass',
      resourceId: id,
    });
    return new Response(null, {
      status: 302,
      headers: { Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  },
  { crossOrigin: true },
);
