import type { FlightBookingLeg } from '@izhinga/database';
import { instant } from './current-airport';

export interface HotelStop {
  /** The airport of the city the traveller is at, or heading to. */
  iata: string;
  /** before_departure: nothing has left yet. departed: a flight out of the previous stop has left. */
  reason: 'before_departure' | 'departed';
  /** The leg of the flight that has left. Present when the reason is "departed". */
  afterLegNo?: number;
  /** True when this stop is where the trip started, so the traveller is going home. */
  homeBound: boolean;
  /** Where the stay starts (the flight's arrival date) and where it ends, if a next flight is known. */
  arrivalDate: string;
  nextDepartureDate: string | null;
}

interface Seg {
  legNo: number;
  from: string;
  to: string;
  departs: string;
  arrives?: string;
}

const flatten = (legs: FlightBookingLeg[]): Seg[] =>
  legs
    .map((l, i) => ({ l, no: l.legNo ?? (l.journeyLeg === 'RETURN' ? 2 : i + 1) }))
    .sort((a, b) => a.no - b.no)
    .flatMap(({ l, no }) =>
      l.segments.map((s) => ({
        legNo: no,
        from: s.from,
        to: s.to,
        departs: s.departs,
        ...(s.arrives ? { arrives: s.arrives } : {}),
      })),
    );

const dateOf = (local: string) => local.slice(0, 10);

/**
 * Which city the hotels are for. They follow the traveller: before anything has left, the city of the
 * first flight's destination; after a flight has left a stop, the destination of that flight. So
 * Amritsar → Delhi → Dubai gives Delhi until the Delhi flight leaves, then Dubai.
 */
export function hotelStop(
  legs: FlightBookingLeg[],
  nowMs: number,
  countryOf: (iata: string) => string | undefined,
): HotelStop | null {
  const segs = flatten(legs);
  const first = segs[0];
  if (!first) return null;
  let index = 0;
  let departed = false;
  segs.forEach((s, i) => {
    const at = instant(s.departs, countryOf(s.from));
    if (at !== null && at <= nowMs) {
      index = i;
      departed = true;
    }
  });
  const seg = segs[index]!;
  const next = segs[index + 1];
  return {
    iata: seg.to,
    reason: departed ? 'departed' : 'before_departure',
    ...(departed ? { afterLegNo: seg.legNo } : {}),
    homeBound: seg.to === first.from,
    arrivalDate: dateOf(seg.arrives ?? seg.departs),
    nextDepartureDate: next ? dateOf(next.departs) : null,
  };
}

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Today's date in India. The hotel search cannot price a night that has already passed. */
export const todayInIndia = (nowMs: number) =>
  new Date(nowMs + 330 * 60_000).toISOString().slice(0, 10);

export interface Stay {
  check_in: string;
  check_out: string;
  nights: number;
  /** False when the stay is priced for 1 night because no later flight tells us when it ends. */
  check_out_known: boolean;
}

/**
 * Check-in is the arrival date (today at the earliest, if the traveller is already there). Check-out
 * is the next flight's departure date. With no next flight, or one the same day, the hotel search
 * still needs a later check-out, so the stay is priced for 1 night and marked as not known.
 */
export function stayFor(stop: HotelStop, nowMs: number): Stay {
  const today = todayInIndia(nowMs);
  const checkIn = stop.arrivalDate < today ? today : stop.arrivalDate;
  const out = stop.nextDepartureDate;
  if (out && out > checkIn) {
    return {
      check_in: checkIn,
      check_out: out,
      nights: daysBetween(checkIn, out),
      check_out_known: true,
    };
  }
  return {
    check_in: checkIn,
    check_out: addDays(checkIn, 1),
    nights: 1,
    check_out_known: false,
  };
}

const norm = (v: string) =>
  v
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Whether the hotel already booked with the trip covers this stay, so none is suggested. */
export function linkedHotelCovers(
  linked: { city?: string; checkInDate?: string; checkOutDate?: string } | undefined,
  city: string,
  stay: Stay,
): boolean {
  if (!linked?.city || !linked.checkInDate || !linked.checkOutDate) return false;
  const a = norm(linked.city);
  const b = norm(city);
  if (!a || !b || !(a.includes(b) || b.includes(a))) return false;
  const from = linked.checkInDate.slice(0, 10);
  const to = linked.checkOutDate.slice(0, 10);
  return stay.check_out_known
    ? from <= stay.check_in && to >= stay.check_out
    : from <= stay.check_in && to > stay.check_in;
}

/** One room for every 2 adults. Children and infants share the first room. */
export function roomsFor(adults: number, children: number, infants: number, childAges?: number[]) {
  const a = Math.max(1, adults);
  const rooms = Math.ceil(a / 2);
  return Array.from({ length: rooms }, (_, i) => ({
    adults: i === rooms - 1 ? a - 2 * (rooms - 1) : 2,
    children: i === 0 ? children + infants : 0,
    // Ages are not kept with the booking, so every child is priced as a child of the same age.
    childrenAges:
      i === 0
        ? [
            ...Array<number>(infants).fill(1),
            ...(childAges && childAges.length === children
              ? childAges
              : Array<number>(children).fill(CHILD_AGE)),
          ]
        : [],
  }));
}
export const CHILD_AGE = 8;
