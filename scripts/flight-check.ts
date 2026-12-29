/* eslint-disable @typescript-eslint/no-explicit-any -- the HTTP checks read untyped JSON on purpose */
import { randomBytes } from 'node:crypto';
import { parseEnv } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';
import {
  FlightEventInboxModel,
  FlightInstanceModel,
  FlightMonitoringModel,
  FlightStatusSnapshotModel,
  BookingFlightLinkModel,
  connectMongo,
  createApiClient,
  disconnectMongo,
  ensureIndexes,
  linkBookingFlights,
  readBookingFlightStatus,
  releaseBookingFlights,
} from '@izhinga/database';
import {
  activateFlights,
  createMockProvider,
  desiredSegments,
  dedupeKeyOf,
  drainInbox,
  ingestWebhook,
  reconcileFlights,
  releaseFlights,
  signMockBody,
  viewOf,
  MOCK_SIGNATURE_HEADER,
  WebhookRejected,
  type EngineSettings,
} from '@izhinga/flight-tracking';
import { sha256Hex } from '@izhinga/security';
import { Types } from 'mongoose';

/**
 * Acceptance checks for flight tracking (FLT-06, FLT-07) with the MOCK provider. Run it on a scratch
 * database only: it refuses any other. With FLIGHT_CHECK_BASE_URL set (a server started on the same
 * scratch database and mock secret) it also checks the two routes over HTTP.
 *   MONGODB_DB=fcx_scratch_flight FLIGHT_MOCK_WEBHOOK_SECRET=... npm run flight:check
 * It prints pass or fail for each case and no flight, booking or traveller detail.
 */
loadRootEnvFile();
const env = parseEnv();
if (!env.MONGODB_DB.startsWith('fcx_scratch_') || env.APP_ENV === 'production') {
  console.error(
    'Refusing to run: use a scratch database (MONGODB_DB=fcx_scratch_...) and not production.',
  );
  process.exit(2);
}
const SECRET = env.FLIGHT_MOCK_WEBHOOK_SECRET ?? randomBytes(24).toString('hex');
const BASE = process.env.FLIGHT_CHECK_BASE_URL?.replace(/\/+$/, '');
const E = env.APP_ENV;

await connectMongo({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB });
await ensureIndexes();
// A clean slate each run: the mock provider forgets its rules between runs, so old rows would disagree.
await FlightEventInboxModel.deleteMany({});
await FlightMonitoringModel.deleteMany({});
await FlightStatusSnapshotModel.deleteMany({});
await BookingFlightLinkModel.deleteMany({});
await FlightInstanceModel.deleteMany({});

let passed = 0;
let failed = 0;
let skipped = 0;
async function check(name: string, fn: () => Promise<void>, needsHttp = false) {
  if (needsHttp && !BASE) {
    skipped++;
    console.log(`SKIP  ${name} (set FLIGHT_CHECK_BASE_URL to run)`);
    return;
  }
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : 'error'}`);
  }
}
function ok(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const hours = (n: number) => n * 3_600_000;
let clockNow = new Date();
const provider = createMockProvider({ webhookSecret: SECRET, now: () => clockNow });
const settings: EngineSettings = {
  environment: E,
  provider,
  windowHours: 48,
  reconcileMinutes: 30,
  graceHours: 6,
  now: () => clockNow,
};
const IN = new Map([
  ['DEL', 'IN'],
  ['BOM', 'IN'],
  ['BLR', 'IN'],
]);

const day = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const seg = (n: string, from: string, to: string, date: string, time = '09:15') => ({
  airline: '6E',
  flightNumber: n,
  from,
  to,
  departs: `${date}T${time}:00`,
  arrives: `${date}T11:30:00`,
});
async function book(id: string, legs: Array<ReturnType<typeof seg>[]>) {
  const segs = desiredSegments(
    legs.map((s, i) => ({ legNo: i + 1, segments: s })),
    IN,
  );
  await linkBookingFlights({
    environment: E,
    bookingId: id,
    segments: segs,
    bookingPurgeAfter: new Date(Date.now() + 5 * 86_400_000),
  });
  return segs.map((s) => s.flight.flightUid);
}
async function send(
  patch: Record<string, unknown>,
  by: { flight_uid?: string; rule?: string; flightId?: string },
  at: Date,
  type = 'TIME_ADJUSTMENT',
  eventId?: string,
) {
  const body = JSON.stringify({
    provider: 'mock',
    ...(eventId ? { event_id: eventId } : {}),
    event_type: type,
    ...(by.rule ? { provider_rule_id: by.rule } : {}),
    ...(by.flightId ? { provider_flight_id: by.flightId } : {}),
    ...(by.flight_uid ? { flight_uid: by.flight_uid } : {}),
    source_event_at: at.toISOString(),
    patch,
  });
  const headers = new Headers({ [MOCK_SIGNATURE_HEADER]: signMockBody(SECRET, body) });
  return ingestWebhook(settings, body, headers);
}
const snapOf = (uid: string) =>
  FlightStatusSnapshotModel.findOne({ environment: E, flightUid: uid }).lean();
const rulesFor = (uid: string) => [...provider.rules.values()].filter((r) => r.flightUid === uid);

// 1 ---------------------------------------------------------------------------------------------
await check(
  '1. Two bookings on the same flight share one flight, one rule and one snapshot',
  async () => {
    const d = day(1);
    const [a] = await book('CHK-A1', [[seg('2345', 'DEL', 'BOM', d)]]);
    const [b] = await book('CHK-A2', [[seg('2345', 'DEL', 'BOM', d)]]);
    ok(a === b, 'different flight ids for the same flight');
    ok(
      (await FlightInstanceModel.countDocuments({ environment: E, flightUid: a })) === 1,
      'flight not shared',
    );
    await activateFlights(settings);
    ok(
      (await FlightMonitoringModel.countDocuments({ environment: E, flightUid: a })) === 1,
      'monitoring count',
    );
    ok(rulesFor(a!).length === 1, 'one rule expected');
    await send({ departure_gate: '12' }, { flight_uid: a! }, new Date(clockNow.getTime() + 1000));
    for (const id of ['CHK-A1', 'CHK-A2']) {
      const rows = await readBookingFlightStatus(E, id, 'mock');
      ok(rows[0]?.snapshot?.fields.departure_gate === '12', `${id} did not see the update`);
    }
  },
);

// 3 ---------------------------------------------------------------------------------------------
await check('3. Same flight number on a different date stays separate', async () => {
  const [x] = await book('CHK-D1', [[seg('777', 'DEL', 'BLR', day(2))]]);
  const [y] = await book('CHK-D2', [[seg('777', 'DEL', 'BLR', day(3))]]);
  ok(x !== y, 'dates share an id');
  await send({ departure_gate: '4' }, { flight_uid: x! }, new Date(clockNow.getTime() + 2000));
  ok((await snapOf(x!))?.fields.departure_gate === '4', 'first date not updated');
  ok(!(await snapOf(y!)), 'second date received the update');
});

// 4 ---------------------------------------------------------------------------------------------
await check('4. An ambiguous or unmatched event is quarantined, never guessed', async () => {
  const [p] = await book('CHK-Q1', [[seg('801', 'DEL', 'BOM', day(1), '06:00')]]);
  const [q] = await book('CHK-Q2', [[seg('802', 'DEL', 'BOM', day(1), '07:00')]]);
  await activateFlights(settings);
  const ruleP = rulesFor(p!)[0]!.ruleId;
  const before = JSON.stringify((await snapOf(q!))?.fields);
  await send(
    { departure_gate: '99' },
    { rule: ruleP, flight_uid: q! },
    new Date(clockNow.getTime() + 3000),
    'DEPARTURE_GATE',
    'conflict-1',
  );
  await send(
    { departure_gate: '98' },
    { rule: 'no-such-rule' },
    new Date(clockNow.getTime() + 3000),
    'DEPARTURE_GATE',
    'nomatch-1',
  );
  const rows = await FlightEventInboxModel.find({
    environment: E,
    dedupeKey: { $in: ['id:conflict-1', 'id:nomatch-1'] },
  }).lean();
  ok(rows.length === 2 && rows.every((r) => r.state === 'quarantined'), 'not quarantined');
  ok(JSON.stringify((await snapOf(q!))?.fields) === before, 'a quarantined event changed a flight');
  ok((await snapOf(p!))?.fields.departure_gate !== '99', 'conflicting event was applied');
});

// 5 ---------------------------------------------------------------------------------------------
await check(
  '5. A delay then a gate change update the estimate and gate; the booked time stays',
  async () => {
    const [u] = await book('CHK-E1', [[seg('910', 'DEL', 'BOM', day(1), '10:30')]]);
    await activateFlights(settings);
    const flight = await FlightInstanceModel.findOne({ environment: E, flightUid: u }).lean();
    const booked = flight!.bookedDepartureAt;
    const est = new Date(booked.getTime() + 45 * 60_000).toISOString();
    await send(
      { estimated_departure_at: est },
      { flight_uid: u! },
      new Date(clockNow.getTime() + 4000),
      'DEPARTURE_DELAY',
    );
    await send(
      { departure_gate: '12' },
      { flight_uid: u! },
      new Date(clockNow.getTime() + 5000),
      'DEPARTURE_GATE',
    );
    const s = await snapOf(u!);
    ok(
      s?.fields.estimated_departure_at === est && s?.fields.departure_gate === '12',
      'update missing',
    );
    const after = await FlightInstanceModel.findOne({ environment: E, flightUid: u }).lean();
    ok(after!.bookedDepartureAt.getTime() === booked.getTime(), 'booked time changed');
    const v = viewOf({
      fields: s!.fields,
      bookedDepartureAt: booked.toISOString(),
      lastCheckedAt: s!.lastCheckedAt.toISOString(),
      monitoring: 'ACTIVE',
      now: clockNow,
      staleMinutes: 90,
      delayThresholdMin: 15,
    });
    ok(v.display_status === 'DELAYED' && v.departure_delay_minutes === 45, 'delay not shown');
  },
);

// 6 ---------------------------------------------------------------------------------------------
await check('6. A repeated event and an older event change nothing', async () => {
  const [u] = await book('CHK-F1', [[seg('920', 'DEL', 'BOM', day(1), '12:00')]]);
  await activateFlights(settings);
  const t1 = new Date(clockNow.getTime() + 10_000);
  await send({ departure_gate: '7' }, { flight_uid: u! }, t1, 'DEPARTURE_GATE', 'dup-1');
  const v1 = (await snapOf(u!))!.version;
  const again = await send(
    { departure_gate: '7' },
    { flight_uid: u! },
    t1,
    'DEPARTURE_GATE',
    'dup-1',
  );
  ok(again.duplicate, 'repeat not reported as duplicate');
  ok((await snapOf(u!))!.version === v1, 'repeat wrote again');
  await send(
    { departure_gate: '3' },
    { flight_uid: u! },
    new Date(t1.getTime() - 60_000),
    'DEPARTURE_GATE',
    'old-1',
  );
  ok((await snapOf(u!))?.fields.departure_gate === '7', 'older event replaced a newer fact');
  const old = await FlightEventInboxModel.findOne({ environment: E, dedupeKey: 'id:old-1' }).lean();
  ok(old?.state === 'ignored' && old.note === 'older', 'older event not marked ignored');
  const noId = {
    provider: 'mock' as const,
    event_type: 'EN_ROUTE' as const,
    source_event_at: t1.toISOString(),
    flight_uid: u!,
    patch: { departure_gate: '7' },
  };
  ok(dedupeKeyOf(noId) === dedupeKeyOf({ ...noId }), 'fingerprint not stable');
});

// 7 ---------------------------------------------------------------------------------------------
await check(
  '7. Landed, cancelled and diverted flights are reflected; a booking cancel is separate',
  async () => {
    const [l, c, dv] = await Promise.all([
      book('CHK-G1', [[seg('930', 'DEL', 'BOM', day(1), '05:00')]]),
      book('CHK-G2', [[seg('931', 'DEL', 'BOM', day(1), '05:10')]]),
      book('CHK-G3', [[seg('932', 'DEL', 'BOM', day(1), '05:20')]]),
    ]);
    await send(
      {
        operational_status: 'LANDED',
        actual_arrival_at: new Date(clockNow.getTime() + 1000).toISOString(),
      },
      { flight_uid: l[0]! },
      new Date(clockNow.getTime() + 20_000),
      'LANDED',
    );
    await send(
      { operational_status: 'CANCELLED' },
      { flight_uid: c[0]! },
      new Date(clockNow.getTime() + 20_000),
      'CANCELLED',
    );
    await send(
      { operational_status: 'DIVERTED', diverted_to: 'AMD' },
      { flight_uid: dv[0]! },
      new Date(clockNow.getTime() + 20_000),
      'DIVERTED',
    );
    ok((await snapOf(l[0]!))?.fields.operational_status === 'LANDED', 'landed');
    ok((await snapOf(c[0]!))?.fields.operational_status === 'CANCELLED', 'cancelled');
    const d = await snapOf(dv[0]!);
    ok(d?.fields.operational_status === 'DIVERTED' && d.fields.diverted_to === 'AMD', 'diverted');
    ok(!!(await snapOf(l[0]!))?.terminalAt, 'terminal time not kept');
    await releaseBookingFlights(E, 'CHK-G1');
    ok(
      (await snapOf(l[0]!))?.fields.operational_status === 'LANDED',
      'booking cancel altered the flight',
    );
  },
);

// 8 ---------------------------------------------------------------------------------------------
await check(
  '8. Rescheduling remaps a booking and monitoring stays while another booking needs the flight',
  async () => {
    const d = day(1);
    const [old] = await book('CHK-H1', [[seg('940', 'DEL', 'BOM', d, '14:00')]]);
    await book('CHK-H2', [[seg('940', 'DEL', 'BOM', d, '14:00')]]);
    await activateFlights(settings);
    ok(rulesFor(old!).length === 1, 'rule missing');
    const [moved] = await book('CHK-H1', [[seg('940', 'DEL', 'BOM', day(2), '14:00')]]);
    ok(moved !== old, 'reschedule kept the old flight');
    const link = await BookingFlightLinkModel.findOne({
      environment: E,
      bookingId: 'CHK-H1',
      segmentId: 'L1-S1',
    }).lean();
    ok(link?.flightUid === moved && link?.version === 2, 'link not moved');
    await releaseFlights(settings);
    ok(rulesFor(old!).length === 1, 'rule released while H2 still needs the flight');
    await releaseBookingFlights(E, 'CHK-H2');
    await releaseFlights(settings);
    ok(rulesFor(old!).length === 0, 'rule not released when nobody needs the flight');
    const m = await FlightMonitoringModel.findOne({ environment: E, flightUid: old }).lean();
    ok(m?.state === 'CANCELLED', 'monitoring not closed');
  },
);

// 9 ---------------------------------------------------------------------------------------------
await check('9. Missing, stale and unavailable data are shown honestly', async () => {
  const base = {
    bookedDepartureAt: new Date().toISOString(),
    now: new Date(),
    staleMinutes: 90,
    delayThresholdMin: 15,
  };
  const none = viewOf({ ...base, fields: null, lastCheckedAt: null, monitoring: 'PENDING' });
  ok(
    none.display_status === 'STATUS_PENDING' &&
      none.data_state === 'NOT_AVAILABLE' &&
      none.departure_delay_minutes === null,
    'no data',
  );
  const old = new Date(Date.now() - hours(5)).toISOString();
  const stale = viewOf({
    ...base,
    fields: { operational_status: 'SCHEDULED' },
    lastCheckedAt: old,
    monitoring: 'ACTIVE',
  });
  ok(stale.data_state === 'STALE' && stale.display_status !== 'ON_TIME', 'stale');
  const final = viewOf({
    ...base,
    fields: { operational_status: 'CANCELLED' },
    lastCheckedAt: old,
    monitoring: 'COMPLETED',
  });
  ok(final.data_state === 'CURRENT' && final.display_status === 'CANCELLED', 'final went stale');
  const early = viewOf({
    ...base,
    fields: {
      operational_status: 'SCHEDULED',
      estimated_departure_at: new Date(Date.now() - hours(1)).toISOString(),
    },
    lastCheckedAt: new Date().toISOString(),
    monitoring: 'ACTIVE',
  });
  ok(early.departure_delay_minutes === 0, 'early flight shown as negative delay');
  const unknown = viewOf({
    ...base,
    fields: { operational_status: 'UNKNOWN' },
    lastCheckedAt: new Date().toISOString(),
    monitoring: 'ACTIVE',
  });
  ok(unknown.display_status === 'UNKNOWN', 'unknown shown as on time');
});

// 10 --------------------------------------------------------------------------------------------
await check('10. A bad signature or malformed event is rejected and stores nothing', async () => {
  const before = await FlightEventInboxModel.countDocuments({ environment: E });
  const body = JSON.stringify({
    provider: 'mock',
    event_type: 'EN_ROUTE',
    source_event_at: new Date().toISOString(),
    patch: {},
  });
  let sig = false;
  try {
    await ingestWebhook(settings, body, new Headers({ [MOCK_SIGNATURE_HEADER]: 'ab'.repeat(32) }));
  } catch (e) {
    sig = e instanceof WebhookRejected && e.reason === 'signature';
  }
  let none = false;
  try {
    await ingestWebhook(settings, body, new Headers());
  } catch (e) {
    none = e instanceof WebhookRejected && e.reason === 'signature';
  }
  const bad = '{"not":"an event"}';
  let mal = false;
  try {
    await ingestWebhook(
      settings,
      bad,
      new Headers({ [MOCK_SIGNATURE_HEADER]: signMockBody(SECRET, bad) }),
    );
  } catch (e) {
    mal = e instanceof WebhookRejected && e.reason === 'malformed';
  }
  ok(sig && none && mal, 'a bad request was accepted');
  ok(
    (await FlightEventInboxModel.countDocuments({ environment: E })) === before,
    'a rejected event was stored',
  );
});

// 12 --------------------------------------------------------------------------------------------
await check(
  '12. Provider timeout or quota backs off, keeps the snapshot and never doubles a rule',
  async () => {
    const [u] = await book('CHK-K1', [[seg('960', 'DEL', 'BOM', day(1), '16:00')]]);
    provider.options.failLookup = 'QUOTA';
    const r1 = await activateFlights(settings);
    const m1 = await FlightMonitoringModel.findOne({ environment: E, flightUid: u }).lean();
    ok(
      r1.failed >= 1 &&
        m1?.retryCount === 1 &&
        m1.state === 'DEGRADED' &&
        m1.nextActionAt > clockNow,
      'no back-off',
    );
    ok(rulesFor(u!).length === 0, 'rule made during a failed lookup');
    const again = await activateFlights(settings);
    ok(again.activated === 0, 'retried before its time');
    provider.options.failLookup = undefined;
    clockNow = new Date(clockNow.getTime() + hours(2));
    provider.options.loseCreateAnswer = true;
    await activateFlights(settings);
    ok(rulesFor(u!).length === 1, 'rule should exist at the provider after a lost answer');
    clockNow = new Date(clockNow.getTime() + hours(2));
    const ok3 = await activateFlights(settings);
    ok(ok3.activated >= 1 && rulesFor(u!).length === 1, 'retry did not adopt the existing rule');
    const m3 = await FlightMonitoringModel.findOne({ environment: E, flightUid: u }).lean();
    ok(m3?.state === 'ACTIVE' && m3.ruleId === `mock-rule-${u}`, 'monitoring not active');
    const snap = await snapOf(u!);
    provider.options.failLookup = 'TIMEOUT';
    clockNow = new Date(clockNow.getTime() + hours(2));
    await reconcileFlights(settings);
    ok((await snapOf(u!))?.version === snap?.version, 'a failed check changed the snapshot');
    provider.options.failLookup = undefined;
  },
);

// 13 --------------------------------------------------------------------------------------------
await check(
  '13. Many simultaneous updates to one flight: all land, the newest wins, none stay waiting',
  async () => {
    const [u] = await book('CHK-L1', [[seg('970', 'DEL', 'BOM', day(1), '17:00')]]);
    await activateFlights(settings);
    const base = clockNow.getTime();
    const order = Array.from({ length: 30 }, (_, i) => i).sort(() => Math.random() - 0.5);
    await Promise.all(
      order.map((i) =>
        send(
          { departure_gate: String(100 + i) },
          { flight_uid: u! },
          new Date(base + 1000 + i * 1000),
          'DEPARTURE_GATE',
          `race-${i}`,
        ),
      ),
    );
    await drainInbox(settings);
    ok((await snapOf(u!))?.fields.departure_gate === '129', 'the newest event did not win');
    const waiting = await FlightEventInboxModel.countDocuments({
      environment: E,
      state: { $in: ['pending', 'processing'] },
    });
    ok(waiting === 0, `${waiting} events were left waiting`);
  },
);

// 14 --------------------------------------------------------------------------------------------
await check(
  '14. An event dated far in the future is refused and cannot freeze a flight',
  async () => {
    const [u] = await book('CHK-M1', [[seg('971', 'DEL', 'BOM', day(1), '18:00')]]);
    const before = await FlightEventInboxModel.countDocuments({ environment: E });
    let refused = false;
    try {
      await send(
        { departure_gate: '77' },
        { flight_uid: u! },
        new Date(clockNow.getTime() + hours(24)),
        'DEPARTURE_GATE',
        'future-1',
      );
    } catch (e) {
      refused = e instanceof WebhookRejected && e.reason === 'malformed';
    }
    ok(refused, 'a future-dated event was accepted');
    ok(
      (await FlightEventInboxModel.countDocuments({ environment: E })) === before,
      'it was stored',
    );
    await send(
      { departure_gate: '8' },
      { flight_uid: u! },
      new Date(clockNow.getTime() + 60_000),
      'DEPARTURE_GATE',
      'real-1',
    );
    ok((await snapOf(u!))?.fields.departure_gate === '8', 'a real update could not be applied');
  },
);

// 15 --------------------------------------------------------------------------------------------
await check(
  '15. Linking is batched and safe when the same booking is sent many times at once',
  async () => {
    const segs = desiredSegments(
      [
        {
          legNo: 1,
          segments: [seg('981', 'DEL', 'BOM', day(2)), seg('982', 'BOM', 'BLR', day(2), '14:00')],
        },
        { legNo: 2, segments: [seg('983', 'BLR', 'DEL', day(5))] },
      ],
      IN,
    );
    const go = () =>
      linkBookingFlights({
        environment: E,
        bookingId: 'CHK-N1',
        segments: segs,
        bookingPurgeAfter: new Date(Date.now() + 5 * 86_400_000),
      });
    await Promise.all(Array.from({ length: 12 }, go));
    ok(
      (await BookingFlightLinkModel.countDocuments({
        environment: E,
        bookingId: 'CHK-N1',
        active: true,
      })) === 3,
      'link rows are not exactly 3',
    );
    ok(
      (await FlightInstanceModel.countDocuments({
        environment: E,
        flightUid: { $in: segs.map((x) => x.flight.flightUid) },
      })) === 3,
      'flight rows are not exactly 3',
    );
    const t = performance.now();
    await go();
    ok(performance.now() - t < 4000, 'a repeat send was slow');
    const again = await BookingFlightLinkModel.find({ environment: E, bookingId: 'CHK-N1' }).lean();
    ok(
      again.every((l) => l.version === 1),
      'a repeat send changed link versions',
    );
  },
);

await check('Mock safety: the mock provider cannot be switched on in production', async () => {
  let refused = false;
  try {
    parseEnv({
      ...process.env,
      APP_ENV: 'production',
      NODE_ENV: 'production',
      FLIGHT_PROVIDER: 'mock',
      FLIGHT_MONITORING_ENABLED: 'true',
      REDIS_URL: 'redis://x',
      S3_ACCESS_KEY_ID: 'a',
      S3_SECRET_ACCESS_KEY: 'b',
      S3_BUCKET: 'bucket',
    });
  } catch (e) {
    refused = String(e).includes('FLIGHT_PROVIDER');
  }
  ok(refused, 'production accepted the mock provider');
});

// ---- HTTP: the two routes and the whole path ------------------------------------------------
let apiKey = '';
async function http(method: string, path: string, body?: unknown, key: string | null = apiKey) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['X-Api-Key'] = key;
  const res = await fetch(`${BASE}/api/v1/flight${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function signedPost(body: unknown, sig?: string) {
  const raw = JSON.stringify(body);
  const res = await fetch(`${BASE}/api/v1/flight/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      [MOCK_SIGNATURE_HEADER]: sig ?? signMockBody(SECRET, raw),
    },
    body: raw,
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const bookingBody = (id: string, status = 'confirmed') => {
  const leg = (n: number, from: string, to: string, no: string, date: string) => ({
    leg_no: n,
    ticket_status: 'ticketed',
    airline: { code: '6E', name: 'IndiGo' },
    cabin_class: 'ECONOMY',
    is_lcc: true,
    pnrs: [{ pnr: 'ABC123', airline_code: '6E' }],
    segments: [
      {
        Origin: {
          Airport: { AirportCode: from, Terminal: '3', CountryCode: 'IN' },
          DepTime: `${date}T09:15:00`,
        },
        Destination: {
          Airport: { AirportCode: to, Terminal: '2', CountryCode: 'IN' },
          ArrTime: `${date}T11:30:00`,
        },
        Airline: { AirlineCode: '6E', FlightNumber: no, FareClass: 'R' },
        AirlinePNR: 'ABC123',
      },
    ],
    passengers: [
      {
        title: 'Mr',
        first_name: 'Test',
        last_name: 'Traveller',
        pax_type: 'ADT',
        date_of_birth: '1988-04-12',
        ticket_number: '1234567890123',
        booking_status: 'TICKETED',
      },
    ],
    contact: { phone: '9876543210', email: 'traveller@example.com' },
  });
  return {
    izhinga_booking_id: id,
    booking_status: status,
    trip_type: 'round_trip',
    legs: [leg(1, 'DEL', 'BOM', '2345', day(3)), leg(2, 'BOM', 'DEL', '2346', day(6))],
  };
};

if (BASE) {
  const key = `fcx_${randomBytes(32).toString('base64url')}`;
  apiKey = key;
  await createApiClient('flight-check', sha256Hex(key), key.slice(0, 8), {
    actorId: new Types.ObjectId(),
    requestId: 'flight-check',
  });
}

await check(
  '2/11. HTTP: round trip in order, partial data, and who may ask',
  async () => {
    const stored = await http('POST', '/booking', bookingBody('CHK-HTTP-1'));
    ok(stored.status === 201, `booking ${stored.status}`);
    const s = await http('GET', '/status?izhinga_booking_id=CHK-HTTP-1');
    ok(s.status === 200, `status ${s.status}`);
    const f = s.json.flights;
    ok(f.length === 2 && f[0].segment_id === 'L1-S1' && f[1].segment_id === 'L2-S1', 'order');
    ok(f[0].origin === 'DEL' && f[1].origin === 'BOM', 'legs mixed up');
    ok(
      f[0].display_status === 'STATUS_PENDING' &&
        f[0].data_state === 'NOT_AVAILABLE' &&
        f[0].estimated_departure_at === null,
      'pending shape',
    );
    ok(f[0].monitoring_state === 'PENDING', 'monitoring state');
    const one = await http('GET', '/status?izhinga_booking_id=CHK-HTTP-1&segment_id=L2-S1');
    ok(one.json.flights.length === 1 && one.json.flights[0].origin === 'BOM', 'segment filter');
    ok(
      (await http('GET', '/status?izhinga_booking_id=CHK-HTTP-1&segment_id=L9-S9')).status === 404,
      'missing segment',
    );
    ok(
      (await http('GET', '/status?izhinga_booking_id=CHK-HTTP-1', undefined, null)).status === 401,
      'no key',
    );
    ok(
      (await http('GET', '/status?izhinga_booking_id=NEVER-SENT')).status === 404,
      'unknown booking',
    );
    ok((await http('GET', '/status')).status === 400, 'missing id');
  },
  true,
);

await check(
  'HTTP end to end: booking, signed event, status; bad signature changes nothing',
  async () => {
    await http('POST', '/booking', bookingBody('CHK-HTTP-2'));
    const first = (await http('GET', '/status?izhinga_booking_id=CHK-HTTP-2')).json.flights[0];
    const uid = first.flight_uid as string;
    ok(typeof uid === 'string' && uid.startsWith('FL-'), 'no flight id');
    const dep = Date.parse(first.booked_departure_at);
    const est = new Date(dep + 50 * 60_000).toISOString();
    const ev = {
      provider: 'mock',
      event_id: `http-${Date.now()}`,
      event_type: 'DEPARTURE_DELAY',
      flight_uid: uid,
      source_event_at: new Date().toISOString(),
      patch: { operational_status: 'SCHEDULED', estimated_departure_at: est, departure_gate: '12' },
    };
    ok((await signedPost(ev, 'ab'.repeat(32))).status === 401, 'bad signature accepted');
    ok(
      (await http('GET', '/status?izhinga_booking_id=CHK-HTTP-2')).json.flights[0]
        .departure_gate === null,
      'bad event changed status',
    );
    const sent = await signedPost(ev);
    ok(sent.status === 202 && sent.json.duplicate === false, `event ${sent.status}`);
    ok((await signedPost(ev)).json.duplicate === true, 'repeat not a duplicate');
    const after = (await http('GET', '/status?izhinga_booking_id=CHK-HTTP-2')).json.flights[0];
    ok(
      after.departure_gate === '12' &&
        after.estimated_departure_at === est &&
        after.departure_delay_minutes === 50 &&
        after.display_status === 'DELAYED',
      'status not updated',
    );
    ok(after.source === 'MOCK' && after.last_checked_at !== null, 'source missing');
    ok((await signedPost({ nope: true })).status === 400, 'malformed accepted');
    const cancelled = await http('POST', '/booking', {
      izhinga_booking_id: 'CHK-HTTP-2',
      booking_status: 'cancelled',
    });
    ok(cancelled.status === 200, 'cancel');
    ok(
      (await http('GET', '/status?izhinga_booking_id=CHK-HTTP-2')).status === 409,
      'cancelled booking still readable',
    );
    ok(
      (await FlightInstanceModel.countDocuments({ environment: E, flightUid: uid })) === 1,
      'flight vanished with the booking',
    );
  },
  true,
);

await drainInbox(settings);
console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
await disconnectMongo();
process.exit(failed > 0 ? 1 : 0);
