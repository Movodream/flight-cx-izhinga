import { retentionDeadline } from '@izhinga/contracts';
import type { Types } from 'mongoose';
import { withTransaction } from '../connection';
import { BoardingPassModel, type BoardingPassRecord } from '../models/boarding-pass';
import { CheckinJobModel } from '../models/checkin-job';
import { FlightBookingModel, type FlightBookingRecord } from '../models/flight-booking';
import { recordAudit } from './admin';

/**
 * Bookings stored before the deletion date existed get one worked out from their own flights.
 * Returns how many were updated.
 */
export async function backfillPurgeDates(limit: number): Promise<number> {
  const rows = await FlightBookingModel.find({ purgeAfter: { $exists: false } }, { legs: 1 })
    .limit(limit)
    .lean<Array<Pick<FlightBookingRecord, '_id' | 'legs'>>>();
  const now = new Date();
  for (const b of rows) {
    await FlightBookingModel.updateOne(
      { _id: b._id, purgeAfter: { $exists: false } },
      { $set: { purgeAfter: retentionDeadline(b.legs, now) } },
    );
  }
  return rows.length;
}

export interface DueBooking {
  _id: Types.ObjectId;
  bookingId: string;
  jobIds: Types.ObjectId[];
}

/** Bookings whose deletion time has passed, oldest first. */
export async function listDueBookings(now: Date, limit: number): Promise<DueBooking[]> {
  const rows = await FlightBookingModel.find(
    { purgeAfter: { $lte: now } },
    { bookingId: 1, legs: 1 },
  )
    .sort({ purgeAfter: 1 })
    .limit(limit)
    .lean<Array<Pick<FlightBookingRecord, '_id' | 'bookingId' | 'legs'>>>();
  return rows.map((b) => ({
    _id: b._id,
    bookingId: b.bookingId,
    jobIds: b.legs.map((l) => l.jobId).filter((x): x is Types.ObjectId => Boolean(x)),
  }));
}

/** Every check-in job that belongs to a booking, including ones an earlier send replaced. */
async function jobIdsOf(b: DueBooking): Promise<Types.ObjectId[]> {
  const extra = await CheckinJobModel.find({ customerRef: b.bookingId }, { _id: 1 }).lean<
    Array<{ _id: Types.ObjectId }>
  >();
  const all = new Map([...b.jobIds, ...extra.map((e) => e._id)].map((id) => [String(id), id]));
  return [...all.values()];
}

/** The stored boarding passes of a due booking. Their files must be deleted before the records. */
export async function passesOfBooking(b: DueBooking): Promise<BoardingPassRecord[]> {
  const ids = await jobIdsOf(b);
  return BoardingPassModel.find({ jobId: { $in: ids } }).lean<BoardingPassRecord[]>();
}

/**
 * Deletes a booking with its check-in jobs and boarding pass records, and writes one audit entry
 * that holds only counts. Call it AFTER the pass files are gone. It does nothing if the booking
 * was sent again and its deletion time moved into the future in the meantime.
 */
export async function purgeBooking(b: DueBooking, now: Date): Promise<boolean> {
  return withTransaction(async (session) => {
    const gone = await FlightBookingModel.deleteOne(
      { _id: b._id, purgeAfter: { $lte: now } },
      { session },
    );
    if (gone.deletedCount === 0) return false;
    const ids = await jobIdsOf(b);
    const passes = await BoardingPassModel.deleteMany({ jobId: { $in: ids } }, { session });
    const jobs = await CheckinJobModel.deleteMany({ _id: { $in: ids } }, { session });
    await recordAudit(
      {
        actorId: null,
        action: 'booking.expire',
        outcome: 'success',
        requestId: `retention-${String(b._id)}`,
        resourceType: 'flight_booking',
        resourceId: b.bookingId,
        detail: { jobs: jobs.deletedCount, passes: passes.deletedCount },
      },
      session,
    );
    return true;
  });
}
