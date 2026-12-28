/**
 * One live hotel search. Nothing is cached or stored: prices and availability change, so every call
 * asks the service again. No time limit is set here (decided); a slow search takes as long as it takes.
 */
export interface SearchRoom {
  adults: number;
  children: number;
  childrenAges: number[];
}

export interface SearchRequest {
  cityCode: string;
  /** YYYY-MM-DD */
  checkIn: string;
  checkOut: string;
  rooms: SearchRoom[];
}

export interface RawRoom {
  name?: string;
  totalFare?: number;
  mealType?: string;
  cancelPolicies?: Array<{ FromDate?: string; CancellationCharge?: number }>;
}

export interface RawHotel {
  hotelCode?: string;
  hotelName?: string;
  starRating?: string;
  userRating?: number | string | null;
  totalReviews?: number | null;
  latitude?: string | number;
  longitude?: string | number;
  address?: string;
  images?: string[];
  facilities?: string[];
  checkinTime?: string;
  checkoutTime?: string;
  currency?: string;
  rooms?: RawRoom[];
  filterMeta?: {
    starNumeric?: number;
    amenitiesNormalized?: Record<string, boolean>;
  } | null;
  /** The service's own quality score for the hotel. Only the standard (not the personal) score is used. */
  scoring?: { md_score?: number | null } | null;
  ai_recommended?: boolean;
}

export type HotelSearchErrorCode =
  /** The service refused our sign-in. */
  | 'AUTH'
  /** The service cannot be reached or answered with an error. */
  | 'UNAVAILABLE'
  /** The reply was not in the shape we expect. */
  | 'BAD_RESPONSE';

export class HotelSearchError extends Error {
  constructor(public readonly code: HotelSearchErrorCode) {
    super(code);
    this.name = 'HotelSearchError';
  }
}

type SearchBody = {
  data?: { all_hotels?: unknown; message?: unknown } | null;
  message?: unknown;
} | null;

/** The hotels for the city and stay, or an empty list when the service has none for it. */
export async function searchHotels(
  searchUrl: string,
  accessToken: string,
  req: SearchRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<RawHotel[]> {
  let res: Response;
  try {
    res = await fetchImpl(searchUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        CheckIn: req.checkIn,
        CheckOut: req.checkOut,
        CityCode: req.cityCode,
        Filters: { NoOfRooms: 0 },
        GuestNationality: 'IN',
        IsDetailedResponse: true,
        latitude: 0,
        longitude: 0,
        PaxRooms: req.rooms.map((r) => ({
          Adults: r.adults,
          Children: r.children,
          ChildrenAges: r.childrenAges,
        })),
        ResponseTime: 23,
      }),
    });
  } catch {
    throw new HotelSearchError('UNAVAILABLE');
  }
  let body: SearchBody;
  try {
    body = (await res.json()) as SearchBody;
  } catch {
    throw new HotelSearchError('BAD_RESPONSE');
  }
  if (res.status === 200 && Array.isArray(body?.data?.all_hotels)) {
    return body.data.all_hotels as RawHotel[];
  }
  const message = String(body?.message ?? '');
  const inner = String(body?.data?.message ?? '');
  if (res.status === 401 || /401/.test(inner)) throw new HotelSearchError('AUTH');
  if (res.status === 400 && /no hotels found/i.test(message)) return [];
  if (res.status === 200) throw new HotelSearchError('BAD_RESPONSE');
  throw new HotelSearchError('UNAVAILABLE');
}
