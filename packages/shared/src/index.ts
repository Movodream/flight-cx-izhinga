export type CheckStatus = 'ok' | 'fail' | 'skipped';

export interface HealthCheckResult {
  name: string;
  status: CheckStatus;
  latencyMs: number;
  /** Stable code only. Never raw provider/driver error text. */
  errorCode?: 'TIMEOUT' | 'UNAVAILABLE';
}
