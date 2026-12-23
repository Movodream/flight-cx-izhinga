export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { boardingPassListQuerySchema, type BoardingPassRecordDto } from '@izhinga/contracts';
import { listBoardingPasses } from '@izhinga/database';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { getEnv, ensureMongo } from '@/lib/runtime';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every stored boarding pass, newest first. The files themselves are never in this response. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const query = readQuery(ctx.req, boardingPassListQuerySchema);
  await ensureMongo();
  const retention = getEnv().CHECKIN_PASS_RETENTION_DAYS * DAY_MS;
  const page = await listBoardingPasses(query);
  const items: BoardingPassRecordDto[] = page.items.map((p) => ({
    id: String(p._id),
    airline: p.airline as BoardingPassRecordDto['airline'],
    customerRef: p.customerRef,
    customerName: p.customerName,
    passengerLabel: p.passengerLabel,
    route: p.job?.route,
    travelDate: p.job?.travelDate,
    bookingHint: p.job?.bookingHint,
    manual: p.source === 'manual' ? true : undefined,
    fileName: p.fileName,
    sizeBytes: p.sizeBytes,
    checkedInAt: (p.job?.finishedAt ?? p.createdAt).toISOString(),
    expiresAt: new Date(p.createdAt.getTime() + retention).toISOString(),
  }));
  return ok(ctx, { items, nextCursor: page.nextCursor });
});
