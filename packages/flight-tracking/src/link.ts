import type { DesiredSegment } from '@izhinga/database';
import { flightUidOf, localMinuteKey, localToUtc, normaliseFlight, segmentIdOf } from './identity';

export interface PlainSegment {
  airline: string;
  flightNumber: string;
  from: string;
  to: string;
  departs: string;
  arrives?: string | undefined;
}
export interface PlainLeg {
  legNo?: number | undefined;
  segments: PlainSegment[];
}

/** The booked times of a segment in UTC, using each airport's own zone (iata to IANA zone). */
export function bookedTimes(
  seg: PlainSegment,
  zones: Map<string, string>,
): { departureAt: Date; arrivalAt: Date | undefined; basis: 'zone_known' | 'assumed_utc' } | null {
  const dep = localToUtc(seg.departs, zones.get(seg.from.toUpperCase()));
  if (!dep) return null;
  const arr = seg.arrives ? localToUtc(seg.arrives, zones.get(seg.to.toUpperCase())) : null;
  return {
    departureAt: dep.at,
    arrivalAt: arr?.at,
    basis:
      dep.basis === 'zone_known' && (!arr || arr.basis === 'zone_known')
        ? 'zone_known'
        : 'assumed_utc',
  };
}

/** The flights a booking's segments sit on. A segment without a usable time or number is skipped. */
export function desiredSegments(legs: PlainLeg[], zones: Map<string, string>): DesiredSegment[] {
  const out: DesiredSegment[] = [];
  legs.forEach((leg, li) => {
    const legNo = leg.legNo ?? li + 1;
    leg.segments.forEach((seg, si) => {
      const depZone = zones.get(seg.from.toUpperCase());
      const uid = flightUidOf(seg, depZone);
      const times = bookedTimes(seg, zones);
      const local = localMinuteKey(seg.departs, depZone);
      if (!uid || !times || !local) return;
      const { carrier, number } = normaliseFlight(seg.airline, seg.flightNumber);
      out.push({
        segmentId: segmentIdOf(legNo, si),
        flight: {
          flightUid: uid,
          carrier,
          flightNumber: number,
          from: seg.from.toUpperCase(),
          to: seg.to.toUpperCase(),
          bookedDepartureLocal: local,
          ...(seg.arrives ? { bookedArrivalLocal: seg.arrives } : {}),
          bookedDepartureAt: times.departureAt,
          ...(times.arrivalAt ? { bookedArrivalAt: times.arrivalAt } : {}),
          timeBasis: times.basis,
        },
      });
    });
  });
  return out;
}
