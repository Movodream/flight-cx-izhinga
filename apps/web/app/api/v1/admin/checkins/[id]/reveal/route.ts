export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import type { CheckinBookingDetailsDto } from '@izhinga/contracts';
import { getCheckinJobForManual, recordAudit, getLegForJob } from '@izhinga/database';
import { openJson } from '@izhinga/security';
import { Types } from 'mongoose';
import { ApiError, idParam, ok, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo, getDataKey } from '@/lib/runtime';

/**
 * Shows the booking details of a check-in that stopped, so a person can check the customer in by
 * hand. Only stopped jobs can be opened. Each view is audited BEFORE anything is returned, and the
 * response is never cached. The details are never logged.
 */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const key = getDataKey();
  if (!key) {
    throw new ApiError(
      503,
      'CHECKIN_NOT_CONFIGURED',
      'Booking details cannot be opened yet.',
      true,
    );
  }
  await ensureMongo();
  const job = await getCheckinJobForManual(id);
  if (!job.sealed) {
    throw new ApiError(
      409,
      'NO_DETAILS',
      'The booking details for this check-in are no longer stored.',
    );
  }
  await recordAudit({
    actorId: new Types.ObjectId(admin.id),
    action: 'checkin.reveal',
    outcome: 'success',
    requestId: ctx.requestId,
    resourceType: 'checkin_job',
    resourceId: id,
  });
  const details = openJson<CheckinBookingDetailsDto>(key, job.sealed);
  const source = await getLegForJob(id);
  return ok(
    ctx,
    {
      pnr: details.pnr,
      contact: details.contact,
      ...(details.altPnr ? { altPnr: details.altPnr } : {}),
      ...(details.phone ? { phone: details.phone } : {}),
      ...(details.email ? { email: details.email } : {}),
      ...(source
        ? {
            trip: {
              tripKind: source.booking.tripKind,
              journeyLeg: source.leg.journeyLeg,
              ...(source.leg.airlineName ? { airlineName: source.leg.airlineName } : {}),
              ...(source.leg.cabinClass ? { cabinClass: source.leg.cabinClass } : {}),
              ...(source.leg.flightStatus ? { flightStatus: source.leg.flightStatus } : {}),
              isLcc: Boolean(source.leg.isLcc),
              adults: source.leg.adults ?? 0,
              children: source.leg.children ?? 0,
              infants: source.leg.infants ?? 0,
              ...(source.booking.consent
                ? { consentAt: source.booking.consent.at.toISOString() }
                : {}),
              timesSent: source.booking.revision,
            },
          }
        : {}),
      ...(details.flights ? { flights: details.flights } : {}),
      ...(details.passengers ? { passengers: details.passengers } : {}),
    },
    200,
    {
      'Cache-Control': 'no-store',
    },
  );
});
