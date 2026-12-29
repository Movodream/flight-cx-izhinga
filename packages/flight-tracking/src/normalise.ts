import type { OperationalStatus } from '@izhinga/contracts';

/**
 * Provider status codes to ours. PROVISIONAL: these are the documented one-letter codes
 * (S, A, L, C, D, R, U) and must be checked against real Cirium responses before go-live. Anything
 * we do not recognise becomes UNKNOWN, never "on time".
 */
export function statusFromCode(code: string | null | undefined): OperationalStatus {
  switch ((code ?? '').trim().toUpperCase()) {
    case 'S':
    case 'SCHEDULED':
      return 'SCHEDULED';
    case 'A':
    case 'ACTIVE':
      return 'ACTIVE';
    case 'L':
    case 'LANDED':
      return 'LANDED';
    case 'C':
    case 'CANCELLED':
      return 'CANCELLED';
    case 'D':
    case 'DIVERTED':
      return 'DIVERTED';
    case 'R':
    case 'REDIRECTED':
      return 'REDIRECTED';
    default:
      return 'UNKNOWN';
  }
}
