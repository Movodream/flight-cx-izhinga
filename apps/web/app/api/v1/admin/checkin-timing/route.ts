export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { COUNTRY_TIME_ZONE, zoneOffsetMinutes, type TimingFlightDto } from '@izhinga/contracts';
import { airportCountries, listLegsOnDate, listTimingRules } from '@izhinga/database';
import { z } from 'zod';
import { ok, readQuery, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';
import { effectiveTiming } from '@/lib/timing-rules';

const MAX_FLIGHTS = 300;

const querySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-25.'),
  /** Also list customers who did not agree to web check-in. */
  declined: z.enum(['1']).optional(),
});

/** The flights leaving on one date, each with what the page needs to work out its window. */
export const GET = route(async (ctx) => {
  await requireAdmin(ctx.req);
  const { date, declined } = readQuery(ctx.req, querySchema);
  await ensureMongo();
  const legs = await listLegsOnDate(date, {
    includeDeclined: declined === '1',
    limit: MAX_FLIGHTS + 1,
  });
  const truncated = legs.length > MAX_FLIGHTS;
  const page = truncated ? legs.slice(0, MAX_FLIGHTS) : legs;
  // One query for every departure airport on the page.
  const [countries, saved] = await Promise.all([
    airportCountries(page.map((l) => l.first.from)),
    listTimingRules(),
  ]);
  const savedByCode = new Map(saved.map((r) => [r.code, r]));
  const now = Date.now();
  const items: TimingFlightDto[] = page.map((l) => {
    const zone = COUNTRY_TIME_ZONE[countries.get(l.first.from.toUpperCase()) ?? ''];
    const timing = effectiveTiming(l.airlineCode, savedByCode);
    return {
      ...(timing ? { timing } : {}),
      bookingId: l.bookingId,
      journeyLeg: l.journeyLeg,
      airline: l.airlineCode,
      ...(l.airlineName ? { airlineName: l.airlineName } : {}),
      ...(l.first.flightNumber ? { flightNumber: l.first.flightNumber } : {}),
      route: l.route,
      from: l.first.from,
      to: l.first.to,
      ...(l.first.fromTerminal ? { fromTerminal: l.first.fromTerminal } : {}),
      departs: l.first.departs,
      international: l.tripKind === 'international',
      airportOffsetMinutes: zone ? zoneOffsetMinutes(zone, now) : null,
      consent: l.consent,
      ...(l.job
        ? {
            job: {
              id: String(l.job._id),
              status: l.job.status,
              customerName: l.job.customerName,
              ...(l.job.passengerLabel ? { passengerLabel: l.job.passengerLabel } : {}),
              bookingHint: l.job.bookingHint,
            },
          }
        : {}),
    };
  });
  return ok(ctx, { date, now: new Date(now).toISOString(), truncated, items });
});
