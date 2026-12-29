import { SHOP_CATEGORIES, SHOP_CATEGORY_OTHER } from '@izhinga/contracts';
import { ApiError } from '@/lib/api';
import {
  cuisineMapRef,
  getAirportRef,
  listLocalGuruPlaces,
  type CuisineItem,
  type PlaceRecord,
} from '@izhinga/database';
import { placeImageLinks } from './place-images';

export type GuruType = 'all' | 'cafe' | 'shop' | 'place' | 'lounge';

async function toItem(p: PlaceRecord, airport: string, cuisines: Map<string, CuisineItem>) {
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
    // Cafes only. Added after the existing fields; nothing above changes.
    ...(p.kind === 'cafe' && p.cuisines?.length
      ? {
          cuisines: p.cuisines
            .map((code) => cuisines.get(code))
            .filter((c): c is CuisineItem => Boolean(c))
            .map((c) => ({ id: c.code, name: c.name, group: c.group })),
        }
      : {}),
    ...(p.kind === 'shop' && p.shopCategories?.length
      ? {
          shop_categories: p.shopCategories
            .map((code) => SHOP_CATEGORIES.find((c) => c.code === code))
            .filter((c): c is (typeof SHOP_CATEGORIES)[number] => Boolean(c))
            .map((c) => ({ id: c.code, name: c.name, products_covered: c.products })),
        }
      : {}),
    ...(p.kind === 'shop' && p.shopCategoryOther && p.shopCategories?.includes(SHOP_CATEGORY_OTHER)
      ? { other_category: p.shopCategoryOther }
      : {}),
    ...((p.kind === 'cafe' || p.kind === 'shop') && p.rating !== undefined && p.rating !== null
      ? { rating: p.rating }
      : {}),
  };
}

/** Turns "SHOP004, footwear" into codes. Anything that is not on the list is refused. */
function resolveShopCategoryFilter(raw: string): string[] {
  const wanted = [
    ...new Set(
      raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  if (wanted.length > 10) throw new ApiError(400, 'INVALID_QUERY', 'Use up to 10 categories.');
  const codes: string[] = [];
  const unknown: string[] = [];
  for (const w of wanted) {
    const hit = SHOP_CATEGORIES.find(
      (c) => c.code === w.toUpperCase() || c.name.toLowerCase() === w.toLowerCase(),
    );
    if (hit) codes.push(hit.code);
    else unknown.push(w);
  }
  if (unknown.length > 0) {
    throw new ApiError(
      422,
      'UNKNOWN_SHOP_CATEGORY',
      `Not a known shop category: ${unknown.slice(0, 3).join(', ')}.`,
    );
  }
  return codes;
}

/** Turns "CUI004, north indian" into codes. Anything that is not on the list is refused. */
async function resolveCuisineFilter(raw: string): Promise<string[]> {
  const wanted = [
    ...new Set(
      raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  if (wanted.length === 0) return [];
  if (wanted.length > 12) throw new ApiError(400, 'INVALID_QUERY', 'Use up to 12 cuisines.');
  const all = await cuisineMapRef();
  const byName = new Map([...all.values()].map((c) => [c.name.toLowerCase(), c.code]));
  const codes: string[] = [];
  const unknown: string[] = [];
  for (const w of wanted) {
    const code = all.has(w.toUpperCase()) ? w.toUpperCase() : byName.get(w.toLowerCase());
    if (code) codes.push(code);
    else unknown.push(w);
  }
  if (unknown.length > 0) {
    throw new ApiError(
      422,
      'UNKNOWN_CUISINE',
      `Not a known cuisine: ${unknown.slice(0, 3).join(', ')}.`,
    );
  }
  return codes;
}

/**
 * What the team has checked at and around an airport, grouped by type. Only published entries.
 * Returns null when the airport is not in the geography data.
 */
export async function localGuruFor(
  iata: string,
  type: GuruType,
  limit: number,
  /** Comma-separated cuisine ids (CUI004) or names (Punjabi). Narrows the cafes only. */
  cuisine?: string,
  /** Comma-separated shop category ids (SHOP004) or names (Footwear). Narrows the shops only. */
  shopCategory?: string,
) {
  const airport = await getAirportRef(iata);
  if (!airport) return null;
  const city = airport.municipality ?? undefined;
  const cuisineCodes = cuisine ? await resolveCuisineFilter(cuisine) : undefined;
  const shopCategoryCodes = shopCategory ? resolveShopCategoryFilter(shopCategory) : undefined;
  const list = async (t: Exclude<GuruType, 'all'>, kind: PlaceRecord['kind']) => {
    if (type !== 'all' && type !== t) return undefined;
    const rows = await listLocalGuruPlaces(
      iata,
      city,
      [kind],
      limit,
      kind === 'cafe' ? cuisineCodes : undefined,
      kind === 'shop' ? shopCategoryCodes : undefined,
    );
    // One lookup for the whole list, and only for cafes that carry cuisines.
    const codes = [...new Set(rows.flatMap((p) => (kind === 'cafe' ? (p.cuisines ?? []) : [])))];
    const cuisines = codes.length > 0 ? await cuisineMapRef(codes) : new Map<string, CuisineItem>();
    return Promise.all(rows.map((p) => toItem(p, iata, cuisines)));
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
