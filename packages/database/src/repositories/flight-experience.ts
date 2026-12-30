import type { Types } from 'mongoose';
import { BoardingPassModel, type BoardingPassRecord } from '../models/boarding-pass';
import { CheckinJobModel, type CheckinJobRecord } from '../models/checkin-job';
import { FlightBookingModel, type FlightBookingRecord } from '../models/flight-booking';
import { FlightChangeEventModel } from '../models/flight-change-event';
import { BookingFlightLinkModel } from '../models/booking-flight-link';
import type { FlightInstanceRecord, TrackingEnvironment } from '../models/flight-instance';
import type { FlightMonitoringRecord } from '../models/flight-monitoring';
import type { FlightStatusSnapshotRecord } from '../models/flight-status-snapshot';

/** The most recent flight changes for these flights, newest first, and how many there are in all. */
export async function readFlightChanges(
  environment: TrackingEnvironment,
  flightUids: string[],
  limit: number,
): Promise<{
  events: Array<{
    flightUid: string;
    type: string;
    dedupeKey: string;
    occurredAt: Date;
    detail?: Record<string, string | null>;
  }>;
  total: number;
}> {
  if (flightUids.length === 0) return { events: [], total: 0 };
  const filter = { environment, flightUid: { $in: flightUids } };
  const events = await FlightChangeEventModel.find(filter, {
    _id: 0,
    flightUid: 1,
    type: 1,
    dedupeKey: 1,
    occurredAt: 1,
    detail: 1,
  })
    .sort({ occurredAt: -1 })
    .limit(limit)
    .lean();
  // The count is only needed when more exist than we fetched.
  const total =
    events.length < limit ? events.length : await FlightChangeEventModel.countDocuments(filter);
  return { events, total };
}

export interface ChangeRow {
  flightUid: string;
  type: string;
  dedupeKey: string;
  occurredAt: Date;
  detail?: Record<string, string | null>;
}

export interface ExperienceFlightRow {
  segmentId: string;
  flight: FlightInstanceRecord | null;
  snapshot: FlightStatusSnapshotRecord | null;
  monitoring: FlightMonitoringRecord | null;
}

/**
 * Everything the flights of one booking need, in one database round trip: for each active link the
 * flight, its snapshot, its monitoring row and its newest change events (with how many there are in
 * all). Each lookup matches on the unique (environment, flightUid) indexes.
 */
export async function readBookingFlightExperience(args: {
  environment: TrackingEnvironment;
  bookingId: string;
  provider: 'mock' | 'cirium' | 'none';
  eventsPerFlight: number;
}): Promise<{ rows: ExperienceFlightRow[]; events: ChangeRow[]; totalEvents: number }> {
  const { environment, bookingId, provider, eventsPerFlight } = args;
  const one = (from: string, extra: Record<string, unknown> = {}) => ({
    $lookup: {
      from,
      localField: 'flightUid',
      foreignField: 'flightUid',
      pipeline: [{ $match: { environment, ...extra } }, { $limit: 1 }],
      as: from,
    },
  });
  const docs = await BookingFlightLinkModel.aggregate<{
    segmentId: string;
    flightUid: string;
    flight_instances: FlightInstanceRecord[];
    flight_status_snapshots: FlightStatusSnapshotRecord[];
    flight_monitoring: FlightMonitoringRecord[];
    events: ChangeRow[];
    eventCount: Array<{ n: number }>;
  }>([
    { $match: { environment, bookingId, active: true } },
    one('flight_instances'),
    one('flight_status_snapshots'),
    one('flight_monitoring', provider === 'none' ? {} : { provider }),
    {
      $lookup: {
        from: 'flight_change_events',
        localField: 'flightUid',
        foreignField: 'flightUid',
        pipeline: [
          { $match: { environment } },
          { $sort: { occurredAt: -1 } },
          { $limit: eventsPerFlight },
          { $project: { _id: 0, flightUid: 1, type: 1, dedupeKey: 1, occurredAt: 1, detail: 1 } },
        ],
        as: 'events',
      },
    },
    {
      $lookup: {
        from: 'flight_change_events',
        localField: 'flightUid',
        foreignField: 'flightUid',
        pipeline: [{ $match: { environment } }, { $count: 'n' }],
        as: 'eventCount',
      },
    },
    { $sort: { segmentId: 1 } },
  ]);
  const seenFlights = new Set<string>();
  const events: ChangeRow[] = [];
  let totalEvents = 0;
  for (const d of docs) {
    // Two segments can share one flight: count and list its events once.
    if (seenFlights.has(d.flightUid)) continue;
    seenFlights.add(d.flightUid);
    events.push(...d.events);
    totalEvents += d.eventCount[0]?.n ?? 0;
  }
  events.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
  return {
    rows: docs.map((d) => ({
      segmentId: d.segmentId,
      flight: d.flight_instances[0] ?? null,
      snapshot: d.flight_status_snapshots[0] ?? null,
      monitoring: d.flight_monitoring[0] ?? null,
    })),
    events,
    totalEvents,
  };
}

export interface ExperienceJobs {
  jobs: Map<string, CheckinJobRecord>;
  passes: Map<string, BoardingPassRecord[]>;
}

/** The check-in tasks and boarding passes behind a booking's legs, in one round trip. Reads only. */
export async function readCheckinContext(jobIds: Types.ObjectId[]): Promise<ExperienceJobs> {
  if (jobIds.length === 0) return { jobs: new Map(), passes: new Map() };
  const rows = await CheckinJobModel.aggregate<CheckinJobRecord & { passes: BoardingPassRecord[] }>(
    [
      { $match: { _id: { $in: jobIds } } },
      { $project: { sealed: 0, fingerprint: 0, customerName: 0, bookingHint: 0 } },
      {
        $lookup: {
          from: 'boarding_passes',
          localField: '_id',
          foreignField: 'jobId',
          pipeline: [
            { $sort: { _id: 1 } },
            { $project: { objectKey: 0, sha256: 0, customerName: 0, customerRef: 0 } },
          ],
          as: 'passes',
        },
      },
    ],
  );
  const jobs = new Map<string, CheckinJobRecord>();
  const passes = new Map<string, BoardingPassRecord[]>();
  for (const { passes: ps, ...job } of rows) {
    jobs.set(String(job._id), job as unknown as CheckinJobRecord);
    passes.set(String(job._id), ps);
  }
  return { jobs, passes };
}

/**
 * A boarding pass with the booking it belongs to, for a download. Null when either is gone. The
 * storage key is returned here only so the caller can sign a short-lived link; it never leaves the
 * server.
 */
export async function findPassForDownload(
  passId: string,
): Promise<{ pass: BoardingPassRecord; booking: FlightBookingRecord } | null> {
  if (!/^[a-f\d]{24}$/i.test(passId)) return null;
  const pass = await BoardingPassModel.findById(passId).lean<BoardingPassRecord>();
  if (!pass) return null;
  const booking = await FlightBookingModel.findOne(
    { 'legs.jobId': pass.jobId },
    { 'legs.sealed': 0 },
  ).lean<FlightBookingRecord>();
  return booking ? { pass, booking } : null;
}
