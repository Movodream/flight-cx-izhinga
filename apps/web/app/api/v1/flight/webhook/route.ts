export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { MAX_WEBHOOK_BYTES } from '@izhinga/contracts';
import { ensureMongo, getEnv } from '@/lib/runtime';
import { ingestWebhook, ProviderError, WebhookRejected } from '@izhinga/flight-tracking';
import { ApiError, ok, route } from '@/lib/api';
import { engineSettings, getFlightProvider } from '@/lib/flight-tracking';
import { rateLimit } from '@/lib/rate-limit';

/**
 * FLT-07. The flight data provider calls this with a signed update. We check who sent it from the
 * exact bytes received, store the event once, apply it to the shared flight snapshot and answer.
 * It carries no API key: the signature is the proof. A repeat of an event is accepted and ignored.
 * Nothing in the body is logged.
 */
export const POST = route(
  async (ctx) => {
    await rateLimit(ctx, 'flight-webhook', 600, 60);
    const env = getEnv();
    const provider = getFlightProvider(env);
    if (!provider) {
      throw new ApiError(503, 'WEBHOOK_UNAVAILABLE', 'Flight updates are not enabled here.', true);
    }
    const declared = Number(ctx.req.headers.get('content-length') ?? 0);
    if (declared > MAX_WEBHOOK_BYTES) {
      throw new ApiError(413, 'BODY_TOO_LARGE', 'Request body is too large.');
    }
    const raw = await ctx.req.text();
    if (new TextEncoder().encode(raw).length > MAX_WEBHOOK_BYTES) {
      throw new ApiError(413, 'BODY_TOO_LARGE', 'Request body is too large.');
    }
    await ensureMongo();
    try {
      const res = await ingestWebhook(engineSettings(env, provider), raw, ctx.req.headers);
      return ok(ctx, { received: true, duplicate: res.duplicate }, 202, {
        'Cache-Control': 'no-store',
      });
    } catch (err) {
      if (err instanceof WebhookRejected) {
        if (err.reason === 'signature') {
          throw new ApiError(401, 'INVALID_SIGNATURE', 'The signature could not be verified.');
        }
        throw new ApiError(400, 'INVALID_EVENT', 'The event is malformed.');
      }
      if (err instanceof ProviderError && err.code === 'NOT_CONFIGURED') {
        throw new ApiError(
          503,
          'WEBHOOK_UNAVAILABLE',
          'Flight updates are not enabled here.',
          true,
        );
      }
      // Storing failed: the provider should send it again.
      throw new ApiError(503, 'TEMPORARILY_UNAVAILABLE', 'Try again shortly.', true);
    }
  },
  { crossOrigin: true },
);
