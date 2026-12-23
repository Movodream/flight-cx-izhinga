export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getTripStatus } from '@izhinga/database';
import { ApiError, ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';
import { packingViewFor, toPackingListDto } from '@/lib/trip-extras';

/**
 * The packing list for a stored booking, built by the same code as the app's
 * `GET /trips/{id}/packing-list`, so the team sees what the customer's app receives. The app's
 * endpoint needs an API key that must never reach a browser, so the dashboard calls this one.
 * Nothing is saved.
 */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const bookingId = ctx.params.bookingId ?? '';
  if (!/^[A-Za-z0-9._:-]{1,64}$/.test(bookingId)) {
    throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  }
  await ensureMongo();
  const found = await getTripStatus(bookingId);
  if (!found) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  const built = await packingViewFor(found.booking);
  if (!built) throw new ApiError(422, 'NO_FLIGHT', 'This booking has no flight to plan for.');
  const { trip, view } = built;

  const facts = Object.fromEntries(
    Object.entries(trip.context.trip).map(([k, v]) => [
      k.replace('trip.', ''),
      (v as { value?: unknown }).value,
    ]),
  );
  const bands = trip.context.travellers.map(
    (t) => (t.fields['traveller.ageBand'] as { value?: string } | undefined)?.value ?? 'adult',
  );
  return ok(ctx, {
    izhinga_booking_id: found.booking.bookingId,
    facts,
    travellers: bands,
    destination_airport: trip.destinationAirport,
    rulesPublished: view.rulesPublished,
    bundleVersion: view.bundleVersion,
    checklist: view.checklist,
    geo: view.geo,
    /** Exactly what the app receives for this booking. */
    app_response: toPackingListDto(view, trip),
  });
});
