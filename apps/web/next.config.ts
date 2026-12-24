import type { NextConfig } from 'next';
import { loadRootEnvFile } from '../../packages/config/src/load-env';

// Local development: share the repo-root .env with the worker. Real env always wins.
loadRootEnvFile();

const isProd = process.env.NODE_ENV === 'production';

/**
 * Place photos open from short-lived signed links to the private storage bucket, so the page may
 * load images from that one storage origin and nowhere else. Worked out from the S3 settings.
 */
function storageImageOrigins(): string[] {
  const { S3_ENDPOINT, S3_BUCKET, S3_REGION = 'us-east-1', S3_FORCE_PATH_STYLE } = process.env;
  if (!S3_BUCKET) return [];
  if (S3_ENDPOINT) {
    try {
      const url = new URL(S3_ENDPOINT);
      const pathStyle = ['1', 'true', 'yes'].includes((S3_FORCE_PATH_STYLE ?? '').toLowerCase());
      return [pathStyle ? url.origin : `${url.protocol}//${S3_BUCKET}.${url.host}`, url.origin];
    } catch {
      return [];
    }
  }
  return [
    `https://${S3_BUCKET}.s3.${S3_REGION}.amazonaws.com`,
    `https://s3.${S3_REGION}.amazonaws.com`,
  ];
}

/**
 * Everything the console loads comes from this origin: fonts are self-hosted by next/font, API
 * calls go to this origin, and boarding passes open in a new tab from a signed link (not governed
 * by this page's policy). Next injects small inline bootstrap scripts, so scripts and styles allow
 * 'unsafe-inline'. Development needs eval for hot reload, so the policy is production only.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  ['img-src', "'self'", 'data:', 'blob:', ...storageImageOrigins()].join(' '),
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const SECURITY_HEADERS = [
  ...(isProd ? [{ key: 'Content-Security-Policy', value: CSP }] : []),
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
];

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  reactStrictMode: true,
  serverExternalPackages: ['mongoose', 'ioredis', 'pino'],
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

export default config;
