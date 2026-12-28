import type { NormalizedLeg } from '@izhinga/contracts';
import type { IntakeLeg } from '@izhinga/database';
import { fingerprint, sealJson } from '@izhinga/security';

/** Dates in a booking are airport-local. A flight today in India time has not left yet. */
export const indiaToday = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** A leg can be checked in when it is ticketed, has the airline's reference and a traveller. */
export function checkinEligible(leg: NormalizedLeg, today: string): boolean {
  return (
    leg.ticketed &&
    !(leg.travelDate && leg.travelDate < today) &&
    !leg.needs.includes('pnr') &&
    !leg.needs.includes('passengers')
  );
}

/**
 * Turns the normalised legs into what the database stores: the plain facts, the sealed traveller
 * details, and (when the leg could be checked in) the small plain seed a check-in task is made
 * from. Consent decides later whether that task is opened.
 */
export function toIntakeLegs(
  legs: NormalizedLeg[],
  key: Buffer,
  bookingId: string,
  today: string,
): IntakeLeg[] {
  return legs.map((leg) => {
    const lead = leg.details.passengers[0];
    const { details, tripKind: _kind, ...rest } = leg;
    void _kind;
    return {
      plain: rest,
      sealed: sealJson(key, details),
      ...(checkinEligible(leg, today) && details.pnr && lead
        ? {
            seed: {
              airline: leg.airlineCode,
              fingerprint: fingerprint(key, 'trip-leg', bookingId, String(leg.legNo)),
              bookingHint: `••••${details.pnr.slice(-2)}`,
              customerName: `${lead.firstName} ${lead.lastName}`.slice(0, 100),
              ...(details.passengers.length > 1
                ? { passengerLabel: `${details.passengers.length} passengers` }
                : {}),
            },
          }
        : {}),
    };
  });
}
