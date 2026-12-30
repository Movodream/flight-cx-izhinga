export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { airlineCheckinUrl } from '@izhinga/contracts';
import { getBookingLite, listTimingRulesCached } from '@izhinga/database';
import { segmentIdOf } from '@izhinga/flight-tracking';
import { ApiError, ok, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { ensureMongo } from '@/lib/runtime';

/**
 * Gives the app the airline's own web check-in page for one segment. Nothing is sent to the airline
 * and no check-in is started or recorded here: opening the page proves nothing, and we count a
 * passenger as checked in only when we hold the evidence. The address is only ever one of the
 * airline pages we have saved, over https. No PNR or passenger name is read or returned.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    const sp = new URL(ctx.req.url).searchParams;
    const bookingId = sp.get('izhinga_booking_id')?.trim();
    const segmentId = sp.get('segment_id')?.trim();
    const who = ctx.req.headers.get('x-user-id')?.trim();
    if (!bookingId || !segmentId) {
      throw new ApiError(400, 'INVALID_REQUEST', 'Send izhinga_booking_id and segment_id.');
    }
    if (!who)
      throw new ApiError(401, 'UNAUTHENTICATED', 'Send the signed-in customer in X-User-Id.');
    await ensureMongo();
    const booking = await getBookingLite(bookingId);
    if (!booking || !booking.userId || booking.userId !== who) {
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'No booking with this id is stored.');
    }
    if (booking.bookingStatus === 'cancelled') {
      throw new ApiError(409, 'BOOKING_CANCELLED', 'This booking was cancelled.');
    }
    const leg = booking.legs
      .map((l, i) => ({ l, legNo: l.legNo ?? (l.journeyLeg === 'RETURN' ? 2 : i + 1) }))
      .find(({ l, legNo }) => l.segments.some((_, si) => segmentIdOf(legNo, si) === segmentId));
    if (!leg) throw new ApiError(404, 'SEGMENT_NOT_FOUND', 'This booking has no such segment.');
    const code = leg.l.airlineCode.toUpperCase();
    const saved = (await listTimingRulesCached()).find((r) => r.code === code)?.checkinUrl ?? null;
    const url = saved ?? airlineCheckinUrl(code) ?? null;
    if (!url || !/^https:\/\//.test(url)) {
      throw new ApiError(
        404,
        'CHECKIN_LINK_NOT_AVAILABLE',
        'No web check-in page is saved for this airline.',
      );
    }
    return ok(
      ctx,
      {
        izhinga_booking_id: booking.bookingId,
        segment_id: segmentId,
        airline: code,
        check_in_url: url,
        note: 'This opens the airline website. Check-in counts as done only after the boarding pass reaches us.',
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  },
  { crossOrigin: true },
);
