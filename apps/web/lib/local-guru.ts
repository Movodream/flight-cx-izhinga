import { getAirportRef, listLocalGuruPlaces, type PlaceRecord } from '@izhinga/database';
import { placeImageLinks } from './place-images';

export type GuruType = 'all' | 'cafe' | 'shop' | 'place' | 'lounge';

async function toItem(p: PlaceRecord, airport: string) {
  const images = await placeImageLinks(p);
  return {
    id: String(p._id),
    name: p.name,
    city: p.city,
    in_airport: p.airportCode === airport && p.inAirport !== false,
    ...(p.zone ? { zone: p.zone } : {}),
    ...(p.locality ? { locality: p.locality } : {}),
    ...(p.address ? { address: p.address } : {}),
    ...(p.latitude !== undefined && p.longitude !== undefined
      ? { latitude: p.latitude, longitude: p.longitude }
      : {}),
    ...(p.category ? { category: p.category } : {}),
    ...(p.signatureItem ? { signature_item: p.signatureItem } : {}),
    ...(p.averageSpendInr ? { average_spend_inr: p.averageSpendInr } : {}),
    ...(p.hoursNote ? { hours_note: p.hoursNote } : {}),
    ...(p.whatToEat ? { what_to_eat: p.whatToEat } : {}),
    ...(p.whatNotToEat ? { what_not_to_eat: p.whatNotToEat } : {}),
    ...(images.length ? { images: images.map((i) => i.url) } : {}),
    ...(p.description ? { description: p.description } : {}),
    ...(p.insight ? { local_guru_insight: p.insight } : {}),
    ...(p.verifiedOn ? { verified_on: p.verifiedOn.toISOString().slice(0, 10) } : {}),
  };
}

/**
 * What the team has checked at and around an airport, grouped by type. Only published entries.
 * Returns null when the airport is not in the geography data.
 */
export async function localGuruFor(iata: string, type: GuruType, limit: number) {
  const airport = await getAirportRef(iata);
  if (!airport) return null;
  const city = airport.municipality ?? undefined;
  const list = async (t: Exclude<GuruType, 'all'>, kind: PlaceRecord['kind']) => {
    if (type !== 'all' && type !== t) return undefined;
    const rows = await listLocalGuruPlaces(iata, city, [kind], limit);
    return Promise.all(rows.map((p) => toItem(p, iata)));
  };
  const [cafes, shops, places, lounges] = await Promise.all([
    list('cafe', 'cafe'),
    list('shop', 'shop'),
    list('place', 'poi'),
    list('lounge', 'lounge'),
  ]);
  return {
    airport: { iata, name: airport.name, ...(city ? { city } : {}) },
    ...(cafes ? { cafes } : {}),
    ...(shops ? { shops } : {}),
    ...(places ? { places } : {}),
    ...(lounges ? { lounges } : {}),
  };
}
