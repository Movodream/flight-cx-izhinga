import { ProviderError, type FlightProvider } from './provider';

/**
 * Placeholder for Cirium. It makes no network call. Every method refuses until the real adapter is
 * written against Cirium's actual responses and signature scheme, which we do not have yet.
 */
export function createCiriumProvider(): FlightProvider {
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
    verifyAndParse() {
      // Without the documented verification a callback cannot be trusted, so none is accepted.
      return notReady();
    },
  };
}
