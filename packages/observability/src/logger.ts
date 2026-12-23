import pino, { type Logger } from 'pino';

const SENSITIVE_KEYS = [
  'pnr',
  'locator',
  'passengerName',
  'firstName',
  'lastName',
  'fullName',
  'dob',
  'dateOfBirth',
  'passport',
  'passportNumber',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
  'authorization',
  'cookie',
  'otp',
  'password',
  'secret',
  'apiKey',
  'rawPayload',
  'payload',
  'body',
  'document',
  'barcode',
  'signedUrl',
  'location',
  'latitude',
  'longitude',
  'lat',
  'lng',
];

/** Redaction happens inside pino before any sink sees the record. */
export const REDACT_PATHS: string[] = [
  ...SENSITIVE_KEYS,
  ...SENSITIVE_KEYS.map((k) => `*.${k}`),
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
];

export function createLogger(options: { service: string; level?: string }): Logger {
  return pino({
    level: options.level ?? 'info',
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  });
}
