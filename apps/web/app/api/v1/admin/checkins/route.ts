export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  checkinListQuerySchema,
  checkinRequestSchema,
  type CheckinOverviewDto,
  type DeclinedBookingDto,
} from '@izhinga/contracts';
import { createCheckinJob, listCheckinJobs, listDeclinedBookings } from '@izhinga/database';
import { fingerprint, openJson, sealJson } from '@izhinga/security';
import { Types } from 'mongoose';
import { ApiError, ok, readJson, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toCheckinDto } from '@/lib/content-dto';
import { ensureMongo, getDataKey, getStorage } from '@/lib/runtime';

function overview(): CheckinOverviewDto {
  return { storageReady: Boolean(getStorage()), keyReady: Boolean(getDataKey()) };
}

/** The booking legs the customer declined, with the first traveller's name. */
async function declinedRows(q: string | undefined): Promise<DeclinedBookingDto[]> {
  const key = getDataKey();
  const rows: DeclinedBookingDto[] = [];
  for (const b of await listDeclinedBookings(50)) {
    for (const leg of b.legs) {
      let customerName = 'Customer';
      if (key) {
        try {
          const p = openJson<{ passengers?: Array<{ firstName?: string; lastName?: string }> }>(
            key,
            leg.sealed,
          ).passengers?.[0];
          const name = [p?.firstName, p?.lastName].filter(Boolean).join(' ');
          if (name) customerName = name;
        } catch {
          // An unreadable record is still listed, by booking id.
        }
      }
      rows.push({
        bookingId: b.bookingId,
        journeyLeg: leg.journeyLeg,
        customerName,
        airline: leg.airlineCode,
        ...(leg.route ? { route: leg.route } : {}),
        ...(leg.travelDate ? { travelDate: leg.travelDate } : {}),
        receivedAt: b.updatedAt.toISOString(),
      });
    }
  }
  if (!q) return rows;
  const needle = q.toLowerCase();
  return rows.filter(
    (r) =>
      r.bookingId.toLowerCase().includes(needle) || r.customerName.toLowerCase().includes(needle),
  );
}

export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const query = readQuery(ctx.req, checkinListQuerySchema);
  await ensureMongo();
  const onlyDeclined = query.consent === 'declined';
  const page = onlyDeclined ? { items: [], nextCursor: null } : await listCheckinJobs(query);
  // Customers who said no have no job. They are listed on the first page of the full list, and
  // alone under "No consent", so the team can see them and knows not to check them in.
  const declined =
    onlyDeclined || (!query.status && !query.cursor) ? await declinedRows(query.q) : [];
  return ok(ctx, {
    items: page.items.map(toCheckinDto),
    declined,
    nextCursor: page.nextCursor,
    overview: overview(),
  });
});

export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const input = await readJson(ctx.req, checkinRequestSchema);

  const key = getDataKey();
  if (!key) {
    throw new ApiError(
      503,
      'CHECKIN_NOT_CONFIGURED',
      'Check-in is not set up on this server yet.',
      true,
    );
  }

  await ensureMongo();
  const job = await createCheckinJob(
    {
      airline: input.airline,
      fingerprint: fingerprint(key, input.airline, input.pnr),
      sealed: sealJson(key, { pnr: input.pnr, contact: input.contact }),
      bookingHint: `••••${input.pnr.slice(-2)}`,
      customerRef: input.customerRef,
      customerName: input.customerName,
      ...(input.passengerLabel ? { passengerLabel: input.passengerLabel } : {}),
      ...(input.route ? { route: input.route } : {}),
      ...(input.travelDate ? { travelDate: input.travelDate } : {}),
    },
    { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId },
  );
  return ok(ctx, { item: toCheckinDto({ ...job, passes: [] }) }, 201);
});
