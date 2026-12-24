export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getAirport, listLocalGuruPlaces, type PlaceRecord } from '@izhinga/database';
import { z } from 'zod';
import { ApiError, ok, readQuery, route } from '@/lib/api';
import { requireApiClient } from '@/lib/api-client-auth';
import { rateLimit } from '@/lib/rate-limit';
import { placeImageLinks } from '@/lib/place-images';
import { ensureMongo } from '@/lib/runtime';

const querySchema = z.object({
  type: z.enum(['all', 'cafe', 'shop', 'place', 'lounge']).default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

async function toItem(p: PlaceRecord, airport: string) {
  const images = await placeImageLinks(p);
  return {
    id: String(p._id),
    name: p.name,
    city: p.city,
    in_airport: p.airportCode === airport,
    ...(p.zone ? { zone: p.zone } : {}),
    ...(p.locality ? { locality: p.locality } : {}),
    ...(p.address ? { address: p.address } : {}),
    ...(p.category ? { category: p.category } : {}),
    ...(p.signatureItem ? { signature_item: p.signatureItem } : {}),
    ...(p.averageSpendInr ? { average_spend_inr: p.averageSpendInr } : {}),
    ...(p.hoursNote ? { hours_note: p.hoursNote } : {}),
    ...(p.whatToEat ? { what_to_eat: p.whatToEat } : {}),
    ...(p.whatNotToEat ? { what_not_to_eat: p.whatNotToEat } : {}),
    ...(images.length ? { images: images.map((i) => i.url) } : {}),
    ...(p.insight ? { local_guru_insight: p.insight } : {}),
    ...(p.verifiedOn ? { verified_on: p.verifiedOn.toISOString().slice(0, 10) } : {}),
  };
}

/**
 * What the team has checked at and around an airport: cafés, shops, places of interest and lounges, each with the Local Guru insight. Only published entries are returned.
 */
export const GET = route(
  async (ctx) => {
    await requireApiClient(ctx.req);
    await rateLimit(ctx, 'airport-local-guru', 120, 60);
    const iata = (ctx.params.iata ?? '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(iata)) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const q = readQuery(ctx.req, querySchema);
    await ensureMongo();
    const airport = await getAirport(iata);
    if (!airport) throw new ApiError(404, 'NOT_FOUND', 'Airport not found.');
    const city = airport.municipality ?? undefined;
    const wanted = (type: Exclude<typeof q.type, 'all'>) => q.type === 'all' || q.type === type;
    const list = async (type: Exclude<typeof q.type, 'all'>, kind: PlaceRecord['kind']) => {
      if (!wanted(type)) return undefined;
      const rows = await listLocalGuruPlaces(iata, city, [kind], q.limit);
      return Promise.all(rows.map((p) => toItem(p, iata)));
    };
    const [cafes, shops, places, lounges] = await Promise.all([
      list('cafe', 'cafe'),
      list('shop', 'shop'),
      list('place', 'poi'),
      list('lounge', 'lounge'),
    ]);
    return ok(
      ctx,
      {
        airport: { iata, name: airport.name, ...(city ? { city } : {}) },
        ...(cafes ? { cafes } : {}),
        ...(shops ? { shops } : {}),
        ...(places ? { places } : {}),
        ...(lounges ? { lounges } : {}),
      },
      200,
      { 'Cache-Control': 'private, max-age=60' },
    );
  },
  { crossOrigin: true },
);
