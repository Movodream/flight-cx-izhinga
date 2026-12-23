import { z } from 'zod';

export interface AirlineInfo {
  code: string;
  name: string;
  /** An Indian airline, or a foreign one. */
  kind: 'indian' | 'foreign';
}

/**
 * Airlines the team commonly checks customers in with. Web check-in is done by a person on the
 * airline's own website, so this list only gives codes their names. Any other airline code is
 * accepted too and is shown by its code.
 */
const CATALOG = [
  { code: '6E', name: 'IndiGo', kind: 'indian' },
  { code: 'AI', name: 'Air India', kind: 'indian' },
  { code: 'IX', name: 'Air India Express', kind: 'indian' },
  { code: 'QP', name: 'Akasa Air', kind: 'indian' },
  { code: 'SG', name: 'SpiceJet', kind: 'indian' },
  { code: 'S5', name: 'Star Air', kind: 'indian' },
  { code: '9I', name: 'Alliance Air', kind: 'indian' },
  { code: 'IC', name: 'Fly91', kind: 'indian' },
  { code: 'EK', name: 'Emirates', kind: 'foreign' },
  { code: 'QR', name: 'Qatar Airways', kind: 'foreign' },
  { code: 'EY', name: 'Etihad Airways', kind: 'foreign' },
  { code: 'SQ', name: 'Singapore Airlines', kind: 'foreign' },
  { code: 'TG', name: 'Thai Airways', kind: 'foreign' },
  { code: 'LH', name: 'Lufthansa', kind: 'foreign' },
  { code: 'BA', name: 'British Airways', kind: 'foreign' },
  { code: 'AF', name: 'Air France', kind: 'foreign' },
  { code: 'KL', name: 'KLM', kind: 'foreign' },
  { code: 'TK', name: 'Turkish Airlines', kind: 'foreign' },
  { code: 'SV', name: 'Saudia', kind: 'foreign' },
  { code: 'GF', name: 'Gulf Air', kind: 'foreign' },
  { code: 'WY', name: 'Oman Air', kind: 'foreign' },
  { code: 'KU', name: 'Kuwait Airways', kind: 'foreign' },
  { code: 'MH', name: 'Malaysia Airlines', kind: 'foreign' },
  { code: 'CX', name: 'Cathay Pacific', kind: 'foreign' },
  { code: 'VS', name: 'Virgin Atlantic', kind: 'foreign' },
  { code: 'UA', name: 'United Airlines', kind: 'foreign' },
  { code: 'AA', name: 'American Airlines', kind: 'foreign' },
  { code: 'DL', name: 'Delta Air Lines', kind: 'foreign' },
  { code: 'AC', name: 'Air Canada', kind: 'foreign' },
  { code: 'QF', name: 'Qantas', kind: 'foreign' },
  { code: 'TR', name: 'Scoot', kind: 'foreign' },
  { code: 'AK', name: 'AirAsia', kind: 'foreign' },
  { code: 'FZ', name: 'flydubai', kind: 'foreign' },
  { code: 'G9', name: 'Air Arabia', kind: 'foreign' },
] as const satisfies readonly AirlineInfo[];

/**
 * Each airline's own web check-in page, taken from the airline's official website (checked on
 * 22 Dec 2026). The team opens it to check a customer in by hand. An airline missing here has no
 * link yet: the dashboard says so instead of guessing. Alliance Air (9I) is left out until its
 * page can be confirmed.
 */
const CHECKIN_URL: Record<string, string> = {
  '6E': 'https://www.goindigo.in/web-check-in.html',
  AI: 'https://www.airindia.com/in/en/manage/web-checkin.html',
  IX: 'https://www.airindiaexpress.com/checkin-home',
  QP: 'https://www.akasaair.com/check-in/web-check-in',
  SG: 'https://book.spicejet.com/SearchWebCheckin.aspx',
  S5: 'https://starair.in/Home/CheckIn',
  IC: 'https://fly91.in/WebCheckIn/web/checkin',
  EK: 'https://www.emirates.com/ae/english/manage-booking/online-check-in/',
  QR: 'https://cki.qatarairways.com/cki/',
  EY: 'https://www.etihad.com/en-us/manage/check-in',
  SQ: 'https://www.singaporeair.com/en_UK/my/travel-info/check-in/online-mobile-checkin/',
  TG: 'https://www.thaiairways.com/en-us/content/check-in/',
  LH: 'https://www.lufthansa.com/us/en/online-check-in-info',
  BA: 'https://www.britishairways.com/travel/olcilandingpageauthreq/public/en_us',
  AF: 'https://wwws.airfrance.in/check-in',
  KL: 'https://www.klm.com/check-in',
  TK: 'https://www.turkishairlines.com/en-us/flights/manage-booking/',
  SV: 'https://www.saudia.com/travel-with-saudia/manage/web-check-in',
  GF: 'https://www.gulfair.com/flying-with-us/before-you-travel/check-in',
  WY: 'https://www.omanair.com/in/en/check-in',
  KU: 'https://kuwaitairways.com/en/online-check-in',
  MH: 'https://www.malaysiaairlines.com/in/en/travel-info/check-in.html',
  CX: 'https://www.cathaypacific.com/mb/',
  VS: 'https://www.virginatlantic.com/PCCOciWeb/findBy',
  UA: 'https://www.united.com/en/us/checkin',
  AA: 'https://www.aa.com/reservation/flightCheckInViewReservationsAccess.do',
  DL: 'https://www.delta.com/us/en/check-in-security/overview',
  AC: 'https://www.aircanada.com/home/us/en/aco/checkin',
  QF: 'https://www.qantas.com/en-us/manage-booking/check-in',
  TR: 'https://checkin.flyscoot.com/',
  AK: 'https://www.airasia.com/check-in/',
  FZ: 'https://www.flydubai.com/en/flying-with-us/check-in/online-check-in/',
  G9: 'https://www.airarabia.com/en/check-in/online-check-in',
};
/** The airline's official web check-in page, or undefined when none is saved. */
export const airlineCheckinUrl = (code: string): string | undefined =>
  CHECKIN_URL[code.trim().toUpperCase()];

export type CheckinAirline = string;
export const AIRLINE_CATALOG: readonly AirlineInfo[] = CATALOG;
/** A 2 or 3 character airline code, like 6E or SG. */
export const airlineCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,3}$/, 'Use the 2 or 3 character airline code');

export const CHECKIN_STATUSES = ['waiting', 'completed', 'cancelled'] as const;
export type CheckinStatus = (typeof CHECKIN_STATUSES)[number];

/** Short, non-sensitive codes explaining why a job is not completed. */
export const CHECKIN_REASONS = ['MANUAL_CHECKIN'] as const;
export type CheckinReason = (typeof CHECKIN_REASONS)[number];

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

export const checkinRequestSchema = z.object({
  airline: airlineCodeSchema,
  /** Booking reference (PNR). Six letters or digits. */
  pnr: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{5,8}$/, 'Enter the booking reference (5 to 8 letters or digits)'),
  /** Email address or last name, whichever the airline asks for. */
  contact: z.string().trim().min(2, 'Enter the email or last name').max(120),
  /** Reference that links the boarding pass to the customer, for example the iZhinga booking ID. */
  customerRef: z.string().trim().min(1, 'Enter a customer reference').max(64),
  customerName: z.string().trim().min(1, 'Enter the customer name').max(100),
  passengerLabel: optionalText(80),
  route: z.preprocess(
    (v) => (typeof v === 'string' ? blankToUndefined(v.trim().toUpperCase()) : v),
    z
      .string()
      .regex(/^[A-Z]{3}-[A-Z]{3}$/, 'Use airport codes like DEL-BOM')
      .optional(),
  ),
  travelDate: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31')
      .optional(),
  ),
});

/**
 * Changes to a check-in that is still waiting. Anything left out stays as it is. A blank
 * reference or contact keeps the stored one, because the stored values are never shown again.
 */
const trimmed = (max: number) => z.string().trim().max(max).optional();
const editFlightSchema = z
  .object({
    airline: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,3}$/, 'Use the airline code, like SG'),
    flightNumber: z.string().trim().max(8),
    from: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Use a 3-letter airport code'),
    fromTerminal: trimmed(8),
    departs: z.string().trim().min(1, 'Enter the departure time').max(40),
    to: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Use a 3-letter airport code'),
    toTerminal: trimmed(8),
    arrives: trimmed(40),
    fareClass: trimmed(4),
  })
  .strict();
const editPassengerSchema = z
  .object({
    title: trimmed(10),
    firstName: z.string().trim().min(1, 'Enter the first name').max(60),
    lastName: z.string().trim().min(1, 'Enter the last name').max(60),
    paxType: z.string().trim().toUpperCase().max(4).default('ADT'),
    dateOfBirth: trimmed(30),
    ticketNumber: trimmed(30),
    nationality: trimmed(3),
    passportNumber: trimmed(20),
    passportExpiry: trimmed(30),
    passportCountry: trimmed(3),
  })
  .strict();

/** The status a dashboard user sets by hand. */
export const checkinStatusChangeSchema = z.object({ status: z.enum(CHECKIN_STATUSES) }).strict();

export const checkinUpdateSchema = z
  .object({
    airline: airlineCodeSchema.optional(),
    pnr: z.preprocess(
      (v) => (typeof v === 'string' ? blankToUndefined(v.trim().toUpperCase()) : v),
      z
        .string()
        .regex(/^[A-Z0-9]{5,8}$/, 'Enter the booking reference (5 to 8 letters or digits)')
        .optional(),
    ),
    contact: z.preprocess(blankToUndefined, z.string().trim().min(2).max(120).optional()),
    customerName: z.string().trim().min(1, 'Enter the customer name').max(100).optional(),
    /** An empty string clears the value. */
    passengerLabel: z.string().trim().max(80).optional(),
    route: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
      z
        .string()
        .regex(/^([A-Z]{3}-[A-Z]{3})?$/, 'Use airport codes like DEL-BOM')
        .optional(),
    ),
    travelDate: z
      .string()
      .trim()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use a date like 2026-12-31')
      .optional(),
    /** The reseller's reference. An empty string clears it. */
    altPnr: z.string().trim().max(12).optional(),
    /** An empty string clears it. */
    phone: z.string().trim().max(20).optional(),
    email: z.string().trim().max(120).optional(),
    cabinClass: z.string().trim().max(30).optional(),
    airlineName: z.string().trim().max(60).optional(),
    flightStatus: z.string().trim().max(30).optional(),
    adults: z.number().int().min(0).max(9).optional(),
    children: z.number().int().min(0).max(9).optional(),
    infants: z.number().int().min(0).max(9).optional(),
    /** The whole list of flights. Replaces what is stored. */
    flights: z.array(editFlightSchema).min(1, 'Keep at least one flight').max(6).optional(),
    /** The whole list of travellers. Replaces what is stored. */
    passengers: z.array(editPassengerSchema).max(9).optional(),
  })
  .strict();

export const checkinListQuerySchema = z.object({
  status: z.enum(CHECKIN_STATUSES).optional(),
  /** "declined" lists only bookings whose customer did not agree to web check-in. */
  consent: z.enum(['declined']).optional(),
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .optional(),
});

/** Jobs a person may finish by hand: the ones still waiting for the team. */
export const MANUAL_ELIGIBLE_STATUSES: readonly CheckinStatus[] = ['waiting'];

/** Largest boarding pass file a person can upload by hand. */
export const MANUAL_PASS_MAX_BYTES = 10 * 1024 * 1024;

/** Booking details shown to a person who has to check a customer in by hand. */
export interface CheckinBookingDetailsDto {
  pnr: string;
  contact: string;
  /** The reseller's reference, when it differs from the airline's. */
  altPnr?: string;
  phone?: string;
  email?: string;
  /** What the app sent about the booking, when this check-in came from the app. */
  trip?: {
    tripKind: 'domestic' | 'international';
    journeyLeg: 'ONWARD' | 'RETURN';
    airlineName?: string;
    cabinClass?: string;
    flightStatus?: string;
    isLcc: boolean;
    adults: number;
    children: number;
    infants: number;
    consentAt: string;
    timesSent: number;
  };
  flights?: Array<{
    airline: string;
    flightNumber: string;
    from: string;
    fromTerminal?: string;
    departs: string;
    to: string;
    toTerminal?: string;
    arrives?: string;
    fareClass?: string;
  }>;
  passengers?: Array<{
    title?: string;
    firstName: string;
    lastName: string;
    paxType: string;
    dateOfBirth?: string;
    ticketNumber?: string;
    nationality?: string;
    passportNumber?: string;
    passportExpiry?: string;
    passportCountry?: string;
  }>;
}

export interface BoardingPassDto {
  id: string;
  fileName: string;
  sizeBytes: number;
  passengerLabel?: string;
  /** True when a person uploaded it after checking in by hand. */
  manual?: boolean;
  createdAt: string;
}

export interface CheckinJobDto {
  id: string;
  airline: CheckinAirline;
  status: CheckinStatus;
  reason?: CheckinReason;
  customerRef: string;
  customerName: string;
  passengerLabel?: string;
  route?: string;
  travelDate?: string;
  /** Masked booking reference, for recognition only. */
  bookingHint: string;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  /** True when a person finished this check-in by hand. */
  manual?: boolean;
  passes: BoardingPassDto[];
}

/** A booking leg the customer did not agree to check in. Shown read-only: there is no job. */
export interface DeclinedBookingDto {
  /** The app's booking id. */
  bookingId: string;
  journeyLeg: 'ONWARD' | 'RETURN';
  customerName: string;
  airline: string;
  route?: string;
  travelDate?: string;
  receivedAt: string;
}

export interface CheckinOverviewDto {
  storageReady: boolean;
  keyReady: boolean;
}

export const boardingPassListQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  airline: airlineCodeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .optional(),
});

/** One stored boarding pass with the check-in it came from. */
export interface BoardingPassRecordDto {
  id: string;
  airline: CheckinAirline;
  customerRef: string;
  customerName: string;
  passengerLabel?: string;
  route?: string;
  travelDate?: string;
  /** Masked booking reference, for recognition only. */
  bookingHint?: string;
  fileName: string;
  sizeBytes: number;
  /** True when a person uploaded it after checking in by hand. */
  manual?: boolean;
  /** When the check-in finished. */
  checkedInAt: string;
  /** When the pass will be deleted automatically. */
  expiresAt: string;
}
