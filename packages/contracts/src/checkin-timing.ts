import { z } from 'zod';
import { airlineCodeSchema } from './checkin';

/**
 * When each airline's web check-in opens and closes, relative to departure.
 *
 * Taken from the airlines' own websites and checked on 24 Dec 2026. A rule is `confirmed` only when
 * the airline's own page states it. Where airlines' pages and other sources disagree, or only
 * third-party sites give a figure, `confirmed` is false and the safer value is kept: the later
 * opening and the earlier closing, so the team never plans around a window that may not exist.
 * Airlines change these. The dashboard says so, and links to the airline's own page.
 */
export interface TimingRule {
  /** Minutes before departure when web check-in opens. null: open from the time of booking. */
  opensMinutesBefore: number | null;
  /** Minutes before departure when web check-in closes. */
  closesMinutesBefore: number;
  /** True when the airline's own website states this. */
  confirmed: boolean;
  /** What differs by route or airport, or why this is not confirmed. */
  note?: string;
}

export interface AirlineTiming {
  code: string;
  /** Set for an airline the team added. Built-in airlines take their name from the catalogue. */
  name?: string;
  kind?: 'indian' | 'foreign';
  /** The airline's web check-in page, when the team saved one. */
  checkinUrl?: string;
  /** Rule for flights inside one country. Foreign airlines that do not fly them have none. */
  domestic?: TimingRule;
  /** Rule for international flights. */
  international?: TimingRule;
  /** The airline only flies inside India: there is no international rule to save. */
  domesticOnly?: boolean;
  /** The airline checks every traveller in by itself: there is no web check-in to do. */
  autoCheckin?: boolean;
  note?: string;
}

const h = (hours: number) => hours * 60;

export const CHECKIN_TIMING_CHECKED_ON = '2026-12-24';

const TIMING: readonly AirlineTiming[] = [
  // ---- Indian airlines ----
  {
    code: '6E',
    domestic: { opensMinutesBefore: h(48), closesMinutesBefore: 60, confirmed: true },
    international: { opensMinutesBefore: h(24), closesMinutesBefore: 75, confirmed: true },
  },
  {
    code: 'AI',
    domestic: { opensMinutesBefore: h(48), closesMinutesBefore: 60, confirmed: true },
    international: { opensMinutesBefore: h(48), closesMinutesBefore: h(2), confirmed: true },
    note: 'Web check-in is not offered on Air India flights numbered AI 010 to AI 399 and AI 900 to AI 999.',
  },
  {
    code: 'IX',
    domestic: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: h(2),
      confirmed: false,
      note: 'Only third-party sites give this. The airline page could not be read.',
    },
    international: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: h(2),
      confirmed: false,
      note: 'Only third-party sites give this. The airline page could not be read.',
    },
  },
  {
    code: 'QP',
    domestic: { opensMinutesBefore: h(48), closesMinutesBefore: 60, confirmed: true },
    international: { opensMinutesBefore: h(48), closesMinutesBefore: 60, confirmed: true },
  },
  {
    code: 'SG',
    domestic: {
      opensMinutesBefore: null,
      closesMinutesBefore: 60,
      confirmed: true,
      note: 'SpiceJet says web check-in works any time after booking, up to 60 minutes before departure.',
    },
    international: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: 75,
      confirmed: true,
      note: 'For flights leaving India. One line on the airline page says 60 minutes; the earlier 75 is used.',
    },
  },
  {
    code: 'S5',
    domesticOnly: true,
    domestic: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'Sources differ on closing, from 45 minutes to 2 hours.',
    },
  },
  {
    code: '9I',
    domesticOnly: true,
    domestic: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: h(2),
      confirmed: true,
      note: 'The airline FAQ says 2 hours. Its travel guide page says 1 hour.',
    },
  },
  {
    code: 'IC',
    domesticOnly: true,
    autoCheckin: true,
    domestic: {
      opensMinutesBefore: null,
      closesMinutesBefore: 25,
      confirmed: true,
      note: 'Fly91 checks passengers in automatically and issues the boarding pass at booking. The boarding gate closes 25 minutes before departure.',
    },
    note: 'No web check-in is needed.',
  },

  // ---- Foreign airlines (international flights) ----
  {
    code: 'EK',
    international: { opensMinutesBefore: h(48), closesMinutesBefore: 90, confirmed: true },
  },
  {
    code: 'QR',
    international: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: 90,
      confirmed: true,
      note: 'Flights to or from the United States open 24 hours before.',
    },
  },
  {
    code: 'EY',
    international: {
      opensMinutesBefore: h(30),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'Opening is stated by the airline. Closing is 60 minutes in economy, 45 in business and first, and 2 hours for US flights, from other sources.',
    },
  },
  {
    code: 'SQ',
    international: { opensMinutesBefore: h(48), closesMinutesBefore: 90, confirmed: true },
  },
  {
    code: 'TG',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 90,
      confirmed: false,
      note: 'The airline pages differ by country: 24 or 48 hours before. The later one is kept.',
    },
  },
  {
    code: 'LH',
    international: {
      opensMinutesBefore: h(30),
      closesMinutesBefore: 45,
      confirmed: false,
      note: 'Opening is 30 hours. Closing is set by the departure airport; 45 minutes is the usual.',
    },
  },
  {
    code: 'BA',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'Opening is 24 hours. Closing is 60 minutes on long-haul and 45 on short-haul, and varies by airport.',
    },
  },
  {
    code: 'AF',
    international: {
      opensMinutesBefore: h(30),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'Opening is 30 hours (24 from the US). Closing varies by airport, from 40 to 60 minutes.',
    },
  },
  {
    code: 'KL',
    international: {
      opensMinutesBefore: h(30),
      closesMinutesBefore: 60,
      confirmed: true,
      note: 'Flights to or from the United States open 24 hours before. Some airports close earlier.',
    },
  },
  {
    code: 'TK',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 90,
      confirmed: true,
      note: 'Some airports close earlier.',
    },
  },
  {
    code: 'SV',
    international: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'Mostly third-party sites. Some say 90 minutes for international flights.',
    },
  },
  {
    code: 'GF',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 90,
      confirmed: false,
      note: 'Sources say 24 or 48 hours to open and 60 or 90 minutes to close. The safer values are kept.',
    },
  },
  {
    code: 'WY',
    international: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'Opening is stated by the airline. Closing varies by source, from 60 minutes to 2 hours.',
    },
  },
  {
    code: 'KU',
    international: { opensMinutesBefore: h(24), closesMinutesBefore: h(3), confirmed: true },
  },
  {
    code: 'MH',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 90,
      confirmed: true,
      note: 'The India page says 24 hours. Other countries’ pages say 48.',
    },
  },
  {
    code: 'CX',
    international: {
      opensMinutesBefore: h(48),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'Closing is 60 minutes. Opening is from other sources: 48 hours, or 24 for US flights.',
    },
  },
  {
    code: 'VS',
    international: { opensMinutesBefore: h(24), closesMinutesBefore: 70, confirmed: true },
  },
  {
    code: 'UA',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 60,
      confirmed: false,
      note: 'The airline page does not state the international closing time.',
    },
  },
  {
    code: 'AA',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 90,
      confirmed: false,
      note: 'Online check-in closes 90 minutes before international flights, from other sources. The airport minimum is 60.',
    },
  },
  {
    code: 'DL',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 60,
      confirmed: true,
      note: 'Some airports close earlier.',
    },
  },
  {
    code: 'AC',
    international: { opensMinutesBefore: h(24), closesMinutesBefore: 60, confirmed: true },
  },
  {
    code: 'QF',
    international: {
      opensMinutesBefore: h(24),
      closesMinutesBefore: 90,
      confirmed: false,
      note: 'Airline pages differ: 90 minutes on one, 2 hours on another.',
    },
  },
  {
    code: 'TR',
    international: { opensMinutesBefore: h(48), closesMinutesBefore: 90, confirmed: true },
  },
  { code: 'AK', note: 'No reliable figure found. Check the AirAsia page for each flight.' },
  {
    code: 'FZ',
    international: { opensMinutesBefore: h(48), closesMinutesBefore: 75, confirmed: true },
  },
  { code: 'G9', note: 'No reliable figure found. Check the Air Arabia page for each flight.' },
];

const BY_CODE = new Map(TIMING.map((t) => [t.code, t]));

export const AIRLINE_TIMING: readonly AirlineTiming[] = TIMING;

export function airlineTiming(code: string): AirlineTiming | undefined {
  return BY_CODE.get(code.trim().toUpperCase());
}

export type CheckinWindowState =
  /** No rule saved for this airline and trip type. */
  | 'unknown'
  /** Web check-in is not open yet. */
  | 'not_open'
  | 'open'
  | 'closed'
  /** The airline checks passengers in itself. */
  | 'auto';

export interface CheckinWindow {
  state: CheckinWindowState;
  /** Local clock time at the departure airport, "YYYY-MM-DDTHH:mm". Absent when open from booking. */
  opensLocal?: string;
  closesLocal?: string;
  /** Minutes until the next change: until it opens (not_open) or closes (open). */
  minutesToChange?: number;
  rule?: TimingRule;
  /** True when the airport's time zone is not known, so the live state cannot be worked out. */
  clockUnknown?: boolean;
}

const WALL =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

/** Parses "2027-01-11T06:30:00" (and a trailing zone, if any) into a clock reading in UTC fields. */
function readWall(text: string): { ms: number; offsetMin: number | null } | null {
  const m = WALL.exec(text.trim());
  if (!m) return null;
  const ms = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  const z = m[6];
  if (!z) return { ms, offsetMin: null };
  if (z === 'Z') return { ms, offsetMin: 0 };
  const sign = z.startsWith('-') ? -1 : 1;
  const digits = z.slice(1).replace(':', '');
  return { ms, offsetMin: sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) };
}

function formatWall(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16);
}

/**
 * Works out the window for one flight.
 *
 * `departs` is the departure time as the app sent it: the clock at the departure airport. The
 * opening and closing times are shown on that same clock, so they need no time zone. Whether the
 * window is open right now does need one: pass the departure airport's UTC offset in minutes at
 * that moment (`airportOffsetMinutes`), or leave it out and the live state is not worked out.
 */
export function checkinWindow(input: {
  airline: string;
  /** The airline's rules as saved, if the caller has them. Falls back to the built-in rules. */
  timing?: AirlineTiming | undefined;
  international: boolean;
  departs: string;
  nowMs: number;
  airportOffsetMinutes?: number | null;
}): CheckinWindow {
  const timing = input.timing ?? airlineTiming(input.airline);
  if (timing?.autoCheckin)
    return { state: 'auto', ...(timing.domestic ? { rule: timing.domestic } : {}) };
  const rule = input.international ? timing?.international : timing?.domestic;
  if (!rule) return { state: 'unknown' };
  const dep = readWall(input.departs);
  if (!dep) return { state: 'unknown', rule };

  const opens = rule.opensMinutesBefore === null ? null : dep.ms - rule.opensMinutesBefore * 60_000;
  const closes = dep.ms - rule.closesMinutesBefore * 60_000;
  const base = {
    rule,
    ...(opens === null ? {} : { opensLocal: formatWall(opens) }),
    closesLocal: formatWall(closes),
  };

  // The airport's clock now: the offset written on the time, else the one the caller knows.
  const offset = dep.offsetMin ?? input.airportOffsetMinutes ?? null;
  if (offset === null) return { state: 'unknown', ...base, clockUnknown: true };
  const nowWall = input.nowMs + offset * 60_000;
  if (nowWall >= closes) return { state: 'closed', ...base };
  if (opens !== null && nowWall < opens) {
    return { state: 'not_open', ...base, minutesToChange: Math.ceil((opens - nowWall) / 60_000) };
  }
  return { state: 'open', ...base, minutesToChange: Math.floor((closes - nowWall) / 60_000) };
}

/**
 * Airports whose country has one time zone all year, so the country gives the zone. A country
 * with several zones (the US, Australia, Canada, Russia, Brazil) is left out on purpose: its
 * airports show the opening and closing clock times, without a live state.
 */
export const COUNTRY_TIME_ZONE: Readonly<Record<string, string>> = {
  IN: 'Asia/Kolkata',
  AE: 'Asia/Dubai',
  QA: 'Asia/Qatar',
  SA: 'Asia/Riyadh',
  KW: 'Asia/Kuwait',
  OM: 'Asia/Muscat',
  BH: 'Asia/Bahrain',
  SG: 'Asia/Singapore',
  TH: 'Asia/Bangkok',
  MY: 'Asia/Kuala_Lumpur',
  LK: 'Asia/Colombo',
  NP: 'Asia/Kathmandu',
  BD: 'Asia/Dhaka',
  MV: 'Indian/Maldives',
  HK: 'Asia/Hong_Kong',
  TR: 'Europe/Istanbul',
  GB: 'Europe/London',
  FR: 'Europe/Paris',
  DE: 'Europe/Berlin',
  NL: 'Europe/Amsterdam',
  IT: 'Europe/Rome',
  ES: 'Europe/Madrid',
  CH: 'Europe/Zurich',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  VN: 'Asia/Ho_Chi_Minh',
};

/** The zone's UTC offset in minutes at an instant, or null for an unknown zone. */
export function zoneOffsetMinutes(zone: string, atMs: number): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(atMs));
    const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'));
    return Math.round((asUtc - Math.floor(atMs / 60_000) * 60_000) / 60_000);
  } catch {
    return null;
  }
}

/** One flight on the Check-in timing page. */
export interface TimingFlightDto {
  /** The airline's rules as saved, so the screen and the list agree. */
  timing?: AirlineTiming;
  bookingId: string;
  /** ONWARD, RETURN, or LEG_3 and up on a multi-city trip. */
  journeyLeg: string;
  airline: string;
  airlineName?: string;
  flightNumber?: string;
  route: string;
  from: string;
  to: string;
  fromTerminal?: string;
  /** Departure as the app sent it: the clock at the departure airport. */
  departs: string;
  international: boolean;
  /** The departure airport's UTC offset in minutes now, when its country has one zone. */
  airportOffsetMinutes: number | null;
  /** The customer's answer on web check-in: yes, no, or null while the app has not sent it. */
  consent: boolean | null;
  job?: {
    id: string;
    status: 'waiting' | 'completed' | 'cancelled';
    customerName: string;
    passengerLabel?: string;
    bookingHint: string;
  };
}

// ---------- editing the rules ----------

const noteSchema = z.string().trim().max(240);

const ruleSchema = z
  .object({
    /** Minutes before departure. null: open from booking. */
    opensMinutesBefore: z.number().int().min(1).max(14_400).nullable(),
    closesMinutesBefore: z.number().int().min(0).max(1440),
    confirmed: z.boolean(),
    note: noteSchema.optional(),
  })
  .refine((r) => r.opensMinutesBefore === null || r.closesMinutesBefore < r.opensMinutesBefore, {
    message: 'Check-in must close after it opens.',
    path: ['closesMinutesBefore'],
  });

const httpsUrl = z
  .string()
  .trim()
  .max(300)
  .url()
  .refine((u) => u.startsWith('https://'), 'Use an https link.');

const ruleFields = {
  domestic: ruleSchema.nullable(),
  international: ruleSchema.nullable(),
  domesticOnly: z.boolean().default(false),
  autoCheckin: z.boolean().default(false),
  note: noteSchema.optional(),
  checkinUrl: httpsUrl.nullable().optional(),
};

/** Saves the rules for an airline that exists (built in, or added earlier). */
export const timingRuleUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  kind: z.enum(['indian', 'foreign']).optional(),
  ...ruleFields,
});
export type TimingRuleUpdate = z.infer<typeof timingRuleUpdateSchema>;

/** Adds an airline that is not in the built-in list. */
export const timingRuleCreateSchema = z.object({
  code: airlineCodeSchema,
  name: z.string().trim().min(2).max(60),
  kind: z.enum(['indian', 'foreign']),
  ...ruleFields,
});
export type TimingRuleCreate = z.infer<typeof timingRuleCreateSchema>;

/**
 * One airline on the Check-in timing page. `source`: "default" is the built-in rule, "edited" is a
 * built-in airline the team changed, "added" is an airline the team added.
 */
export interface TimingRuleRowDto {
  code: string;
  name: string;
  kind: 'indian' | 'foreign';
  source: 'default' | 'edited' | 'added';
  timing: AirlineTiming;
  /** The airline's web check-in page: the one the team saved, else the built-in one. */
  checkinUrl?: string;
  updatedAt?: string;
}
