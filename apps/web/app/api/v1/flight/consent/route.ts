export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { consentInputSchema } from '@izhinga/contracts';
import { BookingCancelledError, NotFoundError, recordConsent } from '@izhinga/database';
import { ApiError, ok, readJson, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { ensureMongo } from '@/lib/runtime';

/**
 * FLT-02. The app records the customer's yes or no to web check-in for a booking. It covers every
 * traveller and flight on the booking. Recording consent is not doing the check-in: the team does
 * that by hand, and only when a task is open. Nothing personal is logged.
 */
export const POST = route(
  async (ctx) => {
    const client = await requireApiClient(ctx.req);
    await rateLimit(ctx, 'flight-consent', 120, 60);
    const input = await readJson(ctx.req, consentInputSchema, 16 * 1024);
    await ensureMongo();
    try {
      const res = await recordConsent({
        bookingId: input.izhinga_booking_id,
        consent: input.consent,
        clientId: client._id,
        requestId: ctx.requestId,
      });
      return ok(
        ctx,
        {
          izhinga_booking_id: input.izhinga_booking_id,
          consent: res.consent ? 'granted' : 'withdrawn',
          changed: res.changed,
          recorded_at: res.recordedAt.toISOString(),
          legs: res.legs.map((l) => ({
            leg_no: l.legNo,
            route: l.route,
            checkin_task: l.task,
            ...(l.reason ? { reason: l.reason } : {}),
          })),
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    } catch (e) {
      if (e instanceof NotFoundError) {
        throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
      }
      if (e instanceof BookingCancelledError) {
        throw new ApiError(409, 'BOOKING_CANCELLED', 'This booking was cancelled.');
      }
      throw e;
    }
  },
  { crossOrigin: true },
);
