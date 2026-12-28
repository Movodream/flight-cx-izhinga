import type {
  PackingBag,
  PackingListItemDto,
  PackingListDto,
  PackingPriority,
} from '@izhinga/contracts';
import type { Category, ChecklistItem } from '@izhinga/packing-engine';
import {
  listHotelsForDestination,
  resolveDestination,
  type FlightBookingRecord,
} from '@izhinga/database';
import { bookingToTrip, type BookingTrip } from './booking-trip';
import { buildBookingView, type TripView } from './packing-trips';

const PRIORITY: Record<Category, PackingPriority> = {
  essential: 'essential',
  recommended: 'recommended',
  optional: 'optional',
  conditional: 'suggestion',
  verification: 'check',
};

/** The engine appends "(not confirmed: someField unknown)" to a reason; the app gets a flag instead. */
const UNCONFIRMED = /\s*\(not confirmed: [^)]*\)/;

/** A reason with the engine's "(not confirmed…)" tail removed, and no sentence built from a missing value. */
function plainReason(reason: string): string {
  const text = reason.replace(UNCONFIRMED, '');
  return /\bunknown\b/.test(text)
    ? 'Depends on trip details that are not in the booking yet.'
    : text;
}

function quantityOf(
  q: ChecklistItem['quantity'],
): Pick<PackingListItemDto, 'quantity' | 'quantity_note'> {
  if (q.kind === 'exact') return { quantity: q.value };
  const note =
    q.base > 0 ? `about ${q.base} plus ${q.perDay} per day` : `about ${q.perDay} per day`;
  return { quantity: null, quantity_note: note };
}

/** The clean, snake_case list the app receives: no engine internals, no raw rule field names. */
export function toPackingListDto(view: TripView, trip: BookingTrip): PackingListDto {
  const bands = trip.context.travellers.map(
    (t) =>
      ((t.fields['traveller.ageBand'] as { value?: string } | undefined)?.value ?? 'adult') as
        'adult' | 'child' | 'infant',
  );
  const items: PackingListItemDto[] = view.checklist.items.map((i) => {
    const number = i.travellerId ? Number(i.travellerId.replace('t', '')) : 0;
    const band = number > 0 ? bands[number - 1] : undefined;
    return {
      id: i.id,
      name: i.label,
      priority: PRIORITY[i.category],
      bag: i.bag as PackingBag,
      ...quantityOf(i.quantity),
      reasons: i.reasons.map(plainReason),
      warnings: i.warnings,
      confirmed: !i.reasons.some((r) => UNCONFIRMED.test(r)),
      ...(band ? { traveller: { number, age_band: band } } : {}),
    };
  });

  const { place, weather } = view.geo;
  const typical = weather?.climate;
  const forecast = weather?.forecast;
  return {
    destination_airport: trip.destinationAirport,
    rules_published: view.rulesPublished,
    rules_version: view.rulesPublished ? view.bundleVersion : null,
    item_count: items.length,
    items,
    ...(place
      ? {
          place: {
            ...(place.airportCode ? { airport_code: place.airportCode } : {}),
            ...(place.airportName ? { airport_name: place.airportName } : {}),
            ...(place.city ? { city: place.city } : {}),
            ...(place.countryCode ? { country_code: place.countryCode } : {}),
            ...(place.countryName ? { country_name: place.countryName } : {}),
          },
        }
      : {}),
    ...(typical || forecast || weather?.note
      ? {
          weather: {
            ...(typical
              ? {
                  typical_by_month: {
                    source: typical.source,
                    verified_on: typical.verifiedOn,
                    months: typical.months.map((m, n) => ({
                      month: n + 1,
                      max_c: m.tMaxC,
                      min_c: m.tMinC,
                      rain_mm: m.rainMm,
                    })),
                  },
                }
              : {}),
            ...(forecast
              ? {
                  forecast: {
                    summary: forecast.summary,
                    days: forecast.days.map((d) => ({
                      date: d.date,
                      max_c: d.tMaxC,
                      min_c: d.tMinC,
                      rain_mm: d.rainMm,
                    })),
                  },
                }
              : {}),
            ...(weather?.note ? { note: weather.note } : {}),
            ...(weather?.attribution ? { attribution: weather.attribution } : {}),
          },
        }
      : {}),
  };
}

/** The engine's full result for a stored booking, plus the trip it was built from. */
export async function packingViewFor(
  booking: FlightBookingRecord,
  cached = false,
): Promise<{ trip: BookingTrip; view: TripView } | null> {
  const trip = bookingToTrip(booking);
  if (!trip) return null;
  return { trip, view: await buildBookingView(trip.context, trip.destinationAirport, cached) };
}

/** The packing list the app receives, or null when the booking has no flight to plan for. */
export async function packingListFor(
  booking: FlightBookingRecord,
  cached = false,
): Promise<PackingListDto | null> {
  const built = await packingViewFor(booking, cached);
  return built ? toPackingListDto(built.view, built.trip) : null;
}

/** Published hotels for the destination of a stored booking, or null when there is no flight. */
export async function hotelsFor(booking: FlightBookingRecord) {
  const trip = bookingToTrip(booking);
  if (!trip) return null;
  const { refs } = await resolveDestination({ airport: trip.destinationAirport });
  const city = refs.airport?.municipality;
  const hotels = await listHotelsForDestination(trip.destinationAirport, city, 30);
  return {
    destination_airport: trip.destinationAirport,
    ...(city ? { destination_city: city } : {}),
    hotels: hotels.map((h) => ({
      id: String(h._id),
      name: h.name,
      city: h.city,
      ...(h.locality ? { locality: h.locality } : {}),
      ...(h.address ? { address: h.address } : {}),
      ...(h.zone ? { zone: h.zone } : {}),
      ...(h.priceTier ? { price_tier: h.priceTier } : {}),
      ...(h.category ? { category: h.category } : {}),
      ...(h.averageSpendInr ? { average_spend_inr: h.averageSpendInr } : {}),
      ...(h.insight ? { insight: h.insight } : {}),
      ...(h.verifiedOn ? { verified_on: h.verifiedOn.toISOString().slice(0, 10) } : {}),
    })),
  };
}
