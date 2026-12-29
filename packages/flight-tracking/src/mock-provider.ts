import { createHmac, timingSafeEqual } from 'node:crypto';
import { canonicalEventSchema } from '@izhinga/contracts';
import {
  ProviderError,
  WebhookRejected,
  type FlightProvider,
  type FlightRef,
  type Lookup,
  type ProviderRule,
} from './provider';

export const MOCK_SIGNATURE_HEADER = 'x-mock-signature';

/** The signature a mock event must carry: hex HMAC-SHA256 of the exact request bytes. */
export function signMockBody(secret: string, rawBody: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

export interface MockOptions {
  /** Secret that signs test events. Without it every callback is refused. */
  webhookSecret?: string;
  /** Test switches: make the next calls fail the way a real provider can. */
  failLookup?: 'TIMEOUT' | 'QUOTA' | 'UNAVAILABLE';
  /** The rule is created at the provider but the answer is lost. */
  loseCreateAnswer?: boolean;
  now?: () => Date;
}

/**
 * A stand-in that invents nothing about real flights: it says a flight is scheduled at its booked
 * time and keeps its own rule list for the run. Every record it produces is tagged MOCK.
 */
export function createMockProvider(options: MockOptions = {}): FlightProvider & {
  readonly rules: Map<string, ProviderRule & { flightUid: string }>;
  options: MockOptions;
} {
  const rules = new Map<string, ProviderRule & { flightUid: string }>();
  const now = () => (options.now ?? (() => new Date()))();
  return {
    name: 'mock',
    source: 'MOCK',
    rules,
    options,
    async lookupStatus(flight: FlightRef): Promise<Lookup> {
      if (options.failLookup) throw new ProviderError(options.failLookup);
      const dep = flight.bookedDepartureAt.toISOString();
      return {
        available: true,
        providerFlightId: `mock-flight-${flight.flightUid}`,
        sourceAt: now(),
        patch: {
          operational_status: 'SCHEDULED',
          scheduled_departure_at: dep,
          estimated_departure_at: dep,
        },
      };
    },
    async createAlertRule(flight: FlightRef): Promise<ProviderRule> {
      const rule = {
        ruleId: `mock-rule-${flight.flightUid}`,
        providerFlightId: `mock-flight-${flight.flightUid}`,
        flightUid: flight.flightUid,
      };
      rules.set(rule.ruleId, rule);
      if (options.loseCreateAnswer) {
        options.loseCreateAnswer = false;
        throw new ProviderError('TIMEOUT');
      }
      return rule;
    },
    async findRules(flight: FlightRef): Promise<ProviderRule[]> {
      return [...rules.values()].filter((r) => r.flightUid === flight.flightUid);
    },
    async deleteAlertRule(ruleId: string): Promise<void> {
      rules.delete(ruleId);
    },
    verifyAndParse(rawBody, headers) {
      const secret = options.webhookSecret;
      const given = headers.get(MOCK_SIGNATURE_HEADER);
      if (!secret || !given) throw new WebhookRejected('signature');
      const want = Buffer.from(signMockBody(secret, rawBody), 'hex');
      const have = Buffer.from(given, 'hex');
      if (want.length !== have.length || !timingSafeEqual(want, have)) {
        throw new WebhookRejected('signature');
      }
      let json: unknown;
      try {
        json = JSON.parse(rawBody);
      } catch {
        throw new WebhookRejected('malformed');
      }
      const parsed = canonicalEventSchema.safeParse(json);
      if (!parsed.success || parsed.data.provider !== 'mock')
        throw new WebhookRejected('malformed');
      return parsed.data;
    },
  };
}
