export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { listBookings } from '@izhinga/database';
import { ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

/** The stored bookings the team can build a packing list for. No names or references. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  await ensureMongo();
  const bookings = await listBookings(100);
  return ok(ctx, {
    bookings: bookings.map((b) => {
      const first = b.legs[0];
      return {
        bookingId: b.bookingId,
        tripKind: b.tripKind,
        consent: b.consent?.webCheckin ?? null,
        travellers: (first?.adults ?? 0) + (first?.children ?? 0) + (first?.infants ?? 0),
        legs: b.legs.map((l) => ({
          journeyLeg: l.journeyLeg,
          route: l.route,
          ...(l.travelDate ? { travelDate: l.travelDate } : {}),
          airlineCode: l.airlineCode,
        })),
        updatedAt: b.updatedAt.toISOString(),
      };
    }),
  });
});
