import type { CanonicalEvent, FlightPatch } from '@izhinga/contracts';

/** The flight a provider is asked about. Built from our own record. */
export interface FlightRef {
  flightUid: string;
  carrier: string;
  flightNumber: string;
  from: string;
  to: string;
  bookedDepartureAt: Date;
  /** The booked local date, as the provider is usually asked for it. */
  localDepartureDate: string;
  providerFlightId?: string | null;
}

export type ProviderErrorCode = 'TIMEOUT' | 'QUOTA' | 'UNAVAILABLE' | 'NOT_CONFIGURED' | 'REJECTED';

export class ProviderError extends Error {
  constructor(public readonly code: ProviderErrorCode) {
    super(code);
    this.name = 'ProviderError';
  }
}

export class WebhookRejected extends Error {
  constructor(public readonly reason: 'signature' | 'malformed') {
    super(reason);
    this.name = 'WebhookRejected';
  }
}

export type Lookup =
  | { available: true; providerFlightId?: string; patch: FlightPatch; sourceAt: Date }
  | { available: false };

export interface ProviderRule {
  ruleId: string;
  providerFlightId?: string;
}

/**
 * The only place that knows a provider. The status reducer, the worker and both routes use these
 * types and never see a provider's own format.
 */
export interface FlightProvider {
  readonly name: 'mock' | 'cirium';
  readonly source: 'MOCK' | 'CIRIUM';
  lookupStatus(flight: FlightRef): Promise<Lookup>;
  createAlertRule(flight: FlightRef): Promise<ProviderRule>;
  /** Rules that already exist for the flight, to recover from an uncertain create. */
  findRules(flight: FlightRef): Promise<ProviderRule[]>;
  deleteAlertRule(ruleId: string): Promise<void>;
  /** Checks who sent the callback and turns it into our event. Throws WebhookRejected. */
  verifyAndParse(rawBody: string, headers: { get(name: string): string | null }): CanonicalEvent;
}
