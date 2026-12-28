import type { Types } from 'mongoose';
import { withTransaction } from '../connection';
import { DuplicateError, InvalidStateError, NotFoundError } from '../errors';
import { BoardingPassModel, type BoardingPassRecord } from '../models/boarding-pass';
import { MANUAL_ELIGIBLE_STATUSES, retentionDeadline } from '@izhinga/contracts';
import { CheckinJobModel, type CheckinJobRecord } from '../models/checkin-job';
import { FlightBookingModel, type FlightBookingRecord } from '../models/flight-booking';
import { recordAudit } from './admin';

type Actor = { actorId: Types.ObjectId; requestId: string };

const escapeRegex = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isDuplicateKey = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;

export type NewCheckinJob = Pick<
  CheckinJobRecord,
  | 'airline'
  | 'fingerprint'
  | 'sealed'
  | 'bookingHint'
  | 'customerRef'
  | 'customerName'
  | 'passengerLabel'
  | 'route'
  | 'travelDate'
>;

export type CheckinJobWithPasses = CheckinJobRecord & { passes: BoardingPassRecord[] };

export async function createCheckinJob(
  fields: NewCheckinJob,
  actor: Actor,
): Promise<CheckinJobRecord> {
  try {
    return await withTransaction(async (session) => {
      const doc = new CheckinJobModel({
        ...fields,
        status: 'waiting',
        reason: 'MANUAL_CHECKIN',
        createdBy: actor.actorId,
      });
      await doc.save({ session });
      await recordAudit(
        {
          actorId: actor.actorId,
          action: 'checkin.create',
          outcome: 'success',
          requestId: actor.requestId,
          resourceType: 'checkin_job',
          resourceId: String(doc._id),
          detail: { airline: fields.airline },
        },
        session,
      );
      return doc.toObject() as CheckinJobRecord;
    });
  } catch (err) {
    throw isDuplicateKey(err) ? new DuplicateError() : err;
  }
}

export async function listCheckinJobs(filter: {
  status?: CheckinJobRecord['status'];
  q?: string;
  limit: number;
  cursor?: string;
}): Promise<{ items: CheckinJobWithPasses[]; nextCursor: string | null }> {
  const query: Record<string, unknown> = {};
  if (filter.cursor) query._id = { $lt: filter.cursor };
  if (filter.status) query.status = filter.status;
  if (filter.q) {
    const re = new RegExp(escapeRegex(filter.q), 'i');
    query.$or = [{ customerRef: re }, { customerName: re }, { passengerLabel: re }];
  }
  const rows = await CheckinJobModel.find(query)
    .sort({ _id: -1 })
    .limit(filter.limit + 1)
    .select('-sealed -fingerprint')
    .lean<CheckinJobRecord[]>();
  const hasMore = rows.length > filter.limit;
  const jobs = hasMore ? rows.slice(0, filter.limit) : rows;
  const passes = await BoardingPassModel.find({ jobId: { $in: jobs.map((j) => j._id) } })
    .sort({ _id: 1 })
    .lean<BoardingPassRecord[]>();
  const byJob = new Map<string, BoardingPassRecord[]>();
  for (const p of passes) {
    const k = String(p.jobId);
    byJob.set(k, [...(byJob.get(k) ?? []), p]);
  }
  const items = jobs.map((job) => ({ ...job, passes: byJob.get(String(job._id)) ?? [] }));
  return { items, nextCursor: hasMore ? String(jobs[jobs.length - 1]?._id) : null };
}

export type BoardingPassWithJob = BoardingPassRecord & {
  job?: Pick<CheckinJobRecord, 'route' | 'travelDate' | 'bookingHint' | 'finishedAt'>;
};

/** Stored boarding passes, newest first, with the route and dates of the check-in they came from. */
export async function listBoardingPasses(filter: {
  q?: string;
  airline?: string;
  limit: number;
  cursor?: string;
}): Promise<{ items: BoardingPassWithJob[]; nextCursor: string | null }> {
  const query: Record<string, unknown> = {};
  if (filter.cursor) query._id = { $lt: filter.cursor };
  if (filter.airline) query.airline = filter.airline;
  if (filter.q) {
    const re = new RegExp(escapeRegex(filter.q), 'i');
    query.$or = [{ customerRef: re }, { customerName: re }, { passengerLabel: re }];
  }
  const rows = await BoardingPassModel.find(query)
    .sort({ _id: -1 })
    .limit(filter.limit + 1)
    .lean<BoardingPassRecord[]>();
  const hasMore = rows.length > filter.limit;
  const page = hasMore ? rows.slice(0, filter.limit) : rows;
  // One query for every job on the page, never one per row.
  const jobs = await CheckinJobModel.find({ _id: { $in: page.map((p) => p.jobId) } })
    .select('route travelDate bookingHint finishedAt')
    .lean<CheckinJobRecord[]>();
  const byId = new Map(jobs.map((j) => [String(j._id), j]));
  const items = page.map((pass) => {
    const job = byId.get(String(pass.jobId));
    return job
      ? {
          ...pass,
          job: {
            route: job.route,
            travelDate: job.travelDate,
            bookingHint: job.bookingHint,
            finishedAt: job.finishedAt,
          },
        }
      : pass;
  });
  return { items, nextCursor: hasMore ? String(page[page.length - 1]?._id) : null };
}

export async function getBoardingPass(id: string): Promise<BoardingPassRecord> {
  const pass = await BoardingPassModel.findById(id).lean<BoardingPassRecord>();
  if (!pass) throw new NotFoundError();
  return pass;
}

/** A job a person may finish by hand, with its sealed booking details. */
export async function getCheckinJobForManual(id: string): Promise<CheckinJobRecord> {
  const job = await CheckinJobModel.findById(id).lean<CheckinJobRecord>();
  if (!job) throw new NotFoundError();
  if (!(MANUAL_ELIGIBLE_STATUSES as readonly string[]).includes(job.status)) {
    throw new InvalidStateError();
  }
  return job;
}

/**
 * Marks a waiting job as done because a person checked in by hand and uploaded the pass. The file
 * must already be stored. Only a job that is still waiting can be completed.
 */
export async function completeJobManually(
  job: Pick<
    CheckinJobRecord,
    '_id' | 'airline' | 'customerRef' | 'customerName' | 'passengerLabel'
  >,
  pass: Pick<BoardingPassRecord, 'objectKey' | 'fileName' | 'contentType' | 'sizeBytes' | 'sha256'>,
  actor: Actor,
): Promise<BoardingPassRecord> {
  return withTransaction(async (session) => {
    const res = await CheckinJobModel.updateOne(
      { _id: job._id, status: { $in: [...MANUAL_ELIGIBLE_STATUSES] } },
      {
        $set: { status: 'completed', finishedAt: new Date(), manual: true },
        $unset: { sealed: 1, reason: 1 },
      },
      { session },
    );
    if (res.matchedCount === 0) throw new InvalidStateError();
    const [doc] = await BoardingPassModel.create(
      [
        {
          ...pass,
          jobId: job._id,
          airline: job.airline,
          customerRef: job.customerRef,
          customerName: job.customerName,
          passengerLabel: job.passengerLabel,
          source: 'manual',
        },
      ],
      { session },
    );
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'checkin.manual_complete',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'checkin_job',
        resourceId: String(job._id),
        detail: { airline: job.airline },
      },
      session,
    );
    return doc!.toObject() as BoardingPassRecord;
  });
}

type PassActor = { actorId: Types.ObjectId | null; requestId: string };

/**
 * Forgets a boarding pass record and audits it. Call this only AFTER the stored file has been
 * deleted, so a failure can never leave a file in the bucket that nothing points to.
 * Returns false when the record was already gone.
 */
export async function removeBoardingPassRecord(
  pass: Pick<BoardingPassRecord, '_id' | 'airline'>,
  action: 'boarding_pass.delete' | 'boarding_pass.expire',
  actor: PassActor,
): Promise<boolean> {
  return withTransaction(async (session) => {
    const res = await BoardingPassModel.deleteOne({ _id: pass._id }, { session });
    if (res.deletedCount === 0) return false;
    await recordAudit(
      {
        actorId: actor.actorId,
        action,
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'boarding_pass',
        resourceId: String(pass._id),
        detail: { airline: pass.airline },
      },
      session,
    );
    return true;
  });
}

/** Boarding passes older than the cutoff, oldest first, for the retention sweep. */
export function listExpiredBoardingPasses(
  cutoff: Date,
  limit: number,
): Promise<BoardingPassRecord[]> {
  return BoardingPassModel.find({ createdAt: { $lt: cutoff } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean<BoardingPassRecord[]>();
}

async function moveJob(
  id: string,
  from: CheckinJobRecord['status'][],
  to: Partial<CheckinJobRecord>,
  unset: Record<string, 1>,
  action: string,
  actor: Actor,
  extraFilter: Record<string, unknown> = {},
): Promise<void> {
  await withTransaction(async (session) => {
    const res = await CheckinJobModel.updateOne(
      { _id: id, status: { $in: from }, ...extraFilter },
      { $set: to, $unset: unset },
      { session },
    );
    if (res.matchedCount === 0) {
      const exists = await CheckinJobModel.exists({ _id: id }).session(session);
      throw exists ? new InvalidStateError() : new NotFoundError();
    }
    await recordAudit(
      {
        actorId: actor.actorId,
        action,
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'checkin_job',
        resourceId: id,
      },
      session,
    );
  });
}

/** Stops a job that has not finished. The sealed booking details are discarded. */
export function cancelCheckinJob(id: string, actor: Actor): Promise<void> {
  return moveJob(
    id,
    ['waiting'],
    { status: 'cancelled', finishedAt: new Date() },
    { sealed: 1, reason: 1 },
    'checkin.cancel',
    actor,
  );
}

/**
 * Marks a waiting check-in as done without a boarding pass: the team checked the customer in on
 * the airline's site. The stored booking details are removed, as for any finished check-in.
 */
export function markCheckinDone(id: string, actor: Actor): Promise<void> {
  return moveJob(
    id,
    ['waiting'],
    { status: 'completed', finishedAt: new Date(), manual: true },
    { sealed: 1, reason: 1 },
    'checkin.mark_done',
    actor,
  );
}

/**
 * Puts a finished or cancelled check-in back to "waiting" (not done). The booking details are
 * restored from the stored booking when there is one. A check-in that still has a boarding pass
 * cannot be reopened: delete the pass first, so a waiting check-in never holds a finished pass.
 */
export async function reopenCheckin(id: string, actor: Actor): Promise<{ restored: boolean }> {
  return withTransaction(async (session) => {
    if (await BoardingPassModel.exists({ jobId: id }).session(session)) {
      throw new InvalidStateError();
    }
    const booking = await FlightBookingModel.findOne({ 'legs.jobId': id }).session(session).lean<{
      legs: Array<{ jobId?: Types.ObjectId; sealed: string }>;
      consent?: { webCheckin: boolean };
      bookingStatus?: string;
    }>();
    // A customer who withdrew consent, or a cancelled booking, cannot be checked in again.
    if (
      booking &&
      (booking.consent?.webCheckin === false || booking.bookingStatus === 'cancelled')
    ) {
      throw new InvalidStateError(
        booking.bookingStatus === 'cancelled'
          ? 'This booking was cancelled, so the check-in cannot be reopened.'
          : 'The customer withdrew consent for web check-in, so it cannot be reopened.',
      );
    }
    const sealed = booking?.legs.find((l) => l.jobId && String(l.jobId) === id)?.sealed;
    let res;
    try {
      res = await CheckinJobModel.updateOne(
        { _id: id, status: { $in: ['completed', 'cancelled'] } },
        {
          $set: { status: 'waiting', ...(sealed ? { sealed } : {}) },
          $unset: { finishedAt: 1, manual: 1, reason: 1 },
        },
        { session },
      );
    } catch (err) {
      // Another live check-in already exists for the same booking reference.
      if (isDuplicateKey(err)) throw new DuplicateError();
      throw err;
    }
    if (res.matchedCount === 0) {
      const exists = await CheckinJobModel.exists({ _id: id }).session(session);
      throw exists ? new InvalidStateError() : new NotFoundError();
    }
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'checkin.reopen',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'checkin_job',
        resourceId: id,
        detail: { restored: sealed ? 'yes' : 'no' },
      },
      session,
    );
    return { restored: Boolean(sealed) };
  });
}

export interface CheckinJobChanges {
  set: Partial<
    Pick<
      CheckinJobRecord,
      | 'airline'
      | 'customerName'
      | 'passengerLabel'
      | 'route'
      | 'travelDate'
      | 'sealed'
      | 'bookingHint'
    >
  >;
  /** Fields to remove, for example an emptied route. */
  unset: Array<'passengerLabel' | 'route' | 'travelDate'>;
  /** Names of the fields changed, for the activity log. Never values. */
  fields: string[];
  /** The same booking's leg in the stored booking, changed in the same transaction. */
  leg?: { set: Record<string, unknown>; unset: string[] };
}

/** Edits a check-in that is still waiting for the team. */
export async function updateCheckinJob(
  id: string,
  changes: CheckinJobChanges,
  actor: Actor,
): Promise<CheckinJobRecord> {
  return withTransaction(async (session) => {
    const update: Record<string, unknown> = {};
    if (Object.keys(changes.set).length > 0) update.$set = changes.set;
    if (changes.unset.length > 0) {
      update.$unset = Object.fromEntries(changes.unset.map((f) => [f, 1]));
    }
    const job = await CheckinJobModel.findOneAndUpdate({ _id: id, status: 'waiting' }, update, {
      new: true,
      session,
    }).lean<CheckinJobRecord>();
    if (!job) {
      const exists = await CheckinJobModel.exists({ _id: id }).session(session);
      throw exists ? new InvalidStateError() : new NotFoundError();
    }
    if (changes.leg) {
      const legUpdate: Record<string, unknown> = {};
      const set = Object.fromEntries(
        Object.entries(changes.leg.set).map(([k, v]) => [`legs.$[l].${k}`, v]),
      );
      if (Object.keys(set).length > 0) legUpdate.$set = set;
      if (changes.leg.unset.length > 0) {
        legUpdate.$unset = Object.fromEntries(changes.leg.unset.map((k) => [`legs.$[l].${k}`, 1]));
      }
      if (Object.keys(legUpdate).length > 0) {
        await FlightBookingModel.updateOne({ 'legs.jobId': job._id }, legUpdate, {
          arrayFilters: [{ 'l.jobId': job._id }],
          session,
        });
        // Changed flights move the day the booking is deleted.
        if ('segments' in changes.leg.set || 'travelDate' in changes.leg.set) {
          const b = await FlightBookingModel.findOne({ 'legs.jobId': job._id }, null, {
            session,
          }).lean<FlightBookingRecord>();
          if (b) {
            await FlightBookingModel.updateOne(
              { _id: b._id },
              { $set: { purgeAfter: retentionDeadline(b.legs, new Date()) } },
              { session },
            );
          }
        }
      }
    }
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'checkin.update',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'checkin_job',
        resourceId: id,
        detail: { fields: changes.fields.join(',') },
      },
      session,
    );
    return job;
  });
}

/**
 * Deletes a check-in record. A check-in that still has a boarding pass cannot be deleted: delete
 * the pass first, so no stored file is ever left without a record.
 */
export async function deleteCheckinJob(id: string, actor: Actor): Promise<void> {
  await withTransaction(async (session) => {
    if (await BoardingPassModel.exists({ jobId: id }).session(session)) {
      throw new InvalidStateError();
    }
    const res = await CheckinJobModel.deleteOne({ _id: id }, { session });
    if (res.deletedCount === 0) throw new NotFoundError();
    await recordAudit(
      {
        actorId: actor.actorId,
        action: 'checkin.delete',
        outcome: 'success',
        requestId: actor.requestId,
        resourceType: 'checkin_job',
        resourceId: id,
      },
      session,
    );
  });
}
