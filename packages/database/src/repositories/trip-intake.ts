import { retentionDeadline } from '@izhinga/contracts';
import type { Types } from 'mongoose';
import { withTransaction } from '../connection';
import { BoardingPassModel } from '../models/boarding-pass';
import { CheckinJobModel, type CheckinJobRecord } from '../models/checkin-job';
import {
  FlightBookingModel,
  type FlightBookingLeg,
  type FlightBookingRecord,
} from '../models/flight-booking';
import { recordAudit } from './admin';

export interface IntakeLeg {
  plain: Omit<FlightBookingLeg, 'sealed' | 'jobId'>;
  sealed: string;
  /** Present when this leg can be checked in at all (ticketed, known airline, has a reference). */
  job?: {
    airline: string;
    fingerprint: string;
    bookingHint: string;
    customerName: string;
    passengerLabel?: string;
    route: string;
    travelDate?: string;
  };
}

export interface IntakeInput {
  bookingId: string;
  tripKind: 'domestic' | 'international';
  /** Undefined means "unchanged". The first call for a booking must set it. */
  consent: boolean | undefined;
  legs: IntakeLeg[];
  clientId: Types.ObjectId;
  requestId: string;
}

export interface IntakeResult {
  created: boolean;
  revision: number;
  consent: boolean;
  consentChanged: boolean;
  jobsCreated: number;
  jobsUpdated: number;
  jobsCancelled: number;
}

export class ConsentRequiredError extends Error {
  constructor() {
    super('consent required');
    this.name = 'ConsentRequiredError';
  }
}

/**
 * Stores or updates a booking from the app. Everything is kept whatever the consent says; the
 * consent only decides whether a check-in job exists. The latest call wins, except that a missing
 * consent leaves the stored one alone.
 */
export async function storeFlightBooking(input: IntakeInput): Promise<IntakeResult> {
  return withTransaction(async (session) => {
    const existing = await FlightBookingModel.findOne({ bookingId: input.bookingId }, null, {
      session,
    }).lean<FlightBookingRecord>();
    if (!existing && input.consent === undefined) throw new ConsentRequiredError();

    const consent = input.consent ?? existing!.consent.webCheckin;
    const consentChanged = existing !== null && consent !== existing.consent.webCheckin;
    const result: IntakeResult = {
      created: !existing,
      revision: (existing?.revision ?? 0) + 1,
      consent,
      consentChanged,
      jobsCreated: 0,
      jobsUpdated: 0,
      jobsCancelled: 0,
    };

    const jobOf = async (leg: IntakeLeg) => {
      const before = existing?.legs.find((l) => l.journeyLeg === leg.plain.journeyLeg);
      const job = before?.jobId
        ? await CheckinJobModel.findById(before.jobId, null, { session }).lean<CheckinJobRecord>()
        : null;
      return { before, job };
    };

    const legs: FlightBookingLeg[] = [];
    for (const leg of input.legs) {
      const { before, job } = await jobOf(leg);
      let jobId = before?.jobId;
      const wanted = consent && leg.job !== undefined;
      const live = job !== null && job.status === 'waiting';

      if (wanted && leg.job) {
        const fields = {
          sealed: leg.sealed,
          bookingHint: leg.job.bookingHint,
          customerName: leg.job.customerName,
          route: leg.job.route,
          ...(leg.job.passengerLabel ? { passengerLabel: leg.job.passengerLabel } : {}),
          ...(leg.job.travelDate ? { travelDate: leg.job.travelDate } : {}),
        };
        if (live && job) {
          await CheckinJobModel.updateOne({ _id: job._id }, { $set: fields }, { session });
          result.jobsUpdated += 1;
        } else if (!job || job.status === 'cancelled') {
          const doc = new CheckinJobModel({
            airline: leg.job.airline,
            fingerprint: leg.job.fingerprint,
            customerRef: input.bookingId,
            ...fields,
            // The team checks in by hand on the airline's site.
            status: 'waiting',
            reason: 'MANUAL_CHECKIN',
            createdBy: input.clientId,
          });
          await doc.save({ session });
          jobId = doc._id;
          result.jobsCreated += 1;
        }
        // A finished job is left alone: the check-in already happened.
      } else if (job && job.status === 'waiting') {
        await CheckinJobModel.updateOne(
          { _id: job._id },
          { $set: { status: 'cancelled', finishedAt: new Date() }, $unset: { sealed: 1 } },
          { session },
        );
        result.jobsCancelled += 1;
      }
      legs.push({ ...leg.plain, sealed: leg.sealed, ...(jobId ? { jobId } : {}) });
    }

    // A leg that disappeared from the request keeps its cancelled job state.
    for (const old of existing?.legs ?? []) {
      if (legs.some((l) => l.journeyLeg === old.journeyLeg) || !old.jobId) continue;
      const res = await CheckinJobModel.updateOne(
        { _id: old.jobId, status: 'waiting' },
        { $set: { status: 'cancelled', finishedAt: new Date() }, $unset: { sealed: 1 } },
        { session },
      );
      result.jobsCancelled += res.modifiedCount;
      legs.push(old);
    }

    await FlightBookingModel.updateOne(
      { bookingId: input.bookingId },
      {
        $set: {
          tripKind: input.tripKind,
          legs,
          purgeAfter: retentionDeadline(
            legs.map((l) => ({
              segments: l.segments,
              ...(l.travelDate ? { travelDate: l.travelDate } : {}),
            })),
            new Date(),
          ),
          revision: result.revision,
          consent: {
            webCheckin: consent,
            at: consentChanged || !existing ? new Date() : existing.consent.at,
            clientId: consentChanged || !existing ? input.clientId : existing.consent.clientId,
          },
        },
      },
      { upsert: true, session },
    );

    await recordAudit(
      {
        actorId: input.clientId,
        action: 'trip.intake',
        outcome: 'success',
        requestId: input.requestId,
        resourceType: 'flight_booking',
        resourceId: input.bookingId,
        detail: {
          created: result.created,
          legs: legs.length,
          consent,
          jobsCreated: result.jobsCreated,
          jobsCancelled: result.jobsCancelled,
        },
      },
      session,
    );
    if (consentChanged) {
      await recordAudit(
        {
          actorId: input.clientId,
          action: 'trip.consent_change',
          outcome: 'success',
          requestId: input.requestId,
          resourceType: 'flight_booking',
          resourceId: input.bookingId,
          detail: { from: !consent, to: consent },
        },
        session,
      );
    }
    return result;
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
  return FlightBookingModel.find({})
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
  consent: boolean;
  journeyLeg: 'ONWARD' | 'RETURN';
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
        consent: '$consent.webCheckin',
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
