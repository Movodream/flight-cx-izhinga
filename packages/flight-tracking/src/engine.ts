import { createHash } from 'node:crypto';
import type { CanonicalEvent } from '@izhinga/contracts';
import {
  acceptNudge,
  applyToSnapshot,
  claimDueChecks,
  claimInboxEvent,
  claimRegistration,
  failMonitoring,
  finishInboxEvent,
  getFlight,
  listActivationCandidates,
  listReleasable,
  markMonitoring,
  resolveEventFlight,
  setProviderFlightId,
  storeInboxEvent,
  type FlightInstanceRecord,
  type TrackingEnvironment,
} from '@izhinga/database';
import { applyPatch, isTerminal } from './reducer';
import { nextCheckAt } from './schedule';
import { describeChanges } from './change-events';
import { ProviderError, WebhookRejected, type FlightProvider, type FlightRef } from './provider';
import type { Types } from 'mongoose';

export interface EngineSettings {
  environment: TrackingEnvironment;
  provider: FlightProvider;
  windowHours: number;
  reconcileMinutes: number;
  /** Least time between two re-checks caused by provider callbacks for one flight. Default 5. */
  nudgeCooldownMinutes?: number;
  /** After a final result, monitoring stays this long for corrections. */
  graceHours: number;
  now?: () => Date;
  /** Only codes and counts, never flight or traveller data. */
  log?: (event: string, data?: Record<string, unknown>) => void;
  /** Something a person should look at. Same shape as `log`; the worker sends it as an error. */
  alert?: (event: string, data?: Record<string, unknown>) => void;
}

/** How far ahead of our clock an event's own time may be. */
const MAX_EVENT_SKEW_MS = 10 * 60_000;

/** When this flight is to be checked next, counted from `from`. See schedule.ts. */
const checkAfter = (s: EngineSettings, flight: FlightInstanceRecord, from: Date): Date =>
  nextCheckAt({
    from,
    departureAt: flight.bookedDepartureAt,
    arrivalAt: flight.bookedArrivalAt ?? null,
    farMinutes: s.reconcileMinutes,
  });

const clock = (s: EngineSettings) => (s.now ?? (() => new Date()))();

export function flightRefOf(f: FlightInstanceRecord): FlightRef {
  return {
    flightUid: f.flightUid,
    carrier: f.carrier,
    flightNumber: f.flightNumber,
    from: f.from,
    to: f.to,
    bookedDepartureAt: f.bookedDepartureAt,
    localDepartureDate: f.bookedDepartureLocal.slice(0, 10),
    providerFlightId: f.providerFlightId ?? null,
  };
}

const sortedJson = (v: unknown): string =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as object).sort(([a], [b]) => a.localeCompare(b)))
      : val,
  );

/** The provider's event id when it gives one; otherwise a fingerprint of what the event says. */
export function dedupeKeyOf(e: CanonicalEvent): string {
  if (e.event_id) return `id:${e.event_id}`;
  const body = sortedJson({
    r: e.provider_rule_id ?? null,
    f: e.provider_flight_id ?? e.flight_uid ?? null,
    t: e.event_type,
    at: e.source_event_at,
    p: e.patch,
  });
  return `fp:${createHash('sha256').update(body).digest('hex')}`;
}

export type EventOutcome = 'applied' | 'ignored' | 'quarantined' | 'busy';

/** Applies one stored event to its flight. Nothing here talks to a provider. */
export async function processEvent(
  s: EngineSettings,
  id: Types.ObjectId | null,
): Promise<EventOutcome> {
  const now = clock(s);
  const row = await claimInboxEvent(s.environment, id, now);
  if (!row) return 'busy';
  const event = row.event as unknown as CanonicalEvent;
  try {
    const target = await resolveEventFlight(s.environment, event);
    if (target.conflict || !target.flightUid) {
      await finishInboxEvent(
        row._id,
        'quarantined',
        target.conflict ? 'conflict' : 'no_match',
        null,
      );
      s.log?.('FLIGHT_EVENT_QUARANTINED', { reason: target.conflict ? 'conflict' : 'no_match' });
      return 'quarantined';
    }
    if (event.provider_flight_id) {
      await setProviderFlightId(s.environment, target.flightUid, event.provider_flight_id);
    }
    const res = await applyToSnapshot({
      environment: s.environment,
      flightUid: target.flightUid,
      patch: event.patch,
      at: new Date(event.source_event_at),
      source: s.provider.source,
      now,
      merge: applyPatch,
      isTerminal,
      describe: (b, a, c) => describeChanges(b, a, c),
    });
    const applied = res.changed.length > 0;
    const note = applied ? null : res.ignored.length > 0 ? 'older' : 'duplicate_state';
    await finishInboxEvent(row._id, applied ? 'applied' : 'ignored', note, target.flightUid);
    s.log?.('FLIGHT_EVENT_PROCESSED', { applied, changed: res.changed.length });
    return applied ? 'applied' : 'ignored';
  } catch (err) {
    // Put it back so the worker tries again; after a few tries leave it for an operator.
    const tooMany = row.attempts >= 5;
    await finishInboxEvent(
      row._id,
      tooMany ? 'quarantined' : 'pending',
      tooMany ? 'too_many_attempts' : 'retry',
      null,
    );
    s.log?.('FLIGHT_EVENT_FAILED', {
      code: err instanceof Error ? err.message.slice(0, 40) : 'ERROR',
    });
    return tooMany ? 'quarantined' : 'busy';
  }
}

/** Works through waiting events, oldest first. */
export async function drainInbox(
  s: EngineSettings,
  limit = 50,
): Promise<Record<EventOutcome, number>> {
  const out: Record<EventOutcome, number> = { applied: 0, ignored: 0, quarantined: 0, busy: 0 };
  for (let i = 0; i < limit; i++) {
    const r = await processEvent(s, null);
    if (r === 'busy') break;
    out[r]++;
  }
  return out;
}

/**
 * The webhook's job: verify, store durably, then try to apply right away. If applying fails the
 * event stays stored and the worker picks it up, so the caller is told "accepted" either way.
 */
export async function ingestWebhook(
  s: EngineSettings,
  rawBody: string,
  headers: { get(name: string): string | null },
): Promise<{ duplicate: boolean }> {
  const event = s.provider.verifyAndParse(rawBody, headers);
  if (event.refresh_only) return nudgeFlight(s, event.provider_rule_id);
  // A clock far in the future would beat every real update, so such an event is refused.
  if (Date.parse(event.source_event_at) > clock(s).getTime() + MAX_EVENT_SKEW_MS) {
    throw new WebhookRejected('malformed');
  }
  const stored = await storeInboxEvent({
    environment: s.environment,
    event,
    dedupeKey: dedupeKeyOf(event),
    now: clock(s),
  });
  if (stored.duplicate) return { duplicate: true };
  try {
    const first = await processEvent(s, stored.id);
    // Lost a race with another update to the same flight: settle what is waiting now, so nothing
    // depends on the worker being there.
    if (first === 'busy') await drainInbox(s, 10);
  } catch {
    // Stored already; the worker will retry.
  }
  return { duplicate: false };
}

/**
 * A callback we could not fully verify. Its content is ignored. If it names a flight we are
 * monitoring, and the cooldown allows, we ask the provider ourselves (an authenticated request)
 * and store that answer instead. A fake callback can therefore never change what customers see.
 */
async function nudgeFlight(
  s: EngineSettings,
  ruleId: string | undefined,
): Promise<{ duplicate: boolean }> {
  if (!ruleId) throw new WebhookRejected('malformed');
  const now = clock(s);
  const m = await acceptNudge({
    environment: s.environment,
    provider: s.provider.name,
    ruleId,
    now,
    cooldownMs: (s.nudgeCooldownMinutes ?? 5) * 60_000,
  });
  // Unknown rule, finished flight or inside the cooldown: nothing to do, and nothing is revealed.
  if (!m) return { duplicate: true };
  try {
    const flight = await getFlight(s.environment, m.flightUid);
    if (flight && (await lookupInto(s, flight))) {
      await markMonitoring({
        environment: s.environment,
        provider: s.provider.name,
        flightUid: m.flightUid,
        set: { nextActionAt: checkAfter(s, flight, now) },
      });
    }
  } catch (e) {
    // The scheduled check will try again. Only a code is recorded.
    s.log?.('FLIGHT_NUDGE_LOOKUP_FAILED', { code: errorCode(e) });
  }
  return { duplicate: false };
}

async function lookupInto(s: EngineSettings, flight: FlightInstanceRecord): Promise<boolean> {
  const look = await s.provider.lookupStatus(flightRefOf(flight));
  if (!look.available) return false;
  if (look.providerFlightId)
    await setProviderFlightId(s.environment, flight.flightUid, look.providerFlightId);
  await applyToSnapshot({
    environment: s.environment,
    flightUid: flight.flightUid,
    patch: look.patch,
    at: look.sourceAt,
    source: s.provider.source,
    now: clock(s),
    merge: applyPatch,
    isTerminal,
    describe: (b, a, c) => describeChanges(b, a, c),
  });
  return true;
}

/**
 * Looks one flight up now: one provider call, and the answer is recorded like any other. For a check
 * by hand; the normal passes already do this on schedule. False when the flight is unknown or the
 * provider has nothing for it.
 */
export async function refreshFlight(s: EngineSettings, flightUid: string): Promise<boolean> {
  const flight = await getFlight(s.environment, flightUid);
  return flight ? lookupInto(s, flight) : false;
}

const errorCode = (e: unknown) => (e instanceof ProviderError ? e.code : 'ERROR');

/**
 * Starts monitoring for flights inside the window: one lookup and one rule per flight, however many
 * bookings share it. If a rule may already exist (an earlier create timed out) it is adopted, not
 * created twice.
 */
export async function activateFlights(
  s: EngineSettings,
  limit = 25,
): Promise<{ activated: number; failed: number }> {
  const now = clock(s);
  const flights = await listActivationCandidates({
    environment: s.environment,
    provider: s.provider.name,
    from: new Date(now.getTime() - 12 * 3_600_000),
    to: new Date(now.getTime() + s.windowHours * 3_600_000),
    now,
    limit,
  });
  let activated = 0;
  let failed = 0;
  for (const flight of flights) {
    const claim = await claimRegistration({
      environment: s.environment,
      provider: s.provider.name,
      flight,
      now,
    });
    if (!claim) continue;
    try {
      const ref = flightRefOf(flight);
      await lookupInto(s, flight);
      // Looking for an existing rule costs a provider call, so it is done only when an earlier
      // attempt may have created one (it failed or stopped part way), never on a first try.
      let rule = claim.fresh ? undefined : (await s.provider.findRules(ref))[0];
      rule ??= await s.provider.createAlertRule(ref);
      if (rule.providerFlightId)
        await setProviderFlightId(s.environment, flight.flightUid, rule.providerFlightId);
      await markMonitoring({
        environment: s.environment,
        provider: s.provider.name,
        flightUid: flight.flightUid,
        set: {
          state: 'ACTIVE',
          ruleId: rule.ruleId,
          lastError: null,
          retryCount: 0,
          nextActionAt: checkAfter(s, flight, clock(s)),
        },
      });
      activated++;
    } catch (e) {
      failed++;
      const r = await failMonitoring({
        environment: s.environment,
        provider: s.provider.name,
        flightUid: flight.flightUid,
        code: errorCode(e),
        now: clock(s),
      });
      if (r === 'degraded') s.alert?.('FLIGHT_MONITORING_GAVE_UP', { code: errorCode(e) });
      else s.log?.('FLIGHT_MONITORING_RETRY', { code: errorCode(e) });
    }
  }
  return { activated, failed };
}

/** Checks active flights again when their time comes. No events is not treated as failure. */
export async function reconcileFlights(
  s: EngineSettings,
  limit = 25,
): Promise<{ checked: number; failed: number }> {
  const due = await claimDueChecks({
    environment: s.environment,
    provider: s.provider.name,
    now: clock(s),
    limit,
  });
  let checked = 0;
  let failed = 0;
  for (const m of due) {
    try {
      const flight = await getFlight(s.environment, m.flightUid);
      if (!flight) {
        await markMonitoring({
          environment: s.environment,
          provider: s.provider.name,
          flightUid: m.flightUid,
          set: { state: 'CANCELLED' },
        });
        continue;
      }
      await lookupInto(s, flight);
      await markMonitoring({
        environment: s.environment,
        provider: s.provider.name,
        flightUid: m.flightUid,
        set: {
          nextActionAt: checkAfter(s, flight, clock(s)),
          lastError: null,
          retryCount: 0,
        },
      });
      checked++;
    } catch (e) {
      failed++;
      // The last snapshot is kept; only the next try is pushed back.
      const r = await failMonitoring({
        environment: s.environment,
        provider: s.provider.name,
        flightUid: m.flightUid,
        code: errorCode(e),
        now: clock(s),
      });
      // Retries are spaced out (up to an hour apart), so this is at most about one line an hour per flight.
      if (r === 'degraded') s.alert?.('FLIGHT_RECHECK_FAILING', { code: errorCode(e) });
      await markMonitoring({
        environment: s.environment,
        provider: s.provider.name,
        flightUid: m.flightUid,
        set: { state: 'ACTIVE' },
      });
    }
  }
  return { checked, failed };
}

/** Deletes rules nobody needs: every booking moved away, or the flight finished and the grace passed. */
export async function releaseFlights(
  s: EngineSettings,
  limit = 25,
): Promise<{ released: number; failed: number }> {
  const list = await listReleasable({
    environment: s.environment,
    provider: s.provider.name,
    now: clock(s),
    graceMs: s.graceHours * 3_600_000,
    limit,
  });
  let released = 0;
  let failed = 0;
  for (const { monitoring: m, reason } of list) {
    try {
      if (m.ruleId) await s.provider.deleteAlertRule(m.ruleId);
      await markMonitoring({
        environment: s.environment,
        provider: s.provider.name,
        flightUid: m.flightUid,
        set: { state: reason === 'completed' ? 'COMPLETED' : 'CANCELLED', ruleId: null },
      });
      released++;
    } catch (e) {
      failed++;
      s.log?.('FLIGHT_RELEASE_FAILED', { code: errorCode(e) });
    }
  }
  return { released, failed };
}

/** One full pass, in the order that makes sense. The worker and the simulator both call it. */
export async function runTrackingCycle(s: EngineSettings) {
  const inbox = await drainInbox(s);
  const released = await releaseFlights(s);
  const activated = await activateFlights(s);
  const reconciled = await reconcileFlights(s);
  return { inbox, released, activated, reconciled };
}
