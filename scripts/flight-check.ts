/* eslint-disable @typescript-eslint/no-explicit-any -- the HTTP checks read untyped JSON on purpose */
import { randomBytes } from 'node:crypto';
import {
  createCiriumProvider,
  checkIntervalMin,
  nextCheckAt,
  staleAfterMinutes,
  signCiriumKey,
  CIRIUM_KEY_HEADER,
  CIRIUM_HASH_HEADER,
  flightRefOf,
} from '@izhinga/flight-tracking';
import { parseEnv } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';
import {
  FlightEventInboxModel,
  FlightChangeEventModel,
  FlightInstanceModel,
  FlightMonitoringModel,
  FlightStatusSnapshotModel,
  BookingFlightLinkModel,
  ProviderUsageModel,
  connectMongo,
  createApiClient,
  disconnectMongo,
  ensureIndexes,
  linkBookingFlights,
  releaseBookingFlights,
  takeProviderBudget,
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
  withBudget,
  viewV2,
  localIso,
  providerStatusOf,
  webCheckinView,
  boardingPassView,
  nextActionOf,
  describeChanges,
  activityList,
  type V2FlightInput,
  type PassInput,
  ProviderError,
  MOCK_SIGNATURE_HEADER,
  WebhookRejected,
  type EngineSettings,
} from '@izhinga/flight-tracking';
import { sha256Hex } from '@izhinga/security';
import { BoardingPassModel } from '../packages/database/src/models/boarding-pass';
import { CheckinJobModel } from '../packages/database/src/models/checkin-job';
import { FlightBookingModel } from '../packages/database/src/models/flight-booking';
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
await FlightChangeEventModel.deleteMany({});
await ProviderUsageModel.deleteMany({});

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
  // Wider than the production default (24) so the "tomorrow" test flights are inside it at any time of day.
  windowHours: 24,
  reconcileMinutes: 30,
  graceHours: 3,
  now: () => clockNow,
};
const IN = new Map([
  ['DEL', 'Asia/Kolkata'],
  ['BOM', 'Asia/Kolkata'],
  ['BLR', 'Asia/Kolkata'],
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
      const link = await BookingFlightLinkModel.findOne({
        environment: E,
        bookingId: id,
        active: true,
      }).lean();
      ok(link?.flightUid === a, `${id} is not linked to the shared flight`);
      ok((await snapOf(a!))?.fields.departure_gate === '12', `${id} did not see the update`);
    }
  },
);

// 3 ---------------------------------------------------------------------------------------------
await check('2b. Each airport uses its own time zone for exact UTC', async () => {
  const dxb = new Map([
    ['DXB', 'Asia/Dubai'],
    ['DEL', 'Asia/Kolkata'],
    ['JFK', 'America/New_York'],
    ['SYD', 'Australia/Sydney'],
  ]);
  const mk = (from: string, to: string, departs: string, arrives?: string) => ({
    airline: 'EK',
    flightNumber: '512',
    from,
    to,
    departs,
    arrives,
  });
  const one = (s: ReturnType<typeof mk>, zones = dxb) =>
    desiredSegments([{ legNo: 1, segments: [s] }], zones)[0]!.flight;
  const a = one(mk('DEL', 'DXB', '2026-12-31T09:15:00', '2026-12-31T11:45:00'));
  ok(
    a.bookedDepartureAt.toISOString() === '2026-12-31T03:45:00.000Z',
    'Delhi departure ' + a.bookedDepartureAt.toISOString(),
  );
  ok(
    a.bookedArrivalAt?.toISOString() === '2026-12-31T07:45:00.000Z',
    'Dubai arrival ' + a.bookedArrivalAt?.toISOString(),
  );
  ok(a.timeBasis === 'zone_known', 'both zones known');
  // A UTC time must give the airport's local date, not the UTC date (23:30Z on 31 Dec is 1 Jan in Delhi).
  {
    const del = new Map([['DEL', 'Asia/Kolkata']]);
    const utc = desiredSegments(
      [{ legNo: 1, segments: [mk('DEL', 'BOM', '2026-12-31T23:30:00Z')] }],
      del,
    )[0]!.flight;
    ok(utc.bookedDepartureLocal === '2027-01-01T05:00', 'utc local ' + utc.bookedDepartureLocal);
    ok(flightRefOf(utc as never).localDepartureDate === '2027-01-01', 'provider date');
    const local = desiredSegments(
      [{ legNo: 1, segments: [mk('DEL', 'BOM', '2027-01-01T05:00:00')] }],
      del,
    )[0]!.flight;
    ok(utc.flightUid === local.flightUid, 'same flight as UTC or local gives one id');
    const off = desiredSegments(
      [{ legNo: 1, segments: [mk('DEL', 'BOM', '2027-01-01T05:00:00+05:30')] }],
      new Map(),
    )[0]!.flight;
    ok(off.bookedDepartureLocal === '2027-01-01T05:00', 'offset keeps the sender local digits');
    const west = desiredSegments(
      [{ legNo: 1, segments: [mk('JFK', 'LAX', '2027-01-01T03:00:00Z')] }],
      new Map([['JFK', 'America/New_York']]),
    )[0]!.flight;
    ok(west.bookedDepartureLocal === '2026-12-31T22:00', 'west of UTC goes back a day');
  }
  const b = one(mk('JFK', 'SYD', '2026-12-31T09:15:00'));
  ok(
    b.bookedDepartureAt.toISOString() === '2026-12-31T14:15:00.000Z',
    'New York winter ' + b.bookedDepartureAt.toISOString(),
  );
  const c = one(mk('SYD', 'DEL', '2026-12-31T09:15:00'));
  ok(
    c.bookedDepartureAt.toISOString() === '2026-12-30T22:15:00.000Z',
    'Sydney summer ' + c.bookedDepartureAt.toISOString(),
  );
  const d = one(mk('DEL', 'XXX', '2026-12-31T09:15:00', '2026-12-31T12:00:00'));
  ok(d.timeBasis === 'assumed_utc', 'an airport with no zone stays assumed, never guessed');
});

await check(
  '2c. A flight stored with assumed times is corrected once the zone is known',
  async () => {
    const legs = [
      {
        legNo: 1,
        segments: [
          {
            airline: 'EK',
            flightNumber: '513',
            from: 'DEL',
            to: 'DXB',
            departs: '2026-12-31T09:15:00',
            arrives: '2026-12-31T11:45:00',
          },
        ],
      },
    ];
    const link = (zones: Map<string, string>) =>
      linkBookingFlights({
        environment: E,
        bookingId: 'CHK-ZONE-1',
        segments: desiredSegments(legs, zones),
        bookingPurgeAfter: new Date(Date.now() + 5 * 86_400_000),
      });
    await link(new Map());
    const uid = desiredSegments(legs, new Map())[0]!.flight.flightUid;
    const first = await FlightInstanceModel.findOne({ environment: E, flightUid: uid }).lean();
    ok(first?.timeBasis === 'assumed_utc', 'stored as assumed first');
    await link(
      new Map([
        ['DEL', 'Asia/Kolkata'],
        ['DXB', 'Asia/Dubai'],
      ]),
    );
    const fixed = await FlightInstanceModel.findOne({ environment: E, flightUid: uid }).lean();
    ok(
      fixed?.timeBasis === 'zone_known' &&
        fixed.bookedDepartureAt.toISOString() === '2026-12-31T03:45:00.000Z',
      'corrected to ' + fixed?.bookedDepartureAt.toISOString(),
    );
    await link(new Map());
    const kept = await FlightInstanceModel.findOne({ environment: E, flightUid: uid }).lean();
    ok(kept?.timeBasis === 'zone_known', 'an exact time is never knocked back to assumed');
  },
);

await check('2d. A daily call budget and a kill switch stop calls to the provider', async () => {
  const day = new Date('2027-02-01T10:00:00Z');
  const next = new Date('2027-02-02T10:00:00Z');
  // Twenty workers race for five calls: exactly five get one.
  const race = await Promise.all(
    Array.from({ length: 20 }, () =>
      takeProviderBudget({ environment: E, provider: 'cirium', cap: 5, now: day }),
    ),
  );
  ok(race.filter(Boolean).length === 5, 'five of twenty, got ' + race.filter(Boolean).length);
  ok(
    !(await takeProviderBudget({ environment: E, provider: 'cirium', cap: 5, now: day })),
    'stays refused once full',
  );
  ok(
    await takeProviderBudget({ environment: E, provider: 'cirium', cap: 5, now: next }),
    'a new UTC day starts again',
  );
  ok(
    await takeProviderBudget({ environment: E, provider: 'cirium', cap: 0, now: day }),
    'a cap of 0 means no cap',
  );

  const ref = {
    flightUid: 'FL-x',
    carrier: '6E',
    flightNumber: '1',
    from: 'DEL',
    to: 'BOM',
    bookedDepartureAt: new Date(),
    localDepartureDate: '2027-02-01',
  };
  let allowance = 2;
  let taken = 0;
  let kill = false;
  const alerts: string[] = [];
  const guarded = withBudget(createMockProvider({}), {
    take: async () => {
      taken++;
      return allowance-- > 0;
    },
    killed: () => kill,
    alert: (e) => alerts.push(e),
  });
  await guarded.lookupStatus(ref);
  await guarded.findRules(ref);
  const over = await guarded.lookupStatus(ref).then(
    () => null,
    (e) => e,
  );
  ok(over instanceof ProviderError && over.code === 'QUOTA', 'third call refused as QUOTA');
  ok(alerts.includes('FLIGHT_PROVIDER_BUDGET_USED_UP'), 'an operator alert was raised');
  kill = true;
  const before = taken;
  const stopped = await guarded.createAlertRule(ref).then(
    () => null,
    (e) => e,
  );
  ok(stopped instanceof ProviderError && stopped.code === 'UNAVAILABLE', 'kill switch refuses');
  ok(taken === before, 'a killed call uses none of the budget');
  ok(alerts.includes('FLIGHT_PROVIDER_KILLED'), 'kill switch alert raised');
  // Checking an incoming callback is not a call out, so it still works.
  const raw = JSON.stringify({ provider: 'mock' });
  const refused = (() => {
    try {
      guarded.verifyAndParse(raw, new Headers());
      return false;
    } catch (e) {
      return e instanceof WebhookRejected;
    }
  })();
  ok(refused, 'verification still runs (and rejects the unsigned body) while killed');
});

await check(
  '2e. A first registration costs exactly two provider calls: one lookup, one rule',
  async () => {
    const calls: Array<[string, string]> = [];
    const counting = {
      ...provider,
      lookupStatus: (f: Parameters<typeof provider.lookupStatus>[0]) => (
        calls.push(['lookup', f.flightUid]),
        provider.lookupStatus(f)
      ),
      createAlertRule: (f: Parameters<typeof provider.createAlertRule>[0]) => (
        calls.push(['create', f.flightUid]),
        provider.createAlertRule(f)
      ),
      findRules: (f: Parameters<typeof provider.findRules>[0]) => (
        calls.push(['find', f.flightUid]),
        provider.findRules(f)
      ),
    };
    const s2: EngineSettings = { ...settings, provider: counting };
    const d = day(1);
    const [uid] = await book('CHK-COST-1', [[seg('7771', 'DEL', 'BOM', d)]]);
    await book('CHK-COST-2', [[seg('7771', 'DEL', 'BOM', d)]]);
    const mine = () => calls.filter(([, u]) => u === uid).map(([op]) => op);
    await activateFlights(s2);
    ok(mine().join(',') === 'lookup,create', 'two bookings, one flight: ' + mine().join(','));
    await activateFlights(s2);
    ok(mine().length === 2, 'running again makes no further calls, got ' + mine().join(','));
  },
);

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

await check('16. Cirium adapter, tested against saved sample answers (no network)', async () => {
  const seen: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
  let reply: { status: number; body?: unknown } = { status: 200, body: {} };
  const fakeFetch = (async (url: string, init: RequestInit) => {
    seen.push({
      method: String(init.method),
      url,
      headers: init.headers as Record<string, string>,
    });
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
    });
  }) as unknown as typeof fetch;
  const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'; // a made-up signing secret, used only here
  const cirium = createCiriumProvider({
    baseUrl: 'https://api.sky.cirium.com',
    secret: 'test-secret-not-real',
    webhookUrl: 'https://example.test/api/v1/flight/webhook',
    webhookKey: KEY,
    fetch: fakeFetch,
  });
  const ref = {
    flightUid: 'FL-TEST1',
    carrier: 'AI',
    flightNumber: '101',
    from: 'DEL',
    to: 'BOM',
    bookedDepartureAt: new Date('2026-08-23T03:45:00Z'),
    localDepartureDate: '2026-08-23',
  };
  const statusBody = {
    flightStatuses: [
      {
        flightId: 1234567,
        carrierFsCode: 'AI',
        flightNumber: '101',
        departureAirportFsCode: 'DEL',
        arrivalAirportFsCode: 'BOM',
        status: 'S',
        operationalTimes: {
          scheduledGateDeparture: {
            dateUtc: '2026-08-23T03:45:00.000Z',
            dateLocal: '2026-08-23T09:15:00.000',
          },
          estimatedGateDeparture: {
            dateUtc: '2026-08-23T04:05:00.000Z',
            dateLocal: '2026-08-23T09:35:00.000',
          },
          scheduledGateArrival: {
            dateUtc: '2026-08-23T06:00:00.000Z',
            dateLocal: '2026-08-23T11:30:00.000',
          },
        },
        airportResources: { departureTerminal: '3', departureGate: 'A12' },
      },
      { flightId: 9, departureAirportFsCode: 'DEL', arrivalAirportFsCode: 'GOI', status: 'S' },
    ],
  };

  // Lookup: one GET, right path, right headers, the matching leg, times in UTC.
  reply = { status: 200, body: statusBody };
  const look = await cirium.lookupStatus(ref);
  ok(seen.length === 1 && String(seen[0]!.method) === 'GET', 'lookup is exactly one GET');
  ok(
    seen[0]!.url ===
      'https://api.sky.cirium.com/v1/flights/status/airline/AI/flight-number/101/departure-date/2026-08-23?airport=DEL',
    'lookup url: ' + seen[0]!.url,
  );
  const h = seen[0]!.headers;
  ok(
    h.Authorization === 'test-secret-not-real' && !/bearer/i.test(h.Authorization),
    'raw token, no Bearer',
  );
  ok(h.Accept === 'application/json' && !!h['User-Agent'], 'Accept and User-Agent are always sent');
  ok(look.available && look.providerFlightId === '1234567', 'matched the DEL-BOM leg, not DEL-GOI');
  if (look.available) {
    ok(look.patch.operational_status === 'SCHEDULED', 'status S is SCHEDULED');
    ok(look.patch.estimated_departure_at === '2026-08-23T04:05:00.000Z', 'estimate is UTC');
    ok(
      look.patch.departure_gate === 'A12' && look.patch.departure_terminal === '3',
      'gate and terminal',
    );
    ok(!('actual_departure_at' in look.patch), 'a missing value is left out, not cleared');
  }
  reply = { status: 200, body: { flightStatuses: [] } };
  ok(
    !(await cirium.lookupStatus(ref)).available,
    'no flight found is "not available", not an error',
  );
  reply = { status: 404 };
  ok(!(await cirium.lookupStatus(ref)).available, '404 is "not available"');

  // Errors map to our codes, and each is one request (never retried here).
  const codeFor = async (status: number) => {
    reply = { status };
    seen.length = 0;
    try {
      await cirium.lookupStatus(ref);
    } catch (e) {
      ok(seen.length === 1, 'status ' + status + ' made ' + seen.length + ' requests');
      return e instanceof ProviderError ? e.code : 'other';
    }
    return 'none';
  };
  ok((await codeFor(429)) === 'QUOTA', '429 is QUOTA');
  ok((await codeFor(503)) === 'UNAVAILABLE', '5xx is UNAVAILABLE (retryable)');
  for (const s of [400, 401, 403, 406])
    ok((await codeFor(s)) === 'REJECTED', s + ' is REJECTED (not retried)');

  // Create rule: one POST with our callback address, JSON, all changes, a name with no personal data.
  seen.length = 0;
  reply = { status: 200, body: { rule: { id: '99887766' } } };
  const rule = await cirium.createAlertRule(ref);
  const u = new URL(seen[0]!.url);
  ok(
    rule.ruleId === '99887766' && seen.length === 1 && String(seen[0]!.method) === 'POST',
    'one POST, rule id read',
  );
  ok(
    u.pathname ===
      '/v1/alerts/airline/AI/flight-number/101/departure-airport/DEL/arrival-airport/BOM/departure-date/2026-08-23',
    'rule path ' + u.pathname,
  );
  ok(
    u.searchParams.get('deliverTo') === 'https://example.test/api/v1/flight/webhook' &&
      u.searchParams.get('type') === 'JSON' &&
      u.searchParams.get('events') === 'all' &&
      u.searchParams.get('name') === 'fcx-FL-TEST1',
    'rule query',
  );
  reply = { status: 200, body: { nothing: true } };
  let noId = false;
  try {
    await cirium.createAlertRule(ref);
  } catch {
    noId = true;
  }
  ok(noId, 'an answer with no rule id is an error, never a fake rule');
  seen.length = 0;
  reply = { status: 404 };
  await cirium.deleteAlertRule('99887766');
  ok(
    String(seen[0]!.method) === 'DELETE' && seen[0]!.url.endsWith('/v1/alerts/99887766'),
    'delete, and 404 is fine',
  );

  // Webhook: Cirium's own documented key example, signed with a secret we control.
  const alert = {
    alert: {
      rule: { id: '99887766' },
      flightStatus: {
        ...statusBody.flightStatuses[0],
        status: 'A',
        carrierFsCode: 'MQ',
        flightNumber: '3424',
        departureAirportFsCode: 'ORD',
        arrivalAirportFsCode: 'CLE',
      },
      event: { type: 'ARRIVAL_DELAY', dateTimeRecorded: '2020-04-07T16:16:39.388Z' },
    },
  };
  const key = 'MQ|3424|ORD|CLE|ARRIVAL_DELAY|2020-04-07T16:16:39.388Z';
  const body = JSON.stringify(alert);
  const hdr = (k: string, hash: string) =>
    new Headers({ [CIRIUM_KEY_HEADER]: k, [CIRIUM_HASH_HEADER]: hash });
  const good = cirium.verifyAndParse(body, hdr(key, signCiriumKey(KEY, key)));
  ok(good.provider === 'cirium' && good.event_type === 'ARRIVAL_DELAY', 'good event accepted');
  ok(
    good.provider_rule_id === '99887766' && good.provider_flight_id === '1234567',
    'rule and flight ids carried',
  );
  ok(
    good.source_event_at === '2020-04-07T16:16:39.388Z' &&
      good.patch.operational_status === 'ACTIVE',
    'time and status',
  );
  const reject = (b: string, headers: Headers, want: 'signature' | 'malformed') => {
    try {
      cirium.verifyAndParse(b, headers);
    } catch (e) {
      return e instanceof WebhookRejected && e.reason === want;
    }
    return false;
  };
  ok(
    reject(body, hdr(key, signCiriumKey('wrong-secret-wrong-secret-12', key)), 'signature'),
    'wrong secret refused',
  );
  ok(reject(body, hdr(key, 'zz'), 'signature'), 'garbage hash refused');
  ok(reject(body, new Headers(), 'signature'), 'missing headers refused');
  const other = 'MQ|3424|ORD|CLE|ARRIVAL_DELAY|2020-04-07T17:00:00.000Z';
  ok(
    reject(body, hdr(other, signCiriumKey(KEY, other)), 'malformed'),
    'valid signature on a different event than the body refused',
  );
  ok(reject('not json', hdr(key, signCiriumKey(KEY, key)), 'malformed'), 'non-JSON refused');
  const noKey = createCiriumProvider({
    baseUrl: 'https://api.sky.cirium.com',
    secret: 's',
    fetch: fakeFetch,
  });
  let refusedNoKey = false;
  try {
    noKey.verifyAndParse(body, hdr(key, signCiriumKey(KEY, key)));
  } catch (e) {
    refusedNoKey = e instanceof WebhookRejected;
  }
  ok(refusedNoKey, 'with no signing secret configured every callback is refused');

  // Without credentials the adapter touches nothing.
  const bare = createCiriumProvider();
  let bareRefused = false;
  try {
    await bare.lookupStatus(ref);
  } catch (e) {
    bareRefused = e instanceof ProviderError && e.code === 'NOT_CONFIGURED';
  }
  ok(bareRefused, 'no credentials: refuses');
});

await check('17. With no signing key, a callback only triggers our own lookup', async () => {
  const TOKEN = 'unit-test-token-0123456789abcdef';
  let lookups = 0;
  const seen = (): number => lookups;
  // Other cases leave flights in the window; only this case's own flight is counted.
  const fakeFetch = (async (url: string, init: RequestInit) => {
    const mine = url.includes('/flight-number/8881/');
    if (init.method === 'POST') {
      const other = url.match(/flight-number\/(\w+)\//)?.[1] ?? 'x';
      return new Response(JSON.stringify({ rule: { id: mine ? '555001' : 'other-' + other } }));
    }
    if (mine) lookups++;
    return new Response(
      JSON.stringify({
        flightStatuses: [
          {
            flightId: 4242,
            departureAirportFsCode: 'DEL',
            arrivalAirportFsCode: 'BOM',
            status: 'S',
          },
        ],
      }),
    );
  }) as unknown as typeof fetch;
  const cirium = createCiriumProvider({
    baseUrl: 'https://api.sky.cirium.com',
    secret: 'unit-test-secret',
    webhookUrl: 'https://example.test/api/v1/flight/webhook',
    callbackToken: TOKEN,
    fetch: fakeFetch,
  });
  const s3: EngineSettings = { ...settings, provider: cirium };
  const [uid] = await book('CHK-NUDGE', [[seg('8881', 'DEL', 'BOM', day(1))]]);
  await activateFlights(s3);
  ok(seen() === 1, 'registration made one lookup, got ' + lookups);
  const call = (token: string | undefined, rule = '555001', claim = 'C') =>
    ingestWebhook(
      s3,
      JSON.stringify({
        alert: {
          rule: { id: rule, nameValues: token ? [{ name: 'ft', value: token }] : [] },
          flightStatus: { status: claim, flightNumber: '8881' },
          event: { type: 'CANCELLED', dateTimeRecorded: new Date().toISOString() },
        },
      }),
      new Headers(),
    );
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return e instanceof WebhookRejected;
    }
    return false;
  };
  ok(await refused(call(undefined)), 'no token must be refused');
  ok(await refused(call('wrong-token-wrong-token-0123456')), 'wrong token must be refused');
  ok(seen() === 1, 'refused callbacks must cost no lookup');

  await call(TOKEN);
  ok(seen() === 2, 'a valid callback makes exactly one lookup, got ' + lookups);
  const st = (await snapOf(uid!))?.fields.operational_status;
  ok(
    st === 'SCHEDULED',
    'the body claimed CANCELLED but the stored status came from our lookup: ' + st,
  );

  await call(TOKEN);
  await call(TOKEN);
  ok(seen() === 2, 'repeats inside the cooldown cost nothing, got ' + lookups);
  await call(TOKEN, '999999');
  ok(seen() === 2, 'an unknown rule costs nothing');

  const saved = clockNow;
  clockNow = new Date(clockNow.getTime() + 6 * 60_000);
  try {
    await call(TOKEN);
    ok(seen() === 3, 'after the cooldown one more lookup is allowed, got ' + lookups);
  } finally {
    clockNow = saved;
  }
});

await check('18. A real Cirium answer (Akasa QP 1251) is read correctly', async () => {
  // Trimmed from the first real response on 30 Dec 2026. Note Cirium calls Akasa "AKJ", not "QP".
  const real = {
    request: { airline: { requestedCode: 'QP', fsCode: 'AKJ' } },
    flightStatuses: [
      {
        flightId: 1427995062,
        carrierFsCode: 'AKJ',
        flightNumber: '1251',
        departureAirportFsCode: 'CCU',
        arrivalAirportFsCode: 'BOM',
        departureDate: {
          dateUtc: '2026-12-31T23:30:00.000Z',
          dateLocal: '2027-01-01T05:00:00.000',
        },
        status: 'S',
        operationalTimes: {
          publishedDeparture: {
            dateUtc: '2026-12-31T23:30:00.000Z',
            dateLocal: '2027-01-01T05:00:00.000',
          },
          scheduledGateDeparture: {
            dateUtc: '2026-12-31T23:30:00.000Z',
            dateLocal: '2027-01-01T05:00:00.000',
          },
          publishedArrival: {
            dateUtc: '2027-01-01T02:30:00.000Z',
            dateLocal: '2027-01-01T08:00:00.000',
          },
          scheduledGateArrival: {
            dateUtc: '2027-01-01T02:30:00.000Z',
            dateLocal: '2027-01-01T08:00:00.000',
          },
        },
        delays: {},
        airportResources: {},
      },
    ],
  };
  const p = createCiriumProvider({
    baseUrl: 'https://api.sky.cirium.com',
    secret: 'unit-test-secret',
    fetch: (async () => new Response(JSON.stringify(real))) as unknown as typeof fetch,
  });
  const res = await p.lookupStatus({
    flightUid: 'FL-REAL',
    carrier: 'QP',
    flightNumber: '1251',
    from: 'CCU',
    to: 'BOM',
    bookedDepartureAt: new Date('2026-12-31T23:30:00Z'),
    localDepartureDate: '2027-01-01',
  });
  ok(
    res.available && res.providerFlightId === '1427995062',
    'matched by airports even though the carrier code differs',
  );
  if (res.available) {
    ok(res.patch.operational_status === 'SCHEDULED', 'status S');
    ok(res.patch.scheduled_departure_at === '2026-12-31T23:30:00.000Z', 'departure UTC');
    ok(res.patch.scheduled_arrival_at === '2027-01-01T02:30:00.000Z', 'arrival UTC');
    ok(
      !('departure_gate' in res.patch) && !('estimated_departure_at' in res.patch),
      'empty fields are left out',
    );
  }
});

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
const bookingBody = (
  id: string,
  status = 'confirmed',
  nums: [string, string] = ['2345', '2346'],
) => {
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
    legs: [leg(1, 'DEL', 'BOM', nums[0], day(3)), leg(2, 'BOM', 'DEL', nums[1], day(6))],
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

const HTTP_USER = 'USR-HTTP-1';
async function status(path: string, user: string | null = HTTP_USER, key: string | null = apiKey) {
  const headers: Record<string, string> = {};
  if (key) headers['X-Api-Key'] = key;
  if (user) headers['X-User-Id'] = user;
  const res = await fetch(`${BASE}/api/v1/flight${path}`, { headers });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const flightUidOf = async (bookingId: string, segmentId: string) =>
  (
    await BookingFlightLinkModel.findOne({
      environment: E,
      bookingId,
      segmentId,
      active: true,
    }).lean()
  )?.flightUid as string;

await check(
  '2/11. HTTP: round trip in order, partial data, and who may ask',
  async () => {
    const stored = await http('POST', '/booking', {
      ...bookingBody('CHK-HTTP-1'),
      user_id: HTTP_USER,
    });
    ok(stored.status === 201, `booking ${stored.status}`);
    const s = await status('/status?izhinga_booking_id=CHK-HTTP-1');
    ok(s.status === 200, `status ${s.status}`);
    ok(s.json.schema_version !== undefined, 'one answer: the full shape');
    const f = s.json.flights;
    ok(f.length === 2 && f[0].segment_id === 'L1-S1' && f[1].segment_id === 'L2-S1', 'order');
    ok(f[0].departure.scheduled_at < f[1].departure.scheduled_at, 'legs mixed up');
    ok(
      f[0].status.display === 'STATUS_PENDING' &&
        f[0].status.data_state === 'NOT_AVAILABLE' &&
        f[0].departure.estimated_at === null,
      'pending shape',
    );
    ok(f[0].status.monitoring === 'PENDING', 'monitoring state');
    const one = await status('/status?izhinga_booking_id=CHK-HTTP-1&segment_id=L2-S1');
    ok(one.json.flights.length === 1 && one.json.flights[0].segment_id === 'L2-S1', 'segment');
    ok(
      (await status('/status?izhinga_booking_id=CHK-HTTP-1&segment_id=L9-S9')).status === 404,
      'missing segment',
    );
    ok(
      (await status('/status?izhinga_booking_id=CHK-HTTP-1', HTTP_USER, null)).status === 401,
      'no key',
    );
    ok(
      (await status('/status?izhinga_booking_id=CHK-HTTP-1', null)).status === 200,
      'no user: key only',
    );
    ok(
      (await status('/status?izhinga_booking_id=CHK-HTTP-1', 'USR-OTHER')).status === 404,
      'other',
    );
    ok((await status('/status?izhinga_booking_id=NEVER-SENT')).status === 404, 'unknown booking');
    ok((await status('/status')).status === 400, 'missing id');
    ok(
      (await status('/status?izhinga_booking_id=CHK-HTTP-1&response_version=1')).status === 400,
      'the old version is refused',
    );
    ok(
      (await status('/status?izhinga_booking_id=CHK-HTTP-1&response_version=2')).status === 200,
      'version 2 still accepted',
    );
  },
  true,
);

await check(
  'HTTP end to end: booking, signed event, status; bad signature changes nothing',
  async () => {
    await http('POST', '/booking', { ...bookingBody('CHK-HTTP-2'), user_id: HTTP_USER });
    const q = '/status?izhinga_booking_id=CHK-HTTP-2';
    const first = (await status(q)).json.flights[0];
    const uid = await flightUidOf('CHK-HTTP-2', 'L1-S1');
    ok(typeof uid === 'string' && uid.startsWith('FL-'), 'no flight id');
    const dep = Date.parse(first.departure.scheduled_at);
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
    ok((await status(q)).json.flights[0].departure.gate === null, 'bad event changed status');
    const sent = await signedPost(ev);
    ok(sent.status === 202 && sent.json.duplicate === false, `event ${sent.status}`);
    ok((await signedPost(ev)).json.duplicate === true, 'repeat not a duplicate');
    const after = (await status(q)).json.flights[0];
    ok(
      after.departure.gate === '12' &&
        after.departure.estimated_at === est &&
        after.departure.delay_minutes === 50 &&
        after.status.display === 'DELAYED',
      'status not updated',
    );
    ok(
      after.data_provenance.live_status_source === 'MOCK' &&
        after.data_provenance.last_successful_fetch_at !== null,
      'source missing',
    );
    ok((await signedPost({ nope: true })).status === 400, 'malformed accepted');
    const cancelled = await http('POST', '/booking', {
      izhinga_booking_id: 'CHK-HTTP-2',
      booking_status: 'cancelled',
    });
    ok(cancelled.status === 200, 'cancel');
    const gone = await status(q);
    ok(gone.status === 200 && gone.json.booking_status === 'cancelled', 'cancelled booking');
    ok(
      (await FlightInstanceModel.countDocuments({ environment: E, flightUid: uid })) === 1,
      'flight vanished with the booking',
    );
  },
  true,
);

// ---- V2 customer experience (FLT-06 V2 Phase 1) ---------------------------------------------
const NOW = new Date('2027-01-01T10:00:00.000Z');
const vin = (over: Partial<V2FlightInput> = {}): V2FlightInput => ({
  fields: null,
  fieldTimes: null,
  source: null,
  lastCheckedAt: null,
  sourceUpdatedAt: null,
  lastAttemptAt: null,
  bookedDepartureAt: '2027-01-01T12:00:00.000Z',
  bookedArrivalAt: '2027-01-01T14:30:00.000Z',
  bookedDepartureTerminal: '3',
  bookedArrivalTerminal: null,
  monitoring: 'ACTIVE',
  now: NOW,
  staleMinutes: 90,
  delayThresholdMin: 15,
  serveCached: true,
  departureZone: 'Asia/Kolkata',
  arrivalZone: 'Asia/Kolkata',
  timeBasis: 'zone_known',
  ...over,
});
const fresh = (fields: Record<string, string | null>, minutesAgo = 5): Partial<V2FlightInput> => ({
  fields,
  fieldTimes: Object.fromEntries(Object.keys(fields).map((k) => [k, '2027-01-01T09:55:00.000Z'])),
  source: 'CIRIUM',
  lastCheckedAt: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(),
  sourceUpdatedAt: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(),
});

await check('V2 A01/A06: no live data gives the booked schedule and invents nothing', async () => {
  const v = viewV2(vin());
  ok(v.display_status === 'STATUS_PENDING' && v.status_basis === 'BOOKED_SCHEDULE', 'basis');
  ok(v.data_state === 'NOT_AVAILABLE' && v.operational_status === null, 'state');
  ok(
    v.estimated_departure_at === null && v.departure_gate === null && v.baggage_claim === null,
    'invented value',
  );
  ok(v.departure_delay_minutes === null && v.arrival_delay_minutes === null, 'zero delay');
  ok(v.scheduled_departure_at === '2027-01-01T12:00:00.000Z', 'booked time lost');
  ok(v.departure_terminal === '3', 'booked terminal lost');
  ok(v.data_provenance.field_sources.departure_terminal!.source === 'BOOKING', 'terminal source');
  ok(v.data_provenance.field_sources.departure_gate!.source === null, 'gate source');
});

await check(
  'V2 A02: a fresh verified delay is DELAYED with exact minutes, UTC and local time',
  async () => {
    const v = viewV2(
      vin(
        fresh({
          operational_status: 'SCHEDULED',
          scheduled_departure_at: '2027-01-01T12:00:00.000Z',
          estimated_departure_at: '2027-01-01T12:40:00.000Z',
          departure_gate: 'B12',
        }),
      ),
    );
    ok(v.display_status === 'DELAYED' && v.departure_delay_minutes === 40, 'delay');
    ok(v.data_state === 'CURRENT' && v.status_basis === 'LIVE_PROVIDER', 'freshness');
    ok(v.departure_local === '2027-01-01T17:30:00+05:30', `local ${v.departure_local}`);
    ok(v.departure_timezone === 'Asia/Kolkata', 'zone');
    ok(v.data_provenance.field_sources.departure_gate!.source === 'CIRIUM', 'gate source');
    ok(v.data_provenance.field_sources.departure_gate!.data_state === 'CURRENT', 'gate state');
  },
);

await check(
  'V2 A03: an old answer is STATUS_PENDING, last-known values kept, never ON_TIME',
  async () => {
    const v = viewV2(
      vin(
        fresh(
          {
            operational_status: 'SCHEDULED',
            scheduled_departure_at: '2027-01-01T12:00:00.000Z',
            estimated_departure_at: '2027-01-01T12:00:00.000Z',
            departure_gate: 'B12',
          },
          300,
        ),
      ),
    );
    ok(v.display_status === 'STATUS_PENDING', `shown ${v.display_status}`);
    ok(v.data_state === 'STALE' && v.status_basis === 'CACHED_PROVIDER', 'state');
    ok(v.departure_gate === 'B12' && v.operational_status === 'SCHEDULED', 'last known dropped');
    ok(
      v.data_provenance.field_sources.departure_gate!.data_state === 'STALE',
      'gate not marked stale',
    );
  },
);

await check('V2 B15: no estimate is not on time and not a zero delay', async () => {
  const v = viewV2(
    vin(
      fresh({
        operational_status: 'SCHEDULED',
        scheduled_departure_at: '2027-01-01T12:00:00.000Z',
      }),
    ),
  );
  ok(v.display_status === 'SCHEDULED', `shown ${v.display_status}`);
  ok(v.departure_delay_minutes === null, 'delay invented');
  const early = viewV2(
    vin(
      fresh({
        operational_status: 'SCHEDULED',
        scheduled_departure_at: '2027-01-01T12:00:00.000Z',
        estimated_departure_at: '2027-01-01T11:50:00.000Z',
      }),
    ),
  );
  ok(early.display_status === 'ON_TIME' && early.departure_delay_minutes === 0, 'early flight');
  const small = viewV2(
    vin(
      fresh({
        operational_status: 'SCHEDULED',
        scheduled_departure_at: '2027-01-01T12:00:00.000Z',
        estimated_departure_at: '2027-01-01T12:10:00.000Z',
      }),
    ),
  );
  ok(small.display_status === 'ON_TIME' && small.departure_delay_minutes === 10, 'small delay');
});

await check('V2: a verified cancellation or landing is kept when the data is old', async () => {
  const c = viewV2(vin(fresh({ operational_status: 'CANCELLED' }, 900)));
  ok(c.display_status === 'CANCELLED' && c.data_state === 'STALE', 'cancelled lost');
  const l = viewV2(vin(fresh({ operational_status: 'LANDED' }, 900)));
  ok(l.display_status === 'LANDED', 'landed lost');
});

await check(
  'V2 B08: LANDED until the gate arrival is verified; a gate number alone is not ARRIVED',
  async () => {
    const landed = viewV2(
      vin(
        fresh({
          operational_status: 'LANDED',
          actual_runway_arrival_at: '2027-01-01T09:50:00.000Z',
          arrival_gate: '14',
        }),
      ),
    );
    ok(landed.display_status === 'LANDED', `shown ${landed.display_status}`);
    const arrived = viewV2(
      vin(
        fresh({
          operational_status: 'LANDED',
          actual_runway_arrival_at: '2027-01-01T09:50:00.000Z',
          actual_gate_arrival_at: '2027-01-01T09:58:00.000Z',
          arrival_gate: '14',
        }),
      ),
    );
    ok(arrived.display_status === 'ARRIVED', `shown ${arrived.display_status}`);
    ok(
      arrived.actual_runway_arrival_at !== null && arrived.actual_gate_arrival_at !== null,
      'times',
    );
  },
);

await check(
  'V2 A04: provider disabled or cache not allowed gives the booked schedule only',
  async () => {
    const held = fresh({ operational_status: 'SCHEDULED', departure_gate: 'B12' });
    const v = viewV2(vin({ ...held, serveCached: false }));
    ok(
      v.status_basis === 'BOOKED_SCHEDULE' && v.departure_gate === null && v.source === null,
      'cache served',
    );
    ok(v.data_provenance.last_successful_fetch_at === null, 'fetch time leaked');
    const status = (
      provider: 'mock' | 'cirium' | 'none',
      configured: boolean,
      enabled: boolean,
      kill = false,
    ) =>
      providerStatusOf({
        provider,
        configured,
        monitoringEnabled: enabled,
        killSwitch: kill,
        bookingCancelled: false,
        flights: [{ monitoring: 'ACTIVE', data: 'CURRENT', display: 'SCHEDULED' }],
      });
    ok(status('none', true, true) === 'NOT_CONFIGURED', 'none');
    ok(status('cirium', false, true) === 'NOT_CONFIGURED', 'no credentials');
    ok(status('cirium', true, false) === 'DISABLED', 'monitoring off');
    ok(status('cirium', true, true, true) === 'DISABLED', 'kill switch');
    ok(status('cirium', true, true) === 'AVAILABLE', 'available');
    ok(
      providerStatusOf({
        provider: 'cirium',
        configured: true,
        monitoringEnabled: true,
        killSwitch: false,
        bookingCancelled: false,
        flights: [{ monitoring: 'DEGRADED', data: 'STALE', display: 'STATUS_PENDING' }],
      }) === 'UNAVAILABLE',
      'outage',
    );
  },
);

await check('V2 B16: an unknown time zone never shows a confirmed local time', async () => {
  const v = viewV2(vin({ timeBasis: 'assumed_utc', departureZone: null, arrivalZone: null }));
  ok(
    v.departure_local === null && v.arrival_local === null && v.departure_timezone === null,
    'local shown',
  );
  ok(v.time_basis === 'assumed_utc', 'basis');
  ok(localIso('2027-01-01T05:00:00.000Z', 'Asia/Kolkata') === '2027-01-01T10:30:00+05:30', 'IST');
  ok(
    localIso('2027-01-01T12:00:00.000Z', 'America/Sao_Paulo') === '2027-01-01T09:00:00-03:00',
    'negative offset',
  );
  ok(localIso('2027-01-01T12:00:00.000Z', 'UTC') === '2027-01-01T12:00:00+00:00', 'UTC');
  ok(localIso('2027-01-01T12:00:00.000Z', 'Not/AZone') === null, 'bad zone');
});

const IST_TIMING = {
  code: '6E',
  domestic: { opensMinutesBefore: 2880, closesMinutesBefore: 60, confirmed: true },
};
const ci = (over: Record<string, unknown> = {}) =>
  webCheckinView({
    passengers: ['PAX01', 'PAX02'],
    ticketed: true,
    bookingCancelled: false,
    international: false,
    airline: '6E',
    timing: IST_TIMING,
    scheduledDepartureAt: '2027-01-01T12:00:00.000Z',
    timeBasis: 'zone_known',
    job: null,
    passPassengers: new Set<string>(),
    now: NOW,
    linkPath: '/api/v1/flight/check-in-link?x=1',
    ...over,
  } as Parameters<typeof webCheckinView>[0]);

await check(
  'V2 A07/A09/A10: check-in needs evidence; opening the page proves nothing',
  async () => {
    const none = ci();
    ok(
      none.availability === 'EXPECTED_OPEN' && none.availability_basis === 'AIRLINE_RULE',
      'rule basis',
    );
    ok(
      none.completion_status === 'NOT_STARTED' && none.checked_in_passengers === 0,
      'false completion',
    );
    ok(none.pending_passengers === 2 && none.eligible_passengers === 2, 'counts');
    ok(none.check_in_url !== null, 'link missing while open');
    const part = ci({ passPassengers: new Set(['PAX01']) });
    ok(part.completion_status === 'PARTIALLY_COMPLETED', part.completion_status);
    ok(part.checked_in_passengers === 1 && part.pending_passengers === 1, 'partial counts');
    ok(
      part.passengers[0]!.status === 'COMPLETED' && part.passengers[1]!.status === 'PENDING',
      'per passenger',
    );
    const all = ci({ job: { status: 'completed', finishedAt: NOW } });
    ok(all.completion_status === 'COMPLETED' && all.pending_passengers === 0, 'complete');
    ok(all.check_in_url === null, 'link after completion');
    const closed = ci({ scheduledDepartureAt: '2027-01-01T10:30:00.000Z' });
    ok(closed.availability === 'CLOSED' && closed.check_in_url === null, 'closed');
    const early = ci({ scheduledDepartureAt: '2027-01-08T12:00:00.000Z' });
    ok(early.availability === 'NOT_OPEN' && early.opens_at !== null, 'not open');
    ok(ci({ timing: undefined }).availability === 'UNKNOWN', 'no rule');
    ok(ci({ timeBasis: 'assumed_utc' }).availability === 'UNKNOWN', 'unknown clock');
    ok(ci({ timing: { code: '6E', autoCheckin: true } }).availability === 'NOT_SUPPORTED', 'auto');
    const zero = ci({ passengers: [] });
    ok(
      zero.completion_status === 'NOT_APPLICABLE' && zero.eligible_passengers === 0,
      'zero eligible',
    );
  },
);

await check(
  'V2 A08/A15: passes match the right traveller and a loose pass is never guessed',
  async () => {
    const pass = (id: string, pax?: string): PassInput => ({
      id,
      passengerId: pax,
      contentType: 'application/pdf',
      createdAt: NOW,
    });
    const two = boardingPassView({
      passengers: ['PAX01', 'PAX02'],
      passes: [pass('p1', 'PAX01')],
      checkedIn: new Set(['PAX01', 'PAX02']),
    });
    ok(
      two.status === 'PARTIALLY_AVAILABLE' && two.total_available === 1 && two.total_required === 2,
      'partial',
    );
    ok(two.passengers[0]!.document_url === '/api/v1/flight/documents/p1/download', 'url');
    ok(
      two.passengers[1]!.document_url === null && two.passengers[1]!.status === 'PENDING',
      'pending',
    );
    const loose = boardingPassView({
      passengers: ['PAX01', 'PAX02'],
      passes: [pass('p9')],
      checkedIn: new Set(),
    });
    ok(loose.total_available === 0 && loose.status === 'NOT_AVAILABLE', 'a pass was guessed');
    const solo = boardingPassView({
      passengers: ['PAX01'],
      passes: [pass('p2')],
      checkedIn: new Set(),
    });
    ok(solo.status === 'AVAILABLE' && solo.passengers[0]!.document_id === 'p2', 'single traveller');
    ok(
      boardingPassView({ passengers: [], passes: [], checkedIn: new Set() }).status ===
        'NOT_APPLICABLE',
      'none',
    );
  },
);

await check('V2 next action: a fixed order, cancellation first, nothing invented', async () => {
  const seg = (over: Record<string, unknown> = {}) => ({
    segment_id: 'L1-S1',
    display_status: 'SCHEDULED',
    data_state: 'CURRENT',
    departure_gate: null,
    baggage_claim: null,
    gate_changed_at: null,
    checkin: ci(),
    pass: boardingPassView({ passengers: ['PAX01', 'PAX02'], passes: [], checkedIn: new Set() }),
    ...over,
  });
  const act = (segments: unknown[], over: Record<string, unknown> = {}) =>
    nextActionOf({
      bookingCancelled: false,
      segments: segments as Parameters<typeof nextActionOf>[0]['segments'],
      now: NOW,
      ...over,
    });
  // ---- the check schedule: cheap far away, closer near departure and landing ----
  {
    const dep = new Date('2027-01-10T10:00:00Z');
    const arr = new Date('2027-01-10T13:00:00Z');
    const at = (hFromDep: number) => new Date(dep.getTime() + hFromDep * 3_600_000);
    const gap = (from: Date, far = 360) =>
      checkIntervalMin({ from, departureAt: dep, arrivalAt: arr, farMinutes: far });
    ok(gap(at(-20)) === 360, 'far gap ' + gap(at(-20)));
    ok(gap(at(-5)) === 180, 'mid gap');
    ok(gap(at(-2)) === 60, 'near departure gap');
    ok(gap(at(1)) === 180, 'in the air gap');
    ok(gap(at(2.5)) === 60, 'near landing gap');
    ok(gap(at(-2), 30) === 30, 'the longest-gap setting still caps every phase');
    // A gap never skips over the start of a busier phase.
    const n = nextCheckAt({ from: at(-7), departureAt: dep, arrivalAt: arr, farMinutes: 360 });
    ok(n.getTime() === at(-6).getTime(), 'lands on the 6 h boundary ' + n.toISOString());
    const n2 = nextCheckAt({ from: at(0.2), departureAt: dep, arrivalAt: arr, farMinutes: 360 });
    ok(n2.getTime() === at(2).getTime(), 'lands one hour before arrival');
    // A whole flight, from monitoring start (24 h out) to release (3 h after landing).
    let cur = at(-24);
    const times: Date[] = [];
    while (cur.getTime() < at(6).getTime()) {
      cur = nextCheckAt({ from: cur, departureAt: dep, arrivalAt: arr, farMinutes: 360 });
      if (cur.getTime() < at(6).getTime()) times.push(cur);
    }
    const nearDeparture = times.filter((x) => x >= at(-3) && x <= dep).length;
    ok(times.length >= 8 && times.length <= 16, 'checks per flight ' + times.length);
    ok(nearDeparture >= 3, 'checks in the last 3 h before departure ' + nearDeparture);
    const gaps = times.map(
      (x, i) => x.getTime() - (i ? times[i - 1]!.getTime() : at(-24).getTime()),
    );
    ok(Math.max(...gaps) <= 360 * 60_000, 'no gap above the longest-gap setting');
    ok(staleAfterMinutes(90, 360) === 540 && staleAfterMinutes(90, 60) === 90, 'stale window');
    console.log('   (schedule: ' + times.length + ' re-checks over a 3 h flight)');
  }
  ok(act([seg()])?.type === 'COMPLETE_WEB_CHECK_IN', 'check-in');
  {
    const wait = act([
      seg({
        departure_timezone: 'Asia/Kolkata',
        checkin: {
          ...seg().checkin,
          availability: 'NOT_OPEN',
          opens_at: '2026-12-30T23:30:00.000Z',
        },
      }),
    ]);
    ok(
      wait?.description === 'Web check-in is expected to open at 2026-12-31 05:00 (Asia/Kolkata).',
      'local text ' + wait?.description,
    );
  }
  ok(act([seg()], { bookingCancelled: true })?.type === 'CONTACT_SUPPORT', 'cancelled booking');
  ok(act([seg({ display_status: 'CANCELLED' })])?.type === 'CONTACT_SUPPORT', 'cancelled flight');
  ok(
    act([seg({ departure_gate: 'B12', gate_changed_at: new Date(NOW.getTime() - 600_000) })])
      ?.type === 'VIEW_UPDATED_GATE',
    'gate',
  );
  ok(
    act([
      seg({
        departure_gate: 'B12',
        gate_changed_at: new Date(NOW.getTime() - 600_000),
        data_state: 'STALE',
      }),
    ])?.type === 'COMPLETE_WEB_CHECK_IN',
    'stale gate directed the customer',
  );
  ok(
    act([seg({ checkin: ci({ scheduledDepartureAt: '2027-01-08T12:00:00.000Z' }) })])?.type ===
      'WAIT_FOR_CHECK_IN',
    'wait',
  );
  const doneCi = ci({ job: { status: 'completed', finishedAt: NOW } });
  const withPass = boardingPassView({
    passengers: ['PAX01', 'PAX02'],
    passes: [
      { id: 'a', passengerId: 'PAX01', contentType: 'application/pdf', createdAt: NOW },
      { id: 'b', passengerId: 'PAX02', contentType: 'application/pdf', createdAt: NOW },
    ],
    checkedIn: new Set(['PAX01', 'PAX02']),
  });
  ok(act([seg({ checkin: doneCi, pass: withPass })])?.type === 'VIEW_BOARDING_PASS', 'view pass');
  const noPass = boardingPassView({
    passengers: ['PAX01', 'PAX02'],
    passes: [],
    checkedIn: new Set(['PAX01', 'PAX02']),
  });
  ok(act([seg({ checkin: doneCi, pass: noPass })])?.type === 'GET_BOARDING_PASS', 'get pass');
  ok(
    act([seg({ display_status: 'LANDED', baggage_claim: '7' })])?.type ===
      'VIEW_BAGGAGE_INFORMATION',
    'belt',
  );
  ok(act([seg({ display_status: 'LANDED' })]) === null, 'fabricated a belt action');
  const ordered = act([seg({ display_status: 'DEPARTED' }), { ...seg(), segment_id: 'L2-S1' }]);
  ok(ordered?.segment_id === 'L2-S1', 'earliest unfinished segment');
});

await check(
  'V2 B06/B07: delay, reschedule, gate assigned then changed are separate real events',
  async () => {
    const base = {
      scheduled_departure_at: '2027-01-01T12:00:00.000Z',
      operational_status: 'SCHEDULED',
    };
    const delayed = describeChanges(
      base,
      { ...base, estimated_departure_at: '2027-01-01T12:40:00.000Z' },
      ['estimated_departure_at'],
    );
    ok(delayed.length === 1 && delayed[0]!.type === 'FLIGHT_DELAYED', 'delay');
    const small = describeChanges(
      base,
      { ...base, estimated_departure_at: '2027-01-01T12:05:00.000Z' },
      ['estimated_departure_at'],
    );
    ok(small.length === 0, 'a 5 minute shift was recorded as a delay');
    const moved = describeChanges(
      base,
      { ...base, scheduled_departure_at: '2027-01-01T13:00:00.000Z' },
      ['scheduled_departure_at'],
    );
    ok(moved.length === 1 && moved[0]!.type === 'FLIGHT_TIME_CHANGED', 'reschedule');
    const first = describeChanges({}, { scheduled_departure_at: '2027-01-01T12:00:00.000Z' }, [
      'scheduled_departure_at',
    ]);
    ok(first.length === 0, 'first sight of a schedule recorded as a change');
    const g1 = describeChanges({}, { departure_gate: 'B12' }, ['departure_gate']);
    const g2 = describeChanges({ departure_gate: 'B12' }, { departure_gate: 'C4' }, [
      'departure_gate',
    ]);
    ok(g1[0]!.type === 'GATE_ASSIGNED' && g2[0]!.type === 'GATE_CHANGED', 'gate events');
    ok(g1[0]!.dedupeKey !== g2[0]!.dedupeKey, 'same key for two gate events');
    ok(
      describeChanges({}, { departure_gate: null }, ['departure_gate']).length === 0,
      'cleared gate made an event',
    );
    const land = describeChanges(
      { operational_status: 'ACTIVE' },
      { operational_status: 'LANDED' },
      ['operational_status'],
    );
    const arr = describeChanges({}, { actual_gate_arrival_at: '2027-01-01T09:58:00.000Z' }, [
      'actual_gate_arrival_at',
    ]);
    ok(
      land[0]!.type === 'FLIGHT_LANDED' && arr[0]!.type === 'FLIGHT_ARRIVED',
      'landing vs arrival',
    );
    const fix = describeChanges(
      { operational_status: 'CANCELLED' },
      { operational_status: 'SCHEDULED' },
      ['operational_status'],
    );
    ok(fix[0]!.type === 'FLIGHT_STATUS_CORRECTED', 'correction');
    const belt = describeChanges({}, { baggage_claim: '7' }, ['baggage_claim']);
    ok(belt[0]!.type === 'BAGGAGE_ASSIGNED', 'belt');
    const ticketTerminal = describeChanges({}, { departure_terminal: '3' }, ['departure_terminal']);
    ok(ticketTerminal.length === 0, 'first terminal recorded as a change');
  },
);

await check('V2: activities are newest first, capped, and carry stable ids', async () => {
  const drafts = Array.from({ length: 60 }, (_, i) => ({
    key: `k${i}`,
    type: 'FLIGHT_DELAYED',
    segment_id: 'L1-S1',
    passenger_id: null,
    status: 'COMPLETED' as const,
    source: 'CIRIUM' as const,
    occurred_at: new Date(NOW.getTime() + i * 1000),
  }));
  const a = activityList(drafts, 50);
  ok(a.length === 50 && a[0]!.occurred_at > a[1]!.occurred_at, 'order or cap');
  ok(JSON.stringify(a) === JSON.stringify(activityList([...drafts].reverse(), 50)), 'not stable');
  ok(new Set(a.map((x) => x.activity_id)).size === 50, 'duplicate ids');
});

// ---- V2 over HTTP ---------------------------------------------------------------------------
const USER = 'USR-CHECK-1';
async function v2(path: string, user: string | null = USER, key: string | null = apiKey) {
  const headers: Record<string, string> = {};
  if (key) headers['X-Api-Key'] = key;
  if (user) headers['X-User-Id'] = user;
  const res = await fetch(`${BASE}/api/v1/flight${path}`, { headers, redirect: 'manual' });
  return {
    status: res.status,
    json: (await res.json().catch(() => null)) as any,
    headers: res.headers,
  };
}
const withUser = (body: ReturnType<typeof bookingBody>, user = USER) => ({
  ...body,
  user_id: user,
});

await check(
  'V2 HTTP A01/A13/A14: shape, order and who may ask',
  async () => {
    const stored = await http(
      'POST',
      '/booking',
      withUser(bookingBody('CHK-V2-1', 'confirmed', ['7101', '7102'])),
    );
    ok(stored.status === 201, `booking ${stored.status}`);
    const r = await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=2');
    ok(r.status === 200, `status ${r.status}`);
    const j = r.json;
    ok(
      j.schema_version === '2.0' &&
        j.izhinga_booking_id === 'CHK-V2-1' &&
        typeof j.revision === 'number',
      'envelope',
    );
    // What the app already holds is not sent back.
    ok(
      j.booking_status === undefined &&
        j.journey_type === undefined &&
        j.passenger_count === undefined &&
        j.documents === undefined &&
        j.flight_tracking.consent_given === undefined,
      'booking details repeated',
    );
    ok(
      j.flights.length === 2 &&
        j.flights[0].segment_id === 'L1-S1' &&
        j.flights[1].segment_id === 'L2-S1',
      'order',
    );
    const f = j.flights[0];
    ok(f.status.display === 'STATUS_PENDING' && f.status.basis === 'BOOKED_SCHEDULE', 'fallback');
    ok(f.status.data_state === 'NOT_AVAILABLE' && f.departure.estimated_at === null, 'invented');
    // The scratch database has no airport table, so the zone may be unknown: then no local time is shown.
    ok(
      f.time_basis === 'zone_known'
        ? typeof f.departure.scheduled_local === 'string' && f.departure.timezone !== null
        : f.departure.scheduled_local === null && f.departure.timezone === null,
      'local time does not follow the time basis',
    );
    ok(f.web_check_in && f.boarding_pass, 'internal modules');
    for (const gone of [
      'flight_uid',
      'leg_no',
      'flight_number',
      'airline_name',
      'origin',
      'destination',
      'operating_airline_code',
      'operating_flight_number',
      'booked_departure_at',
      'booked_arrival_at',
      'actual_departure_at',
      'actual_arrival_at',
      'source',
      'source_updated_at',
      'last_checked_at',
      'baggage_allowance',
      'display_status',
      'status_basis',
      'departure_gate',
      'departure_terminal',
      'estimated_departure_at',
      'baggage_claim',

      'airport_guidance',
      'boarding',
      'connection',
      'flight_track',
    ]) {
      ok(!(gone in f), `${gone} should not be sent`);
    }
    ok(
      Object.keys(f.data_provenance.field_sources).sort().join() ===
        'arrival_gate,baggage_claim,departure_gate,operational_status',
      'field sources',
    );
    ok(!('source' in f.web_check_in.passengers[0]), 'passenger source');
    ok(
      Object.keys(f).sort().join() ===
        'arrival,boarding_pass,data_provenance,departure,diverted_to,segment_id,status,time_basis,web_check_in',
      'flight keys',
    );
    ok(
      Object.keys(f.departure).sort().join() ===
        'actual_gate_at,actual_gate_local,actual_runway_at,actual_runway_local,delay_minutes,estimated_at,estimated_local,gate,scheduled_at,scheduled_local,terminal,timezone',
      'departure keys',
    );
    ok('baggage_claim' in f.arrival && 'terminal' in f.arrival, 'arrival keys');
    ok(
      f.web_check_in.window && f.web_check_in.counts && f.boarding_pass.counts,
      'grouped check-in and pass',
    );
    ok(f.web_check_in.passengers[0].passenger_id === 'PAX01', 'passenger id');
    ok('provider_status' in j.flight_tracking, 'tracking');
    ok(
      j.activities.some((a: any) => a.type === 'BOOKING_CONFIRMED'),
      'activity',
    );
    ok((r.headers.get('cache-control') ?? '').includes('no-store'), 'cache header');
    // who may ask
    ok(
      (await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=2', null)).status === 200,
      'no user header: key only',
    );
    ok(
      (await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=2', 'USR-OTHER')).status ===
        404,
      'other user',
    );
    ok(
      (await v2('/status?izhinga_booking_id=NEVER&response_version=2', 'USR-OTHER')).status === 404,
      'unknown',
    );
    ok(
      (await v2('/status?izhinga_booking_id=NEVER&response_version=2', null)).status === 404,
      'unknown no user',
    );
    const hidden = await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=2', 'USR-OTHER');
    ok(JSON.stringify(hidden.json).includes('CHK-V2-1') === false, 'existence or id leaked');
    ok(
      (await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=3')).status === 400,
      'bad version',
    );
    ok(
      (await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=2', USER, null)).status ===
        401,
      'no key',
    );
    // scope
    const one = await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=2&segment_id=L2-S1');
    ok(one.json.flights.length === 1 && one.json.flights[0].segment_id === 'L2-S1', 'segment');
    ok(
      one.json.next_action === null ||
        one.json.next_action.segment_id === 'L2-S1' ||
        one.json.next_action.segment_id === null,
      'next action not scoped',
    );
    ok(
      (await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=2&segment_id=L9-S9'))
        .status === 404,
      'segment 404',
    );
    // There is one answer: with or without response_version.
    const plain = await v2('/status?izhinga_booking_id=CHK-V2-1');
    ok(
      plain.status === 200 && plain.json.schema_version !== undefined,
      'default is the full shape',
    );
    ok(
      (await v2('/status?izhinga_booking_id=CHK-V2-1&response_version=1')).status === 400,
      'old version refused',
    );
  },
  true,
);

await check(
  'V2 HTTP B01/B05/B07: repeat reads change nothing; real changes add one event each',
  async () => {
    await http(
      'POST',
      '/booking',
      withUser(bookingBody('CHK-V2-2', 'confirmed', ['7201', '7202'])),
    );
    const q = '/status?izhinga_booking_id=CHK-V2-2&response_version=2';
    const a = (await v2(q)).json;
    const b = (await v2(q)).json;
    ok(a.revision === b.revision, 'revision moved on a read');
    ok(JSON.stringify(a.activities) === JSON.stringify(b.activities), 'activities moved on a read');
    ok(a.response_generated_at !== undefined, 'generated time');
    const uid = await flightUidOf('CHK-V2-2', 'L1-S1');
    const at = (n: number) => new Date(Date.now() + n * 1000).toISOString();
    const send = (
      id: string,
      patch: Record<string, unknown>,
      n: number,
      type = 'DEPARTURE_DELAY',
    ) =>
      signedPost({
        provider: 'mock',
        event_id: id,
        event_type: type,
        flight_uid: uid,
        source_event_at: at(n),
        patch,
      });
    const sched = a.flights[0].departure.scheduled_at as string;
    const late = new Date(Date.parse(sched) + 40 * 60_000).toISOString();
    ok(
      (
        await send(
          'v2-d1',
          {
            operational_status: 'SCHEDULED',
            scheduled_departure_at: sched,
            estimated_departure_at: late,
          },
          1,
        )
      ).status === 202,
      'delay event',
    );
    ok(
      (await send('v2-g1', { departure_gate: 'B12' }, 2, 'DEPARTURE_GATE')).status === 202,
      'gate event',
    );
    ok(
      (await send('v2-g1', { departure_gate: 'B12' }, 2, 'DEPARTURE_GATE')).json.duplicate === true,
      'duplicate',
    );
    ok(
      (await send('v2-g2', { departure_gate: 'C4' }, 3, 'DEPARTURE_GATE')).status === 202,
      'gate change',
    );
    ok(
      (await send('v2-g3', { departure_gate: 'C4' }, 4, 'DEPARTURE_GATE')).status === 202,
      'same gate again',
    );
    const c = (await v2(q)).json;
    const f = c.flights[0];
    ok(
      f.status.display === 'DELAYED' && f.departure.delay_minutes === 40,
      `delay ${f.status.display}`,
    );
    ok(
      f.status.basis === 'LIVE_PROVIDER' &&
        f.status.data_state === 'CURRENT' &&
        f.departure.gate === 'C4',
      'live',
    );
    const types = c.activities.map((x: any) => x.type);
    ok(types.filter((t: string) => t === 'FLIGHT_DELAYED').length === 1, 'delay events');
    ok(types.filter((t: string) => t === 'GATE_ASSIGNED').length === 1, 'assigned events');
    ok(types.filter((t: string) => t === 'GATE_CHANGED').length === 1, 'changed events');
    ok(c.revision > a.revision, 'revision did not move on real changes');
    const d = (await v2(q)).json;
    ok(d.revision === c.revision, 'revision moved on a repeat read');
    ok(c.flight_tracking.provider_status !== undefined, 'provider status');
    // The return leg has no live data yet, so the booking as a whole is still partly on the booked schedule.
    ok(
      c.flight_tracking.fallback_active === true && c.flights[1].status.basis === 'BOOKED_SCHEDULE',
      'fallback flag',
    );
    const onlyFirst = (await v2(q + '&segment_id=L1-S1')).json;
    ok(onlyFirst.flight_tracking.fallback_active === false, 'live segment flagged as fallback');
    ok(
      c.next_action?.type === 'COMPLETE_WEB_CHECK_IN' ||
        c.next_action?.type === 'VIEW_UPDATED_GATE' ||
        c.next_action === null ||
        typeof c.next_action.type === 'string',
      'next action',
    );
  },
  true,
);

await check(
  'V2 HTTP A12: a cancelled booking is a 200 with no check-in action',
  async () => {
    await http(
      'POST',
      '/booking',
      withUser(bookingBody('CHK-V2-3', 'confirmed', ['7301', '7302'])),
    );
    const cancelled = await http('POST', '/booking', {
      izhinga_booking_id: 'CHK-V2-3',
      booking_status: 'cancelled',
    });
    ok(cancelled.status === 200, 'cancel');
    const r = await v2('/status?izhinga_booking_id=CHK-V2-3&response_version=2');
    ok(r.status === 200 && r.json.booking_status === 'cancelled', `v2 ${r.status}`);
    ok(r.json.next_action?.type === 'CONTACT_SUPPORT', 'next action');
    ok(
      Array.isArray(r.json.flights) && r.json.flights.length === 0,
      'cancelled booking still lists flights',
    );
    ok(r.json.flight_tracking.tracking_enabled === false, 'tracking on for a cancelled booking');
    ok(
      (await v2('/status?izhinga_booking_id=CHK-V2-3&response_version=2', 'USR-OTHER')).status ===
        404,
      'cancelled booking readable by another user',
    );
    ok(
      r.json.activities.some((x: any) => x.type === 'BOOKING_CANCELLED'),
      'activity',
    );
    const link = await v2('/check-in-link?izhinga_booking_id=CHK-V2-3&segment_id=L1-S1');
    ok(link.status === 409, `link ${link.status}`);
  },
  true,
);

await check(
  'V2 HTTP A07/A08/A15: two travellers, one pass, secure download rules',
  async () => {
    const id = 'CHK-V2-4';
    const body = bookingBody(id, 'confirmed', ['7401', '7402']);
    const leg1 = body.legs[0]!;
    const two = {
      ...body,
      user_id: USER,
      legs: [
        {
          ...leg1,
          passengers: [
            ...leg1.passengers,
            { ...leg1.passengers[0]!, first_name: 'Second', ticket_number: '1234567890124' },
          ],
        },
        body.legs[1]!,
      ],
    };
    ok((await http('POST', '/booking', two)).status === 201, 'booking');
    const stored = await FlightBookingModel.findOne({ bookingId: id });
    ok(stored !== null, 'stored');
    const job = await CheckinJobModel.create({
      airline: '6E',
      status: 'waiting',
      fingerprint: `fp-${id}-${Date.now()}`,
      bookingHint: '••••23',
      customerRef: id,
      customerName: 'Test Traveller',
      createdBy: new Types.ObjectId(),
    });
    await FlightBookingModel.updateOne({ bookingId: id }, { $set: { 'legs.0.jobId': job._id } });
    const pass = await BoardingPassModel.create({
      jobId: job._id,
      airline: '6E',
      customerRef: id,
      customerName: 'Test Traveller',
      passengerId: 'PAX01',
      objectKey: `boarding-passes/check-${id}-${Date.now()}.pdf`,
      fileName: 'pass.pdf',
      contentType: 'application/pdf',
      sizeBytes: 10,
      sha256: 'a'.repeat(64),
    });
    const q = `/status?izhinga_booking_id=${id}&response_version=2`;
    const r = await v2(q);
    const f = r.json.flights[0];
    ok(f.web_check_in.counts.eligible === 2 && f.web_check_in.counts.checked_in === 1, 'counts');
    ok(
      f.web_check_in.completion_status === 'PARTIALLY_COMPLETED' &&
        f.web_check_in.counts.pending === 1,
      'partial',
    );
    ok(
      f.boarding_pass.status === 'PARTIALLY_AVAILABLE' && f.boarding_pass.counts.available === 1,
      'pass state',
    );
    ok(
      f.boarding_pass.passengers[0].document_url ===
        `/api/v1/flight/documents/${String(pass._id)}/download`,
      'url',
    );
    ok(f.boarding_pass.passengers[1].document_url === null, 'unavailable pass has a url');
    ok(r.json.flights[1].boarding_pass.counts.available === 0, 'pass leaked to the return leg');
    ok(
      r.json.activities.some((x: any) => x.type === 'BOARDING_PASS_AVAILABLE'),
      'activity',
    );
    // download: ownership is checked before anything else
    const dl = `/documents/${String(pass._id)}/download`;
    {
      const nu = await v2(dl, null);
      ok(nu.status === 302 || nu.status === 503, `no user header: key only ${nu.status}`);
    }
    ok((await v2(dl, 'USR-OTHER')).status === 404, 'other user');
    ok((await v2('/documents/ffffffffffffffffffffffff/download')).status === 404, 'unknown');
    ok((await v2('/documents/not-an-id/download')).status === 404, 'bad id');
    ok((await v2(dl, USER, null)).status === 401, 'no key');
    const mine = await v2(dl);
    ok(mine.status === 302 || mine.status === 503, `owner ${mine.status}`);
    ok(
      mine.status !== 302 || !(mine.headers.get('location') ?? '').includes('objectKey'),
      'key shown',
    );
    // the check-in link
    const link = await v2(`/check-in-link?izhinga_booking_id=${id}&segment_id=L1-S1`);
    ok(link.status === 200 && /^https:\/\//.test(link.json.check_in_url), `link ${link.status}`);
    ok(JSON.stringify(link.json).includes('ABC123') === false, 'pnr in link');
    ok(
      (await v2(`/check-in-link?izhinga_booking_id=${id}&segment_id=L1-S1`, 'USR-OTHER')).status ===
        404,
      'link other user',
    );
    ok(
      (await v2(`/check-in-link?izhinga_booking_id=${id}&segment_id=L1-S1`, null)).status === 200,
      'link without a user header',
    );
    ok(
      (await v2(`/check-in-link?izhinga_booking_id=${id}&segment_id=L9-S9`)).status === 404,
      'link segment',
    );
    // once the staff task is done every traveller counts, and the next action moves on
    await CheckinJobModel.updateOne(
      { _id: job._id },
      { $set: { status: 'completed', finishedAt: new Date() } },
    );
    const after = (await v2(q)).json.flights[0];
    ok(
      after.web_check_in.completion_status === 'COMPLETED' &&
        after.web_check_in.counts.pending === 0,
      'completed',
    );
    ok(after.boarding_pass.status === 'PARTIALLY_AVAILABLE', 'second pass invented');
    // a pass removed (invalidated) is no longer offered
    await BoardingPassModel.deleteOne({ _id: pass._id });
    const gone = (await v2(q)).json.flights[0];
    ok(
      gone.boarding_pass.counts.available === 0 &&
        gone.boarding_pass.passengers[0].document_url === null,
      'stale link',
    );
    ok((await v2(dl)).status === 404, 'removed pass still downloads');
  },
  true,
);

await drainInbox(settings);
console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
await disconnectMongo();
process.exit(failed > 0 ? 1 : 0);
