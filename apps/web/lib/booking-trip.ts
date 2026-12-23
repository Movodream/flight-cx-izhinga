import type { FlightBookingRecord } from '@izhinga/database';
import type { ContextValue, FieldInput, TripContext } from '@izhinga/packing-engine';

/** Facts read from the booking itself, so they are "confirmed", from the source "booking". */
const fact = (value: ContextValue['value']): ContextValue => ({
  value,
  status: 'confirmed',
  source: 'booking',
});

export interface BookingTrip {
  /** Arrival airport of the outbound flight: the destination of the trip. */
  destinationAirport: string;
  context: TripContext;
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/**
 * What a booking tells the packing engine: where the traveller lands, when they leave and come
 * back, whether it is international, and how many adults, children and infants are travelling.
 * Nothing is guessed. A field the booking does not give is left out.
 */
export function bookingToTrip(booking: FlightBookingRecord): BookingTrip | null {
  const out = booking.legs.find((l) => l.journeyLeg === 'ONWARD') ?? booking.legs[0];
  if (!out || out.segments.length === 0) return null;
  const first = out.segments[0]!;
  const last = out.segments[out.segments.length - 1]!;
  const back = booking.legs.find((l) => l.journeyLeg === 'RETURN');

  const trip: Record<string, FieldInput> = {
    'trip.international': fact(booking.tripKind === 'international'),
    'trip.originAirport': fact(first.from),
    'trip.destinationAirport': fact(last.to),
  };
  if (out.travelDate) trip['trip.startDate'] = fact(out.travelDate);
  if (back?.travelDate && out.travelDate && back.travelDate >= out.travelDate) {
    trip['trip.endDate'] = fact(back.travelDate);
    trip['trip.durationDays'] = fact(daysBetween(out.travelDate, back.travelDate) + 1);
  }

  const bands: Array<[string, number]> = [
    ['adult', out.adults ?? 0],
    ['child', out.children ?? 0],
    ['infant', out.infants ?? 0],
  ];
  const travellers: TripContext['travellers'] = [];
  for (const [band, count] of bands) {
    for (let i = 0; i < count && travellers.length < 10; i++) {
      travellers.push({
        id: `t${travellers.length + 1}`,
        fields: { 'traveller.ageBand': fact(band) },
      });
    }
  }
  return { destinationAirport: last.to, context: { trip, travellers } };
}
