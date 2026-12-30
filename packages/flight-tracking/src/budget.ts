import { ProviderError, type FlightProvider } from './provider';

export interface BudgetOptions {
  /** Takes one call from today's allowance. False when it is used up. */
  take: () => Promise<boolean>;
  /** True when an operator has switched the provider off. Checked before every call. */
  killed: () => boolean;
  /** Only codes. Called when a call is refused, so a person can see why data stopped. */
  alert?: (event: string, data?: Record<string, unknown>) => void;
}

/**
 * Puts a daily call allowance and an off switch around a provider. A refused call fails like any
 * provider quota problem, so the existing back-off applies and the last known status is kept. Only
 * calls out to the provider count; checking an incoming callback is free.
 */
export function withBudget(provider: FlightProvider, o: BudgetOptions): FlightProvider {
  async function gate(): Promise<void> {
    if (o.killed()) {
      o.alert?.('FLIGHT_PROVIDER_KILLED', { provider: provider.name });
      throw new ProviderError('UNAVAILABLE');
    }
    if (!(await o.take())) {
      o.alert?.('FLIGHT_PROVIDER_BUDGET_USED_UP', { provider: provider.name });
      throw new ProviderError('QUOTA');
    }
  }
  return {
    name: provider.name,
    source: provider.source,
    lookupStatus: async (f) => (await gate(), provider.lookupStatus(f)),
    createAlertRule: async (f) => (await gate(), provider.createAlertRule(f)),
    findRules: async (f) => (await gate(), provider.findRules(f)),
    deleteAlertRule: async (id) => (await gate(), provider.deleteAlertRule(id)),
    verifyAndParse: (raw, headers) => provider.verifyAndParse(raw, headers),
  };
}
