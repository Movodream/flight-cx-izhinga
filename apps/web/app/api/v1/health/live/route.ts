import { createLiveHandler } from '@/lib/health';
import { getMeta } from '@/lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createLiveHandler(getMeta);
