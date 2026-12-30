import { type CanonicalEvent, type FlightPatch } from '@izhinga/contracts';
import type { Types } from 'mongoose';
import { BookingFlightLinkModel } from '../models/booking-flight-link';
import { FlightChangeEventModel } from '../models/flight-change-event';
import { ProviderUsageModel } from '../models/provider-usage';
import { FlightEventInboxModel, type FlightEventInboxRecord } from '../models/flight-event-inbox';
import {
  FlightInstanceModel,
  type FlightInstanceRecord,
  type TrackingEnvironment,
} from '../models/flight-instance';
import {
  FlightMonitoringModel,
  type FlightMonitoringRecord,
  type FlightMonitoringState,
} from '../models/flight-monitoring';
import { FlightStatusSnapshotModel } from '../models/flight-status-snapshot';

type Env = TrackingEnvironment;
type Provider = 'mock' | 'cirium';
/** A change worth recording, worked out by the flight rules and stored once. */
export interface ChangeEventDraft {
  type: string;
  dedupeKey: string;
  detail?: Record<string, string | null>;
}

const HOUR = 3_600_000;
/** Flight records outlive the booking by this long, so a late correction still has a home. */
const KEEP_AFTER_BOOKING_MS = 48 * HOUR;
const INBOX_KEEP_MS = 30 * 24 * HOUR;
const LOCK_MS = 2 * 60_000;
/** After this many failed tries a flight is left for an operator. */
export const MAX_RETRIES = 5;

const isDuplicate = (e: unknown) => (e as { code?: number })?.code === 11000;

// ---------------------------------------------------------------- booking to flight links

export interface DesiredSegment {
  segmentId: string;
  flight: Omit<FlightInstanceRecord, 'environment' | 'purgeAfter' | 'createdAt' | 'updatedAt'>;
}

/**
 * Points each segment of a booking at its shared flight, creating the flight if it is new, and
 * releases links the booking no longer has. Safe to repeat: sending the same booking twice changes
 * nothing. The work is batched, so a booking costs a handful of database calls however many
 * segments it has. If two sends race and both try to create the same row, the loser reads again.
 */
export async function linkBookingFlights(args: {
  environment: Env;
  bookingId: string;
  segments: DesiredSegment[];
  bookingPurgeAfter: Date;
}): Promise<{ linked: number; released: number }> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await linkOnce(args);
    } catch (e) {
      if (!isDuplicate(e) || attempt >= 2) throw e;
    }
  }
}

async function linkOnce(args: {
  environment: Env;
  bookingId: string;
  segments: DesiredSegment[];
  bookingPurgeAfter: Date;
}): Promise<{ linked: number; released: number }> {
  const { environment, bookingId, segments, bookingPurgeAfter } = args;
  const flightKeep = new Date(bookingPurgeAfter.getTime() + KEEP_AFTER_BOOKING_MS);
  const flights = new Map(segments.map((s) => [s.flight.flightUid, s.flight]));
  const uids = [...flights.keys()];
  if (uids.length > 0) {
    await FlightInstanceModel.bulkWrite(
      [...flights.values()].flatMap(({ flightUid, ...rest }) => [
        {
          updateOne: {
            filter: { environment, flightUid },
            update: {
              $setOnInsert: { ...rest, flightUid, environment },
              $max: { purgeAfter: flightKeep },
            },
            upsert: true,
          },
        },
        // A flight stored earlier with assumed times is corrected once the airport's zone is known.
        // A time that was already exact is never touched.
        ...(rest.timeBasis === 'zone_known'
          ? [
              {
                updateOne: {
                  filter: { environment, flightUid, timeBasis: 'assumed_utc' as const },
                  update: {
                    $set: {
                      bookedDepartureAt: rest.bookedDepartureAt,
                      timeBasis: 'zone_known' as const,
                      ...(rest.bookedArrivalAt ? { bookedArrivalAt: rest.bookedArrivalAt } : {}),
                    },
                  },
                },
              },
            ]
          : []),
      ]),
      { ordered: false },
    );
    // Keep a flight's snapshot and monitoring as long as the flight itself.
    await Promise.all([
      FlightStatusSnapshotModel.updateMany(
        { environment, flightUid: { $in: uids } },
        { $max: { purgeAfter: flightKeep } },
      ),
      FlightMonitoringModel.updateMany(
        { environment, flightUid: { $in: uids } },
        { $max: { purgeAfter: flightKeep } },
      ),
    ]);
  }
  const existing = await BookingFlightLinkModel.find({ environment, bookingId }).lean();
  const byId = new Map(existing.map((l) => [l.segmentId, l]));
  const ops: Parameters<typeof BookingFlightLinkModel.bulkWrite>[0] = [];
  for (const s of segments) {
    const { flightUid } = s.flight;
    const cur = byId.get(s.segmentId);
    const where = { environment, bookingId, segmentId: s.segmentId };
    if (!cur) {
      ops.push({
        insertOne: {
          document: {
            ...where,
            flightUid,
            active: true,
            version: 1,
            purgeAfter: bookingPurgeAfter,
          },
        },
      });
    } else if (cur.flightUid !== flightUid) {
      ops.push({
        updateOne: {
          filter: where,
          update: {
            $set: { flightUid, active: true, purgeAfter: bookingPurgeAfter },
            $inc: { version: 1 },
          },
        },
      });
    } else if (!cur.active || cur.purgeAfter.getTime() !== bookingPurgeAfter.getTime()) {
      ops.push({
        updateOne: {
          filter: where,
          update: { $set: { active: true, purgeAfter: bookingPurgeAfter } },
        },
      });
    }
  }
  const keep = segments.map((s) => s.segmentId);
  const [, gone] = await Promise.all([
    ops.length > 0 ? BookingFlightLinkModel.bulkWrite(ops, { ordered: false }) : null,
    BookingFlightLinkModel.updateMany(
      { environment, bookingId, active: true, segmentId: { $nin: keep } },
      { $set: { active: false } },
    ),
  ]);
  return { linked: segments.length, released: gone.modifiedCount };
}

/** A cancelled booking no longer holds its flights. */
export async function releaseBookingFlights(environment: Env, bookingId: string): Promise<number> {
  const res = await BookingFlightLinkModel.updateMany(
    { environment, bookingId, active: true },
    { $set: { active: false } },
  );
  return res.modifiedCount;
}

// ---------------------------------------------------------------- snapshot

export interface SnapshotApplyResult {
  changed: string[];
  ignored: string[];
  /** The snapshot did not exist and now does. */
  created: boolean;
}

/**
 * Applies an update to a flight's snapshot with a version check, so two updates at once cannot
 * overwrite each other. The merge itself is the reducer's `applyPatch`, passed in to keep this file
 * free of provider logic.
 */
export async function applyToSnapshot(args: {
  environment: Env;
  flightUid: string;
  patch: FlightPatch;
  at: Date;
  source: 'MOCK' | 'CIRIUM';
  now: Date;
  merge: (
    current: { fields: Record<string, string | null>; fieldTimes: Record<string, string> },
    patch: FlightPatch,
    at: Date,
  ) => {
    next: { fields: Record<string, string | null>; fieldTimes: Record<string, string> };
    changed: string[];
    ignored: string[];
  };
  isTerminal: (status: string | null | undefined) => boolean;
  /** Turns what changed into the events to record. Left out, nothing is recorded. */
  describe?: (
    before: Record<string, string | null>,
    after: Record<string, string | null>,
    changed: string[],
  ) => ChangeEventDraft[];
}): Promise<SnapshotApplyResult> {
  const { environment, flightUid, patch, at, source, now, merge } = args;
  const flight = await FlightInstanceModel.findOne({ environment, flightUid }).lean();
  if (!flight) throw new Error('FLIGHT_NOT_FOUND');
  let created = false;
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 15 + Math.random() * 60));
    let snap = await FlightStatusSnapshotModel.findOne({ environment, flightUid }).lean();
    if (!snap) {
      try {
        await FlightStatusSnapshotModel.create({
          environment,
          flightUid,
          fields: {},
          fieldTimes: {},
          version: 1,
          source,
          sourceUpdatedAt: at,
          lastCheckedAt: now,
          purgeAfter: flight.purgeAfter,
        });
        created = true;
      } catch (e) {
        if (!isDuplicate(e)) throw e;
      }
      snap = await FlightStatusSnapshotModel.findOne({ environment, flightUid }).lean();
      if (!snap) continue;
    }
    const { next, changed, ignored } = merge(
      { fields: snap.fields ?? {}, fieldTimes: snap.fieldTimes ?? {} },
      patch,
      at,
    );
    const terminalNow = args.isTerminal(next.fields.operational_status);
    const res = await FlightStatusSnapshotModel.updateOne(
      { environment, flightUid, version: snap.version },
      {
        $set: {
          fields: next.fields,
          fieldTimes: next.fieldTimes,
          lastCheckedAt: now,
          source,
          ...(changed.length > 0 && at > snap.sourceUpdatedAt ? { sourceUpdatedAt: at } : {}),
          ...(terminalNow && !snap.terminalAt ? { terminalAt: now } : {}),
          ...(!terminalNow && snap.terminalAt ? { terminalAt: null } : {}),
        },
        $inc: { version: 1 },
      },
    );
    if (res.modifiedCount === 1) {
      const drafts =
        changed.length > 0 && args.describe
          ? args.describe(snap.fields ?? {}, next.fields, changed)
          : [];
      if (drafts.length > 0) {
        // Best effort: a failure here never undoes the snapshot, and a repeat is ignored by its key.
        await FlightChangeEventModel.insertMany(
          drafts.map((d) => ({
            environment,
            flightUid,
            type: d.type,
            dedupeKey: d.dedupeKey,
            occurredAt: at,
            ...(d.detail ? { detail: d.detail } : {}),
            purgeAfter: flight.purgeAfter,
          })),
          { ordered: false },
        ).catch(() => undefined);
      }
      return { changed, ignored, created };
    }
  }
  throw new Error('SNAPSHOT_CONFLICT');
}

// ---------------------------------------------------------------- webhook inbox

/** Stores a verified event once. A repeat of the same event reports `duplicate`. */
export async function storeInboxEvent(args: {
  environment: Env;
  event: CanonicalEvent;
  dedupeKey: string;
  now: Date;
}): Promise<{ id: Types.ObjectId | null; duplicate: boolean }> {
  try {
    const doc = await FlightEventInboxModel.create({
      environment: args.environment,
      provider: args.event.provider,
      dedupeKey: args.dedupeKey,
      receivedAt: args.now,
      sourceEventAt: new Date(args.event.source_event_at),
      event: args.event,
      state: 'pending',
      attempts: 0,
      expireAt: new Date(args.now.getTime() + INBOX_KEEP_MS),
    });
    return { id: doc._id, duplicate: false };
  } catch (e) {
    if (isDuplicate(e)) return { id: null, duplicate: true };
    throw e;
  }
}

/** Takes one event to work on. An event another worker holds, or one already done, is not taken. */
export async function claimInboxEvent(
  environment: Env,
  id: Types.ObjectId | null,
  now: Date,
): Promise<(FlightEventInboxRecord & { _id: Types.ObjectId }) | null> {
  const free: Record<string, unknown> = {
    environment,
    $or: [{ state: 'pending' }, { state: 'processing', lockUntil: { $lt: now } }],
    ...(id ? { _id: id } : {}),
  };
  return FlightEventInboxModel.findOneAndUpdate(
    free,
    {
      $set: { state: 'processing', lockUntil: new Date(now.getTime() + LOCK_MS) },
      $inc: { attempts: 1 },
    },
    { sort: { receivedAt: 1 }, returnDocument: 'after' },
  ).lean<(FlightEventInboxRecord & { _id: Types.ObjectId }) | null>();
}

export async function finishInboxEvent(
  id: Types.ObjectId,
  state: 'applied' | 'ignored' | 'quarantined' | 'pending',
  note: string | null,
  flightUid: string | null,
): Promise<void> {
  await FlightEventInboxModel.updateOne(
    { _id: id },
    { $set: { state, note, flightUid, lockUntil: null } },
  );
}

/** Which flight an event is about: by rule, then provider flight id, then our own id. */
export async function resolveEventFlight(
  environment: Env,
  event: CanonicalEvent,
): Promise<{ flightUid: string | null; conflict: boolean }> {
  const found = new Set<string>();
  if (event.provider_rule_id) {
    const m = await FlightMonitoringModel.findOne({
      environment,
      provider: event.provider,
      ruleId: event.provider_rule_id,
    }).lean();
    if (m) found.add(m.flightUid);
  }
  if (event.provider_flight_id) {
    const f = await FlightInstanceModel.findOne({
      environment,
      providerFlightId: event.provider_flight_id,
    }).lean();
    if (f) found.add(f.flightUid);
  }
  if (event.flight_uid) {
    const f = await FlightInstanceModel.findOne({
      environment,
      flightUid: event.flight_uid,
    }).lean();
    if (f) found.add(f.flightUid);
  }
  if (found.size > 1) return { flightUid: null, conflict: true };
  return { flightUid: [...found][0] ?? null, conflict: false };
}

export async function setProviderFlightId(
  environment: Env,
  flightUid: string,
  providerFlightId: string,
): Promise<void> {
  try {
    await FlightInstanceModel.updateOne(
      { environment, flightUid, providerFlightId: { $in: [null, providerFlightId] } },
      { $set: { providerFlightId } },
    );
  } catch (e) {
    // Another flight already holds this id: leave it, an operator can look.
    if (!isDuplicate(e)) throw e;
  }
}

// ---------------------------------------------------------------- monitoring

export interface Candidate {
  flight: FlightInstanceRecord;
}

/** Flights due to start monitoring: departing inside the window (or just gone), with a live booking. */
export async function listActivationCandidates(args: {
  environment: Env;
  provider: Provider;
  from: Date;
  to: Date;
  now: Date;
  limit: number;
}): Promise<FlightInstanceRecord[]> {
  const { environment, provider } = args;
  const flights = await FlightInstanceModel.find({
    environment,
    bookedDepartureAt: { $gte: args.from, $lte: args.to },
  })
    .sort({ bookedDepartureAt: 1 })
    .limit(args.limit * 3)
    .lean();
  if (flights.length === 0) return [];
  const uids = flights.map((f) => f.flightUid);
  const [live, mons] = await Promise.all([
    BookingFlightLinkModel.distinct('flightUid', {
      environment,
      flightUid: { $in: uids },
      active: true,
    }),
    FlightMonitoringModel.find({ environment, provider, flightUid: { $in: uids } }).lean(),
  ]);
  const liveSet = new Set(live);
  const mon = new Map(mons.map((m) => [m.flightUid, m]));
  return flights
    .filter((f) => {
      if (!liveSet.has(f.flightUid)) return false;
      const m = mon.get(f.flightUid);
      if (!m) return true;
      if (m.state === 'REGISTERING' || m.state === 'DEGRADED') {
        return m.retryCount < MAX_RETRIES && m.nextActionAt <= args.now;
      }
      return false;
    })
    .slice(0, args.limit);
}

/**
 * Takes the right to register one flight. The unique index on (environment, provider, flight) means
 * only one worker can create the record; a failed earlier try is taken over once its time is due.
 */
export async function claimRegistration(args: {
  environment: Env;
  provider: Provider;
  flight: FlightInstanceRecord;
  now: Date;
}): Promise<(FlightMonitoringRecord & { fresh: boolean }) | null> {
  const { environment, provider, flight, now } = args;
  const lock = new Date(now.getTime() + LOCK_MS);
  try {
    // A brand-new record means nobody has tried to register this flight before.
    return {
      ...(
        await FlightMonitoringModel.create({
          environment,
          provider,
          flightUid: flight.flightUid,
          state: 'REGISTERING',
          retryCount: 0,
          nextActionAt: now,
          lastAttemptAt: now,
          lockUntil: lock,
          purgeAfter: flight.purgeAfter,
        })
      ).toObject(),
      fresh: true,
    };
  } catch (e) {
    if (!isDuplicate(e)) throw e;
  }
  const taken = await FlightMonitoringModel.findOneAndUpdate(
    {
      environment,
      provider,
      flightUid: flight.flightUid,
      state: { $in: ['REGISTERING', 'DEGRADED'] },
      retryCount: { $lt: MAX_RETRIES },
      nextActionAt: { $lte: now },
      $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }],
    },
    { $set: { lockUntil: lock, state: 'REGISTERING' } },
    { returnDocument: 'after' },
  ).lean<FlightMonitoringRecord | null>();
  // Taken over from an earlier attempt that failed or stopped part way.
  return taken ? { ...taken, fresh: false } : null;
}

export async function markMonitoring(args: {
  environment: Env;
  provider: Provider;
  flightUid: string;
  set: Partial<
    Pick<FlightMonitoringRecord, 'state' | 'ruleId' | 'nextActionAt' | 'lastError' | 'retryCount'>
  >;
}): Promise<void> {
  await FlightMonitoringModel.updateOne(
    { environment: args.environment, provider: args.provider, flightUid: args.flightUid },
    { $set: { ...args.set, lockUntil: null } },
  );
}

/**
 * A provider callback asked us to re-check a flight. Allowed only for a flight we are monitoring
 * under that rule, and at most once per cooldown, so a flood of callbacks cannot spend provider
 * calls. One atomic update decides, so two callbacks at once cannot both pass.
 */
export async function acceptNudge(args: {
  environment: Env;
  provider: Provider;
  ruleId: string;
  now: Date;
  cooldownMs: number;
}): Promise<FlightMonitoringRecord | null> {
  return FlightMonitoringModel.findOneAndUpdate(
    {
      environment: args.environment,
      provider: args.provider,
      ruleId: args.ruleId,
      state: 'ACTIVE',
      $or: [
        { lastNudgeAt: null },
        { lastNudgeAt: { $exists: false } },
        { lastNudgeAt: { $lte: new Date(args.now.getTime() - args.cooldownMs) } },
      ],
    },
    { $set: { lastNudgeAt: args.now, lastAttemptAt: args.now } },
    { returnDocument: 'after' },
  ).lean<FlightMonitoringRecord | null>();
}

/** Failed try: back off, and after too many tries leave it for an operator. */
export async function failMonitoring(args: {
  environment: Env;
  provider: Provider;
  flightUid: string;
  code: string;
  now: Date;
}): Promise<'retry' | 'degraded'> {
  const cur = await FlightMonitoringModel.findOne({
    environment: args.environment,
    provider: args.provider,
    flightUid: args.flightUid,
  }).lean();
  const tries = (cur?.retryCount ?? 0) + 1;
  // 2, 4, 8 … minutes, capped at an hour.
  const wait = Math.min(60, 2 ** tries) * 60_000;
  await FlightMonitoringModel.updateOne(
    { environment: args.environment, provider: args.provider, flightUid: args.flightUid },
    {
      $set: {
        retryCount: tries,
        lastError: args.code,
        nextActionAt: new Date(args.now.getTime() + wait),
        state: 'DEGRADED' as FlightMonitoringState,
        lockUntil: null,
      },
    },
  );
  return tries >= MAX_RETRIES ? 'degraded' : 'retry';
}

/** Active flights whose next check is due. */
export async function claimDueChecks(args: {
  environment: Env;
  provider: Provider;
  now: Date;
  limit: number;
}): Promise<FlightMonitoringRecord[]> {
  const out: FlightMonitoringRecord[] = [];
  for (let i = 0; i < args.limit; i++) {
    const m = await FlightMonitoringModel.findOneAndUpdate(
      {
        environment: args.environment,
        provider: args.provider,
        state: 'ACTIVE',
        nextActionAt: { $lte: args.now },
        $or: [{ lockUntil: null }, { lockUntil: { $lt: args.now } }],
      },
      { $set: { lockUntil: new Date(args.now.getTime() + LOCK_MS), lastAttemptAt: args.now } },
      { sort: { nextActionAt: 1 }, returnDocument: 'after' },
    ).lean<FlightMonitoringRecord | null>();
    if (!m) break;
    out.push(m);
  }
  return out;
}

/** Monitoring that is no longer needed: no live booking holds the flight, or it landed long ago. */
export async function listReleasable(args: {
  environment: Env;
  provider: Provider;
  now: Date;
  graceMs: number;
  limit: number;
}): Promise<Array<{ monitoring: FlightMonitoringRecord; reason: 'unlinked' | 'completed' }>> {
  const { environment, provider } = args;
  const open = await FlightMonitoringModel.find({
    environment,
    provider,
    state: { $in: ['ACTIVE', 'DEGRADED', 'REGISTERING'] },
  })
    .limit(args.limit * 3)
    .lean();
  if (open.length === 0) return [];
  const uids = open.map((m) => m.flightUid);
  const [live, snaps] = await Promise.all([
    BookingFlightLinkModel.distinct('flightUid', {
      environment,
      flightUid: { $in: uids },
      active: true,
    }),
    FlightStatusSnapshotModel.find({
      environment,
      flightUid: { $in: uids },
      terminalAt: { $ne: null },
    }).lean(),
  ]);
  const liveSet = new Set(live);
  const done = new Map(snaps.map((s) => [s.flightUid, s.terminalAt as Date]));
  const out: Array<{ monitoring: FlightMonitoringRecord; reason: 'unlinked' | 'completed' }> = [];
  for (const m of open) {
    if (!liveSet.has(m.flightUid)) out.push({ monitoring: m, reason: 'unlinked' });
    else {
      const t = done.get(m.flightUid);
      if (t && args.now.getTime() - t.getTime() >= args.graceMs) {
        out.push({ monitoring: m, reason: 'completed' });
      }
    }
    if (out.length >= args.limit) break;
  }
  return out;
}

export async function getFlight(environment: Env, flightUid: string) {
  return FlightInstanceModel.findOne({
    environment,
    flightUid,
  }).lean<FlightInstanceRecord | null>();
}

/**
 * Takes one call from today's budget. Returns false once the cap is reached, so the caller stops
 * without calling the provider. Atomic, so several workers cannot overspend. A cap of 0 means none.
 */
export async function takeProviderBudget(args: {
  environment: Env;
  provider: Provider;
  cap: number;
  now: Date;
}): Promise<boolean> {
  if (args.cap <= 0) return true;
  const day = args.now.toISOString().slice(0, 10);
  try {
    const row = await ProviderUsageModel.findOneAndUpdate(
      { environment: args.environment, provider: args.provider, day, calls: { $lt: args.cap } },
      {
        $inc: { calls: 1 },
        $setOnInsert: { expireAt: new Date(args.now.getTime() + 40 * 86_400_000) },
      },
      { upsert: true, new: true },
    );
    return Boolean(row);
  } catch (e) {
    // The day's row exists and is full: the upsert tried to create a second one.
    if (isDuplicate(e)) return false;
    throw e;
  }
}
