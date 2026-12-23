import { createReadyHandler } from '@/lib/health';
import { getChecks, getMeta } from '@/lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createReadyHandler(getMeta, getChecks);
