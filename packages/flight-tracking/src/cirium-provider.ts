import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { CanonicalEvent, FlightPatch } from '@izhinga/contracts';
import { statusFromCode } from './normalise';
import {
  ProviderError,
  WebhookRejected,
  type FlightProvider,
  type FlightRef,
  type Lookup,
  type ProviderRule,
} from './provider';

export const CIRIUM_KEY_HEADER = 'cirium-flex-alert-key';
export const CIRIUM_HASH_HEADER = 'cirium-flex-alert-hash';
/** The name/value pair sent as "_ft=<token>" when a rule is created and echoed in each alert. */
export const CALLBACK_TOKEN_NAME = 'ft';
const CALLBACK_TOKEN_PAIR = `_${CALLBACK_TOKEN_NAME}`;

const sameSecret = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export interface CiriumConfig {
  /** Account base URL. "/v1" is added when it is not there. */
  baseUrl: string;
  /** The API secret, sent as-is in the Authorization header. Never logged. */
  secret: string;
  /** HTTPS address Cirium posts alerts to (our FLT-07 webhook). Needed to create rules. */
  webhookUrl?: string;
  /** Secret that signs alert callbacks (Cirium calls it the app key). Without it none is accepted. */
  webhookKey?: string;
  /**
   * Used when Cirium cannot sign callbacks (new Sky accounts have no signing key). A secret we
   * attach to each rule and Cirium echoes back. It only proves the caller knows it, so callbacks
   * checked this way are treated as hints and never as data.
   */
  callbackToken?: string;
  userAgent?: string;
  timeoutMs?: number;
  /** Replaceable for tests so no network is touched. */
  fetch?: typeof fetch;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/** A Cirium date object {dateUtc, dateLocal} to an ISO UTC string, or undefined. */
function utc(v: unknown): string | undefined {
  const raw = str(obj(v)?.dateUtc);
  if (!raw) return undefined;
  const t = new Date(raw);
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString();
}

function text(v: unknown): string | undefined {
  const s = str(v)?.trim();
  return s && s.length <= 16 ? s : undefined;
}

/**
 * Cirium's flightStatus object to our patch. Only fields Cirium actually gave are set, so a
 * missing value never wipes what we already know.
 */
export function patchFromCirium(fs: Json): FlightPatch {
  const times = obj(fs.operationalTimes) ?? {};
  const res = obj(fs.airportResources) ?? {};
  const patch: Record<string, unknown> = {};
  const put = (k: keyof FlightPatch, v: string | undefined) => {
    if (v !== undefined) patch[k] = v;
  };
  const code = str(fs.status);
  if (code) patch.operational_status = statusFromCode(code);
  put('scheduled_departure_at', utc(times.scheduledGateDeparture) ?? utc(times.publishedDeparture));
  put('estimated_departure_at', utc(times.estimatedGateDeparture));
  put('actual_departure_at', utc(times.actualGateDeparture));
  put('scheduled_arrival_at', utc(times.scheduledGateArrival) ?? utc(times.publishedArrival));
  put('estimated_arrival_at', utc(times.estimatedGateArrival));
  put('actual_arrival_at', utc(times.actualGateArrival));
  put('actual_runway_departure_at', utc(times.actualRunwayDeparture));
  put('actual_runway_arrival_at', utc(times.actualRunwayArrival));
  put('actual_gate_departure_at', utc(times.actualGateDeparture));
  put('actual_gate_arrival_at', utc(times.actualGateArrival));
  put('departure_terminal', text(res.departureTerminal));
  put('departure_gate', text(res.departureGate));
  put('arrival_terminal', text(res.arrivalTerminal));
  put('arrival_gate', text(res.arrivalGate));
  put('baggage_claim', text(res.baggage));
  const div = str(fs.divertedAirportFsCode);
  if (div && div.length === 3) patch.diverted_to = div;
  return patch as FlightPatch;
}

/** Cirium's alert event type to ours. Unrecognised names become UNKNOWN, never a guess. */
export function eventTypeFromCirium(type: string): CanonicalEvent['event_type'] {
  const t = type.trim().toUpperCase();
  if (t.includes('CANCEL')) return 'CANCELLED';
  if (t.includes('DIVERT')) return 'DIVERTED';
  if (t.includes('ARRIVAL_GATE')) return 'ARRIVAL_GATE';
  if (t.includes('DEPARTURE_GATE')) return 'DEPARTURE_GATE';
  if (t.includes('BAGGAGE')) return 'BAGGAGE';
  if (t.includes('DEPARTURE_DELAY')) return 'DEPARTURE_DELAY';
  if (t.includes('ARRIVAL_DELAY')) return 'ARRIVAL_DELAY';
  if (t.includes('EQUIPMENT')) return 'EQUIPMENT_ADJUSTMENT';
  if (t.includes('PRE_DEPARTURE') || t.includes('PREDEP')) return 'PRE_DEPARTURE_STATUS';
  if (t.includes('LAND') || t === 'ARRIVED' || t === 'ARRIVAL') return 'LANDED';
  if (t.includes('DEPARTURE') || t.includes('EN_ROUTE')) return 'EN_ROUTE';
  if (t.includes('ADJUST') || t.includes('TIME') || t.includes('CHANGE')) return 'TIME_ADJUSTMENT';
  return 'UNKNOWN';
}

/** The string Cirium signs: carrier|number|from|to|event type|event time. */
export function alertKeyOf(alert: Json): string | undefined {
  const fs = obj(alert.flightStatus);
  const ev = obj(alert.event);
  if (!fs || !ev) return undefined;
  const fsCode = (flat: string, nested: string) => str(fs[flat]) ?? str(obj(fs[nested])?.fs);
  const parts = [
    fsCode('carrierFsCode', 'carrier'),
    str(fs.flightNumber) ??
      (typeof fs.flightNumber === 'number' ? String(fs.flightNumber) : undefined),
    fsCode('departureAirportFsCode', 'departureAirport'),
    fsCode('arrivalAirportFsCode', 'arrivalAirport'),
    str(ev.type),
    str(ev.dateTimeRecorded) ?? str(alert.dateTimeRecorded),
  ];
  return parts.every((p) => p !== undefined) ? parts.join('|') : undefined;
}

export function signCiriumKey(webhookKey: string, alertKey: string): string {
  return createHmac('sha512', webhookKey).update(alertKey, 'utf8').digest('hex');
}

/**
 * The unsigned path. Proves only that the caller knows our token, then reads one thing from the
 * body: which rule it is for. Nothing else in the body is used.
 */
function hintFromCallback(rawBody: string, token: string): CanonicalEvent {
  let json: Json | undefined;
  try {
    json = obj(JSON.parse(rawBody));
  } catch {
    throw new WebhookRejected('malformed');
  }
  const alert = obj(json?.alert) ?? json;
  const rule = obj(alert?.rule);
  const pairs = Array.isArray(rule?.nameValues) ? rule.nameValues.map(obj) : [];
  const given = str(pairs.find((p) => p?.name === CALLBACK_TOKEN_NAME)?.value);
  if (!given || !sameSecret(given, token)) throw new WebhookRejected('signature');
  const id = rule?.id;
  if (typeof id !== 'string' && typeof id !== 'number') throw new WebhookRejected('malformed');
  return {
    provider: 'cirium',
    event_type: 'UNKNOWN',
    provider_rule_id: String(id),
    source_event_at: new Date().toISOString(),
    patch: {},
    refresh_only: true,
  };
}

const pad = (s: string) => encodeURIComponent(s.trim());

/**
 * Cirium Sky API. It makes a network call only when a method is used, never when it is created.
 * Each call is one request and is never retried here: a retry costs trial queries, so the engine
 * decides when to try again. Only the status code and a short code leave this file, never a body.
 */
export function createCiriumProvider(config?: CiriumConfig): FlightProvider {
  if (!config) {
    // No credentials: refuse everything, touch nothing.
    const notReady = (): never => {
      throw new ProviderError('NOT_CONFIGURED');
    };
    return {
      name: 'cirium',
      source: 'CIRIUM',
      lookupStatus: async () => notReady(),
      createAlertRule: async () => notReady(),
      findRules: async () => notReady(),
      deleteAlertRule: async () => notReady(),
      verifyAndParse: () => notReady(),
    };
  }
  const base = config.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1';
  const doFetch = config.fetch ?? fetch;
  const userAgent = config.userAgent ?? 'izhinga-flight-cx/1.0';

  async function call(method: 'GET' | 'POST' | 'DELETE', path: string): Promise<Json | undefined> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), config!.timeoutMs ?? 15_000);
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: {
          Authorization: config!.secret,
          Accept: 'application/json',
          'User-Agent': userAgent,
        },
        signal: ctl.signal,
        redirect: 'error',
      });
    } catch {
      throw new ProviderError('TIMEOUT');
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) return undefined;
    if (res.status === 429) throw new ProviderError('QUOTA');
    if (res.status >= 500) throw new ProviderError('UNAVAILABLE');
    // 400, 401, 403, 406: our request or token is wrong. Retrying only spends queries.
    if (!res.ok) throw new ProviderError('REJECTED');
    try {
      return obj(await res.json());
    } catch {
      throw new ProviderError('UNAVAILABLE');
    }
  }

  const flightPath = (f: FlightRef) =>
    `airline/${pad(f.carrier)}/flight-number/${pad(f.flightNumber)}`;

  return {
    name: 'cirium',
    source: 'CIRIUM',

    async lookupStatus(f: FlightRef): Promise<Lookup> {
      const body = await call(
        'GET',
        `/flights/status/${flightPath(f)}/departure-date/${pad(f.localDepartureDate)}?airport=${pad(f.from)}`,
      );
      const list = Array.isArray(body?.flightStatuses) ? body.flightStatuses.map(obj) : [];
      const hit = list.find(
        (s) =>
          s &&
          str(s.departureAirportFsCode) === f.from.toUpperCase() &&
          str(s.arrivalAirportFsCode) === f.to.toUpperCase(),
      );
      if (!hit) return { available: false };
      const id = hit.flightId;
      return {
        available: true,
        ...(typeof id === 'number' || typeof id === 'string'
          ? { providerFlightId: String(id) }
          : {}),
        patch: patchFromCirium(hit),
        sourceAt: new Date(),
      };
    },

    async createAlertRule(f: FlightRef): Promise<ProviderRule> {
      if (!config.webhookUrl) throw new ProviderError('NOT_CONFIGURED');
      const q = new URLSearchParams({
        deliverTo: config.webhookUrl,
        type: 'JSON',
        events: 'all',
        name: `fcx-${f.flightUid}`,
        ...(config.callbackToken ? { [CALLBACK_TOKEN_PAIR]: config.callbackToken } : {}),
      });
      const body = await call(
        'POST',
        `/alerts/${flightPath(f)}/departure-airport/${pad(f.from)}/arrival-airport/${pad(f.to)}/departure-date/${pad(f.localDepartureDate)}?${q}`,
      );
      const rule = obj(body?.rule);
      const id = rule?.id;
      if (typeof id !== 'string' && typeof id !== 'number') throw new ProviderError('UNAVAILABLE');
      return {
        ruleId: String(id),
        ...(f.providerFlightId ? { providerFlightId: f.providerFlightId } : {}),
      };
    },

    /**
     * Recovery only. Cirium lists rule ids without their flights, so each look-up is a call: we
     * read the newest few and match the rule name we gave. Called only after an uncertain create.
     */
    async findRules(f: FlightRef): Promise<ProviderRule[]> {
      const list = await call('GET', '/alerts/');
      const ids = (Array.isArray(list?.ruleIds) ? list.ruleIds : [])
        .map((v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : ''))
        .filter(Boolean)
        .sort((a, b) => Number(b) - Number(a))
        .slice(0, 5);
      const found: ProviderRule[] = [];
      for (const id of ids) {
        const body = await call('GET', `/alerts/${pad(id)}`);
        if (str(obj(body?.rule)?.name) === `fcx-${f.flightUid}`) found.push({ ruleId: id });
      }
      return found;
    },

    async deleteAlertRule(ruleId: string): Promise<void> {
      await call('DELETE', `/alerts/${pad(ruleId)}`); // already gone (404) is fine
    },

    verifyAndParse(rawBody, headers): CanonicalEvent {
      if (!config.webhookKey && config.callbackToken)
        return hintFromCallback(rawBody, config.callbackToken);
      const key = headers.get(CIRIUM_KEY_HEADER);
      const given = headers.get(CIRIUM_HASH_HEADER);
      // Without the signing secret nothing can be trusted, so nothing is accepted.
      if (!config.webhookKey || !key || !given) throw new WebhookRejected('signature');
      const want = Buffer.from(signCiriumKey(config.webhookKey, key), 'hex');
      const have = /^[0-9a-f]+$/i.test(given) ? Buffer.from(given, 'hex') : Buffer.alloc(0);
      if (want.length !== have.length || !timingSafeEqual(want, have)) {
        throw new WebhookRejected('signature');
      }
      let json: Json | undefined;
      try {
        json = obj(JSON.parse(rawBody));
      } catch {
        throw new WebhookRejected('malformed');
      }
      const alert = obj(json?.alert) ?? json;
      // The signed key must describe this very body, or a valid header could carry another event.
      if (!alert || alertKeyOf(alert) !== key) throw new WebhookRejected('malformed');
      const fs = obj(alert.flightStatus) as Json;
      const ev = obj(alert.event) as Json;
      const recorded = new Date(String(ev.dateTimeRecorded ?? alert.dateTimeRecorded));
      if (Number.isNaN(recorded.getTime())) throw new WebhookRejected('malformed');
      const rule = obj(alert.rule);
      const ruleId = rule?.id;
      return {
        provider: 'cirium',
        event_id: createHash('sha256').update(key).digest('hex').slice(0, 40),
        event_type: eventTypeFromCirium(String(ev.type)),
        ...(typeof ruleId === 'string' || typeof ruleId === 'number'
          ? { provider_rule_id: String(ruleId) }
          : {}),
        ...(typeof fs.flightId === 'number' || typeof fs.flightId === 'string'
          ? { provider_flight_id: String(fs.flightId) }
          : {}),
        source_event_at: recorded.toISOString(),
        patch: patchFromCirium(fs),
      };
    },
  };
}

/** Builds the adapter from settings, or the refusing placeholder when credentials are missing. */
export function ciriumProviderFromEnv(env: {
  CIRIUM_API_BASE_URL?: string | undefined;
  CIRIUM_API_SECRET?: string | undefined;
  CIRIUM_WEBHOOK_URL?: string | undefined;
  CIRIUM_WEBHOOK_KEY?: string | undefined;
  CIRIUM_WEBHOOK_TOKEN?: string | undefined;
}): FlightProvider {
  if (!env.CIRIUM_API_BASE_URL || !env.CIRIUM_API_SECRET) return createCiriumProvider();
  return createCiriumProvider({
    baseUrl: env.CIRIUM_API_BASE_URL,
    secret: env.CIRIUM_API_SECRET,
    ...(env.CIRIUM_WEBHOOK_URL ? { webhookUrl: env.CIRIUM_WEBHOOK_URL } : {}),
    ...(env.CIRIUM_WEBHOOK_KEY ? { webhookKey: env.CIRIUM_WEBHOOK_KEY } : {}),
    ...(env.CIRIUM_WEBHOOK_TOKEN ? { callbackToken: env.CIRIUM_WEBHOOK_TOKEN } : {}),
  });
}
