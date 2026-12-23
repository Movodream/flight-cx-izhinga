export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { checkinUpdateSchema } from '@izhinga/contracts';
import {
  deleteCheckinJob,
  getCheckinJobForManual,
  getLegForJob,
  updateCheckinJob,
  type CheckinJobChanges,
} from '@izhinga/database';
import { openJson, sealJson } from '@izhinga/security';
import { Types } from 'mongoose';
import { ApiError, idParam, noContent, ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { toCheckinDto } from '@/lib/content-dto';
import { ensureMongo, getDataKey } from '@/lib/runtime';

/** Drops empty values, so a blank field is not stored. */
function compact<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
}

/** Edit a check-in that is still waiting. Everything the team sees can be changed here. */
export const PATCH = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  const input = await readJson(ctx.req, checkinUpdateSchema);
  await ensureMongo();

  const changes: CheckinJobChanges = { set: {}, unset: [], fields: [] };
  const note = (f: string) => changes.fields.push(f);
  if (input.airline) {
    changes.set.airline = input.airline;
    note('airline');
  }
  if (input.customerName) {
    changes.set.customerName = input.customerName;
    note('customerName');
  }
  for (const f of ['passengerLabel', 'route', 'travelDate'] as const) {
    const v = input[f];
    if (v === undefined) continue;
    if (v === '') changes.unset.push(f);
    else changes.set[f] = v;
    note(f);
  }
  const detailKeys = [
    'pnr',
    'contact',
    'altPnr',
    'phone',
    'email',
    'passengers',
    'flights',
  ] as const;
  const legKeys = [
    'cabinClass',
    'airlineName',
    'flightStatus',
    'adults',
    'children',
    'infants',
  ] as const;
  const touchesDetails = detailKeys.some((k) => input[k] !== undefined);
  const touchesLeg = legKeys.some((k) => input[k] !== undefined);

  if (touchesDetails || touchesLeg) {
    const source = await getLegForJob(id);
    const legSet: Record<string, unknown> = {};
    const legUnset: string[] = [];

    if (touchesDetails) {
      const key = getDataKey();
      if (!key) {
        throw new ApiError(
          503,
          'CHECKIN_NOT_CONFIGURED',
          'Check-in is not set up on this server yet.',
          true,
        );
      }
      const job = await getCheckinJobForManual(id);
      if (!job.sealed)
        throw new ApiError(409, 'INVALID_STATE', 'This check-in has no stored booking.');
      const next = { ...openJson<Record<string, unknown>>(key, job.sealed) };

      if (input.pnr) {
        next.pnr = input.pnr;
        changes.set.bookingHint = `••••${input.pnr.slice(-2)}`;
        note('pnr');
      }
      if (input.contact) {
        next.contact = input.contact;
        note('contact');
      }
      for (const k of ['altPnr', 'phone', 'email'] as const) {
        const v = input[k];
        if (v === undefined) continue;
        if (v === '') delete next[k];
        else next[k] = v;
        note(k);
      }
      if (input.passengers) {
        next.passengers = input.passengers.map((p) => compact(p));
        note('passengers');
      }
      if (input.flights) {
        const flights = input.flights.map((p) => compact(p));
        next.flights = flights;
        legSet.segments = flights;
        note('flights');
        // The route and date follow the flights, so the list and the booking never disagree.
        const first = input.flights[0]!;
        const last = input.flights[input.flights.length - 1]!;
        changes.set.route = `${first.from}-${last.to}`;
        const day = /^\d{4}-\d{2}-\d{2}/.exec(first.departs)?.[0];
        if (day) changes.set.travelDate = day;
        else changes.unset.push('travelDate');
        legSet.route = changes.set.route;
        if (day) legSet.travelDate = day;
        else legUnset.push('travelDate');
        changes.set.airline = first.airline;
        legSet.airlineCode = first.airline;
      }
      const sealed = sealJson(key, next);
      changes.set.sealed = sealed;
      legSet.sealed = sealed;

      // What is still missing for the check-in, so the team is told the truth.
      const people = (next.passengers as Array<Record<string, unknown>> | undefined) ?? [];
      const needs: string[] = [];
      if (!next.pnr) needs.push('pnr');
      if (people.length === 0) needs.push('passengers');
      if (source?.booking.tripKind === 'international' && people.some((p) => !p.passportNumber)) {
        needs.push('passport');
      }
      if (!next.contact) needs.push('contact');
      legSet.needs = needs;
    }

    for (const k of legKeys) {
      const v = input[k];
      if (v === undefined) continue;
      if (v === '') legUnset.push(k);
      else legSet[k] = v;
      note(k);
    }
    // A route or date typed by hand (a check-in with no stored flights) follows into the booking.
    if (input.route !== undefined && legSet.route === undefined) {
      if (input.route) legSet.route = input.route;
    }
    if (input.travelDate !== undefined && legSet.travelDate === undefined) {
      if (input.travelDate) legSet.travelDate = input.travelDate;
      else legUnset.push('travelDate');
    }
    if (input.airline && legSet.airlineCode === undefined) legSet.airlineCode = input.airline;
    if (source) changes.leg = { set: legSet, unset: legUnset };
  }
  if (changes.fields.length === 0) {
    throw new ApiError(400, 'INVALID_REQUEST', 'Change at least one field.');
  }
  const job = await updateCheckinJob(id, changes, {
    actorId: new Types.ObjectId(admin.id),
    requestId: ctx.requestId,
  });
  return ok(ctx, { item: toCheckinDto({ ...job, passes: [] }) });
});

/** Delete a check-in record. Its boarding passes must be deleted first. */
export const DELETE = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const id = idParam(ctx);
  await ensureMongo();
  await deleteCheckinJob(id, { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId });
  return noContent(ctx);
});
