import { retentionDeadline } from '@izhinga/contracts';
import type { ClientSession, Types } from 'mongoose';
import { withTransaction } from '../connection';
import { NotFoundError } from '../errors';
import { BoardingPassModel } from '../models/boarding-pass';
import { CheckinJobModel, type CheckinJobRecord } from '../models/checkin-job';
import {
  FlightBookingModel,
  type FlightBookingLeg,
  type FlightBookingRecord,
  type LegJobSeed,
} from '../models/flight-booking';
import { recordAudit } from './admin';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A cancelled booking is kept this long with nothing but its id and status. */
const CANCELLED_KEEP_MS = DAY_MS;

/** The position a leg takes in the trip. Records from before legNo existed use their order. */
const legKey = (l: Pick<FlightBookingLeg, 'legNo' | 'journeyLeg'>, index: number) =>
  l.legNo ?? (l.journeyLeg === 'RETURN' ? 2 : index + 1);

/** Dates in a booking are airport-local; a flight "today" in India time has not left yet. */
const indiaToday = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export interface IntakeLeg {
  plain: Omit<FlightBookingLeg, 'sealed' | 'jobId' | 'jobSeed'>;
  sealed: string;
  /** Present when this leg can be checked in at all (ticketed, known airline, has a reference). */
  seed?: LegJobSeed;
}

export interface IntakeInput {
  bookingId: string;
  bookingStatus: 'confirmed' | 'rescheduled';
  tripKind: 'domestic' | 'international';
  tripType: 'one_way' | 'round_trip' | 'multi_city';
  userId?: string;
  bookedAt?: Date;
  linkedHotel?: { city?: string; checkInDate?: string; checkOutDate?: string; name?: string };
  legs: IntakeLeg[];
  clientId: Types.ObjectId;
  requestId: string;
}

export interface IntakeResult {
  created: boolean;
  revision: number;
  /** null until FLT-02 has recorded a yes or no. */
  consent: boolean | null;
  purgeAfter: Date;
  jobsCreated: number;
  jobsUpdated: number;
  jobsCancelled: number;
}

export interface SyncResult {
  legs: FlightBookingLeg[];
  created: number;
  updated: number;
  cancelled: number;
}

const cancelWaiting = (ids: Types.ObjectId[], session: ClientSession) =>
  CheckinJobModel.updateMany(
    { _id: { $in: ids }, status: 'waiting' },
    { $set: { status: 'cancelled', finishedAt: new Date() }, $unset: { sealed: 1 } },
    { session },
  );

/**
 * Makes the check-in tasks match the booking. A task exists for a leg only when the customer
 * agreed, the leg could be checked in, and its flight has not left. The same rules run when a
 * booking is sent again and when consent is recorded. A finished task is never touched.
 * One read finds every earlier task; the writes are one per leg.
 */
export async function syncCheckinJobs(args: {
  session: ClientSession;
  bookingId: string;
  consent: boolean;
  legs: FlightBookingLeg[];
  previous: FlightBookingLeg[];
  clientId: Types.ObjectId;
}): Promise<SyncResult> {
  const { session, bookingId, consent, previous, clientId } = args;
  const today = indiaToday();
  const result: SyncResult = { legs: [], created: 0, updated: 0, cancelled: 0 };

  const ids = previous.map((l) => l.jobId).filter((x): x is Types.ObjectId => Boolean(x));
  const jobs = new Map(
    (ids.length
      ? await CheckinJobModel.find({ _id: { $in: ids } }, null, { session }).lean<
          CheckinJobRecord[]
        >()
      : []
    ).map((j) => [String(j._id), j]),
  );
  const before = new Map(previous.map((l, i) => [legKey(l, i), l]));

  for (const [i, leg] of args.legs.entries()) {
    const key = legKey(leg, i);
    const prior = before.get(key);
    before.delete(key);
    let jobId = prior?.jobId ?? leg.jobId;
    const job = jobId ? jobs.get(String(jobId)) : undefined;
    const seed = leg.jobSeed;
    const wanted = consent && seed !== undefined && !(leg.travelDate && leg.travelDate < today);

    if (wanted && seed) {
      const fields = {
        sealed: leg.sealed,
        bookingHint: seed.bookingHint,
        customerName: seed.customerName,
        route: leg.route,
        ...(seed.passengerLabel ? { passengerLabel: seed.passengerLabel } : {}),
        ...(leg.travelDate ? { travelDate: leg.travelDate } : {}),
      };
      if (job && job.status === 'waiting') {
        await CheckinJobModel.updateOne({ _id: job._id }, { $set: fields }, { session });
        result.updated += 1;
      } else if (!job || job.status === 'cancelled') {
        const doc = new CheckinJobModel({
          airline: seed.airline,
          fingerprint: seed.fingerprint,
          customerRef: bookingId,
          ...fields,
          // The team checks in by hand on the airline's site.
          status: 'waiting',
          reason: 'MANUAL_CHECKIN',
          createdBy: clientId,
        });
        await doc.save({ session });
        jobId = doc._id;
        result.created += 1;
      }
      // A finished task is left alone: the check-in already happened.
    } else if (job && job.status === 'waiting') {
      await cancelWaiting([job._id], session);
      result.cancelled += 1;
    }
    const { jobId: _old, ...rest } = leg;
    void _old;
    result.legs.push({ ...rest, legNo: key, ...(jobId ? { jobId } : {}) });
  }

  // A leg the booking no longer has: its waiting task is cancelled.
  const gone = [...before.values()].map((l) => l.jobId).filter((x): x is Types.ObjectId => !!x);
  if (gone.length) {
    const res = await cancelWaiting(gone, session);
    result.cancelled += res.modifiedCount;
  }
  return result;
}

/**
 * Stores or replaces a booking sent by the booking backend. Everything is kept; consent only
 * decides whether a check-in task exists, and it comes from FLT-02, never from this call. The
 * latest send wins.
 */
export async function storeFlightBooking(input: IntakeInput): Promise<IntakeResult> {
  return withTransaction(async (session) => {
    const existing = await FlightBookingModel.findOne({ bookingId: input.bookingId }, null, {
      session,
    }).lean<FlightBookingRecord>();

    const consent = existing?.consent?.webCheckin ?? null;
    const incoming: FlightBookingLeg[] = input.legs.map((l) => ({
      ...l.plain,
      sealed: l.sealed,
      ...(l.seed ? { jobSeed: l.seed } : {}),
    }));
    const synced = await syncCheckinJobs({
      session,
      bookingId: input.bookingId,
      consent: consent === true,
      legs: incoming,
      previous: existing?.legs ?? [],
      clientId: input.clientId,
    });

    const revision = (existing?.revision ?? 0) + 1;
    const purgeAfter = retentionDeadline(
      synced.legs.map((l) => ({
        segments: l.segments,
        ...(l.travelDate ? { travelDate: l.travelDate } : {}),
      })),
      new Date(),
    );
    // What an earlier send had and this one does not: the latest send is the whole truth.
    const unset: Record<string, 1> = {
      ...(input.userId ? {} : { userId: 1 }),
      ...(input.bookedAt ? {} : { bookedAt: 1 }),
      ...(input.linkedHotel ? {} : { linkedHotel: 1 }),
    };
    await FlightBookingModel.updateOne(
      { bookingId: input.bookingId },
      {
        $set: {
          bookingStatus: input.bookingStatus,
          tripKind: input.tripKind,
          tripType: input.tripType,
          legs: synced.legs,
          purgeAfter,
          revision,
          ...(input.userId ? { userId: input.userId } : {}),
          ...(input.bookedAt ? { bookedAt: input.bookedAt } : {}),
          ...(input.linkedHotel ? { linkedHotel: input.linkedHotel } : {}),
        },
        ...(Object.keys(unset).length ? { $unset: unset } : {}),
      },
      { upsert: true, session },
    );

    await recordAudit(
      {
        actorId: input.clientId,
        action: existing ? 'booking.update' : 'booking.create',
        outcome: 'success',
        requestId: input.requestId,
        resourceType: 'flight_booking',
        resourceId: input.bookingId,
        detail: {
          status: input.bookingStatus,
          legs: synced.legs.length,
          consent: consent === null ? 'not_recorded' : consent,
          jobsCreated: synced.created,
          jobsCancelled: synced.cancelled,
        },
      },
      session,
    );
    return {
      created: !existing,
      revision,
      consent,
      purgeAfter,
      jobsCreated: synced.created,
      jobsUpdated: synced.updated,
      jobsCancelled: synced.cancelled,
    };
  });
}

/**
 * Cancels a booking. Waiting check-in tasks are cancelled, every sealed traveller detail is erased
 * at once (the legs go), and the booking keeps only its id and the word "cancelled" for 24 hours,
 * so the app is told "cancelled" and not "unknown". Cancelling twice changes nothing.
 */
export async function cancelFlightBooking(input: {
  bookingId: string;
  clientId: Types.ObjectId;
  requestId: string;
}): Promise<{ revision: number; purgeAfter: Date; alreadyCancelled: boolean }> {
  return withTransaction(async (session) => {
    const existing = await FlightBookingModel.findOne({ bookingId: input.bookingId }, null, {
      session,
    }).lean<FlightBookingRecord>();
    if (!existing) throw new NotFoundError();
    if (existing.bookingStatus === 'cancelled' && existing.purgeAfter) {
      return {
        revision: existing.revision,
        purgeAfter: existing.purgeAfter,
        alreadyCancelled: true,
      };
    }
    // Every task of this booking, including ones an earlier send replaced.
    const res = await CheckinJobModel.updateMany(
      { customerRef: input.bookingId, status: 'waiting' },
      { $set: { status: 'cancelled', finishedAt: new Date() } },
      { session },
    );
    await CheckinJobModel.updateMany(
      { customerRef: input.bookingId },
      { $unset: { sealed: 1 } },
      { session },
    );
    const revision = existing.revision + 1;
    const purgeAfter = new Date(Date.now() + CANCELLED_KEEP_MS);
    await FlightBookingModel.updateOne(
      { _id: existing._id },
      {
        $set: { bookingStatus: 'cancelled', legs: [], revision, purgeAfter },
        // The customer id stays for the 24 hours, so the app can still be told "cancelled" and only the owner can ask.
        $unset: { bookedAt: 1, linkedHotel: 1 },
      },
      { session },
    );
    await recordAudit(
      {
        actorId: input.clientId,
        action: 'booking.cancel',
        outcome: 'success',
        requestId: input.requestId,
        resourceType: 'flight_booking',
        resourceId: input.bookingId,
        detail: { jobsCancelled: res.modifiedCount },
      },
      session,
    );
    return { revision, purgeAfter, alreadyCancelled: false };
  });
}

export class BookingCancelledError extends Error {
  constructor() {
    super('booking cancelled');
    this.name = 'BookingCancelledError';
  }
}

export interface ConsentLegResult {
  legNo: number;
  route: string;
  task: 'open' | 'cancelled' | 'done' | 'none';
  reason?:
    | 'not_ticketed'
    | 'no_airline_reference'
    | 'no_traveller'
    | 'flight_departed'
    | 'consent_withdrawn'
    | 'not_eligible';
}

export interface ConsentResult {
  consent: boolean;
  changed: boolean;
  recordedAt: Date;
  legs: ConsentLegResult[];
}

/** What each leg's check-in task is now, and for a leg with none, why. One read for all tasks. */
async function describeLegs(
  legs: FlightBookingLeg[],
  consent: boolean,
  session: ClientSession,
): Promise<ConsentLegResult[]> {
  const ids = legs.map((l) => l.jobId).filter((x): x is Types.ObjectId => Boolean(x));
  const jobs = new Map(
    (ids.length
      ? await CheckinJobModel.find({ _id: { $in: ids } }, { status: 1 }, { session }).lean<
          Array<Pick<CheckinJobRecord, '_id' | 'status'>>
        >()
      : []
    ).map((j) => [String(j._id), j.status]),
  );
  const today = indiaToday();
  return legs.map((l, i) => {
    const base = { legNo: legKey(l, i), route: l.route };
    const status = l.jobId ? jobs.get(String(l.jobId)) : undefined;
    if (status === 'waiting') return { ...base, task: 'open' as const };
    if (status === 'completed') return { ...base, task: 'done' as const };
    if (status === 'cancelled') return { ...base, task: 'cancelled' as const };
    const reason: ConsentLegResult['reason'] = !consent
      ? 'consent_withdrawn'
      : !l.ticketed
        ? 'not_ticketed'
        : l.needs.includes('pnr')
          ? 'no_airline_reference'
          : l.needs.includes('passengers')
            ? 'no_traveller'
            : l.travelDate && l.travelDate < today
              ? 'flight_departed'
              : 'not_eligible';
    return { ...base, task: 'none' as const, reason };
  });
}

/**
 * Records the customer's yes or no to web check-in for a whole booking, and makes the check-in
 * tasks match it. The same answer again changes nothing. A finished check-in is never undone.
 */
export async function recordConsent(input: {
  bookingId: string;
  consent: boolean;
  clientId: Types.ObjectId;
  requestId: string;
}): Promise<ConsentResult> {
  return withTransaction(async (session) => {
    const booking = await FlightBookingModel.findOne({ bookingId: input.bookingId }, null, {
      session,
    }).lean<FlightBookingRecord>();
    if (!booking) throw new NotFoundError();
    if (booking.bookingStatus === 'cancelled') throw new BookingCancelledError();

    const before = booking.consent?.webCheckin;
    if (before === input.consent && booking.consent) {
      return {
        consent: input.consent,
        changed: false,
        recordedAt: booking.consent.at,
        legs: await describeLegs(booking.legs, input.consent, session),
      };
    }

    const synced = await syncCheckinJobs({
      session,
      bookingId: input.bookingId,
      consent: input.consent,
      legs: booking.legs,
      previous: booking.legs,
      clientId: input.clientId,
    });
    const at = new Date();
    await FlightBookingModel.updateOne(
      { _id: booking._id },
      {
        $set: {
          legs: synced.legs,
          consent: { webCheckin: input.consent, at, clientId: input.clientId },
        },
      },
      { session },
    );
    await recordAudit(
      {
        actorId: input.clientId,
        action: 'booking.consent',
        outcome: 'success',
        requestId: input.requestId,
        resourceType: 'flight_booking',
        resourceId: input.bookingId,
        detail: {
          from: before === undefined ? 'not_recorded' : before,
          to: input.consent,
          jobsCreated: synced.created,
          jobsCancelled: synced.cancelled,
        },
      },
      session,
    );
    return {
      consent: input.consent,
      changed: true,
      recordedAt: at,
      legs: await describeLegs(synced.legs, input.consent, session),
    };
  });
}

export interface TripStatus {
  booking: FlightBookingRecord;
  jobs: Map<string, Pick<CheckinJobRecord, 'status' | 'manual' | 'finishedAt'>>;
  passes: Array<{
    _id: Types.ObjectId;
    jobId: Types.ObjectId;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    createdAt: Date;
  }>;
}

/** The stored booking alone, with no check-in tasks or passes. For readers that only need the trip. */
export async function getBooking(bookingId: string): Promise<FlightBookingRecord | null> {
  return FlightBookingModel.findOne({ bookingId }).lean<FlightBookingRecord>();
}

/** The booking without its sealed traveller details: enough to read flights and check-in state. */
export async function getBookingLite(bookingId: string): Promise<FlightBookingRecord | null> {
  return FlightBookingModel.findOne(
    { bookingId },
    { 'legs.sealed': 0 },
  ).lean<FlightBookingRecord>();
}

export async function getTripStatus(bookingId: string): Promise<TripStatus | null> {
  const booking = await FlightBookingModel.findOne({ bookingId }).lean<FlightBookingRecord>();
  if (!booking) return null;
  const ids = booking.legs.map((l) => l.jobId).filter((x): x is Types.ObjectId => Boolean(x));
  const jobs = await CheckinJobModel.find(
    { _id: { $in: ids } },
    { status: 1, manual: 1, finishedAt: 1 },
  ).lean<Array<Pick<CheckinJobRecord, '_id' | 'status' | 'manual' | 'finishedAt'>>>();
  const passes = await BoardingPassModel.find(
    { jobId: { $in: ids } },
    { jobId: 1, fileName: 1, contentType: 1, sizeBytes: 1, createdAt: 1 },
  )
    .sort({ _id: 1 })
    .lean<TripStatus['passes']>();
  return { booking, jobs: new Map(jobs.map((j) => [String(j._id), j])), passes };
}

export async function getTripPass(bookingId: string, passId: string) {
  const booking = await FlightBookingModel.findOne({ bookingId }, { legs: 1 }).lean<
    Pick<FlightBookingRecord, 'legs'>
  >();
  if (!booking) return null;
  const pass = await BoardingPassModel.findById(passId).lean();
  if (!pass) return null;
  return booking.legs.some((l) => l.jobId && String(l.jobId) === String(pass.jobId)) ? pass : null;
}

/** Every stored booking, newest first, whatever the consent. */
export async function listBookings(limit: number) {
  return FlightBookingModel.find({ bookingStatus: { $ne: 'cancelled' } })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .lean<FlightBookingRecord[]>();
}

/** Bookings whose customer said no to web check-in, newest first. They have no job. */
export async function listDeclinedBookings(limit: number) {
  return FlightBookingModel.find({ 'consent.webCheckin': false })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .lean<FlightBookingRecord[]>();
}

/** The stored booking and leg that a check-in job was made from, when the app sent it. */
export async function getLegForJob(jobId: string) {
  const booking = await FlightBookingModel.findOne({
    'legs.jobId': jobId,
  }).lean<FlightBookingRecord>();
  const leg = booking?.legs.find((l) => l.jobId && String(l.jobId) === jobId);
  return booking && leg ? { booking, leg } : null;
}

export interface LegOnDate {
  bookingId: string;
  tripKind: 'domestic' | 'international';
  /** null until the app has sent the customer's yes or no. */
  consent: boolean | null;
  journeyLeg: string;
  airlineCode: string;
  airlineName?: string;
  route: string;
  /** First flight of the leg. */
  first: {
    flightNumber: string;
    from: string;
    fromTerminal?: string;
    to: string;
    departs: string;
  };
  job?: {
    _id: Types.ObjectId;
    status: 'waiting' | 'completed' | 'cancelled';
    customerName: string;
    passengerLabel?: string;
    bookingHint: string;
  };
}

/**
 * Ticketed legs whose travel date is `date` (YYYY-MM-DD), earliest departure first. One pass in
 * the database: match on the indexed date, unwind to the legs, join each leg's check-in job by its
 * id, and return only plain fields. Sealed traveller details are never read here.
 */
export async function listLegsOnDate(
  date: string,
  opts: { includeDeclined: boolean; limit: number },
): Promise<LegOnDate[]> {
  const rows = await FlightBookingModel.aggregate<LegOnDate>([
    {
      $match: {
        'legs.travelDate': date,
        ...(opts.includeDeclined ? {} : { 'consent.webCheckin': true }),
      },
    },
    { $unwind: '$legs' },
    { $match: { 'legs.travelDate': date, 'legs.ticketed': true } },
    { $addFields: { firstSegment: { $arrayElemAt: ['$legs.segments', 0] } } },
    { $sort: { 'firstSegment.departs': 1, bookingId: 1 } },
    { $limit: opts.limit },
    {
      $lookup: {
        from: 'checkin_jobs',
        localField: 'legs.jobId',
        foreignField: '_id',
        pipeline: [{ $project: { status: 1, customerName: 1, passengerLabel: 1, bookingHint: 1 } }],
        as: 'jobs',
      },
    },
    {
      $project: {
        _id: 0,
        bookingId: 1,
        tripKind: 1,
        consent: { $ifNull: ['$consent.webCheckin', null] },
        journeyLeg: '$legs.journeyLeg',
        airlineCode: '$legs.airlineCode',
        airlineName: '$legs.airlineName',
        route: '$legs.route',
        first: {
          flightNumber: '$firstSegment.flightNumber',
          from: '$firstSegment.from',
          fromTerminal: '$firstSegment.fromTerminal',
          to: '$firstSegment.to',
          departs: '$firstSegment.departs',
        },
        job: { $arrayElemAt: ['$jobs', 0] },
      },
    },
  ]);
  return rows.filter((r) => r.first.departs);
}
