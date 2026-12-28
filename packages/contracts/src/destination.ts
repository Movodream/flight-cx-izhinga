import { z } from 'zod';

/**
 * Popular destinations: the sights, stations and landmarks a traveller wants to be near. Hotel
 * suggestions (FLT-05) are made around them. The team keeps the list, city by city.
 */
export const DESTINATION_CATEGORIES = [
  'heritage',
  'religious',
  'fort_palace',
  'museum',
  'culture',
  'garden_park',
  'lake',
  'beach',
  'viewpoint',
  'transport',
  'other',
] as const;
export type DestinationCategory = (typeof DESTINATION_CATEGORIES)[number];

const upper = (v: string) => v.toUpperCase();
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(max).optional(),
  );
const airportCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'Use 3-letter airport codes, such as DEL')
  .transform(upper);

/** The number the hotel search uses for a city. Blank means "not set". */
const hotelCityCode = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z
    .string()
    .trim()
    .regex(/^\d{1,12}$/, 'The hotel city code is a number, such as 128734')
    .optional(),
);

export const destinationInputSchema = z.object({
  country: z
    .string({ error: 'Enter the 2-letter country code, such as IN' })
    .trim()
    .regex(/^[A-Za-z]{2}$/, 'Use the 2-letter country code, such as IN')
    .transform(upper),
  city: z.string({ error: 'Enter the city' }).trim().min(1, 'Enter the city').max(80),
  name: z.string({ error: 'Enter the name' }).trim().min(1, 'Enter the name').max(120),
  category: z.enum(DESTINATION_CATEGORIES, { error: 'Choose a category' }),
  latitude: z
    .number({ error: 'Enter the latitude' })
    .min(-90, 'Latitude is between -90 and 90')
    .max(90, 'Latitude is between -90 and 90'),
  longitude: z
    .number({ error: 'Enter the longitude' })
    .min(-180, 'Longitude is between -180 and 180')
    .max(180, 'Longitude is between -180 and 180'),
  /** Position in the city's list, 1 first. Left out: it goes to the end. */
  order: z.number().int().min(1).max(999).optional(),
  note: optionalText(400),
  /** False when the position or the name still needs a check by the team. */
  verified: z.boolean().default(true),
  /** Airports whose passengers this city's hotels are suggested to. */
  airportCodes: z
    .array(airportCode)
    .max(6, 'At most 6 airports')
    .default([])
    .transform((codes) => [...new Set(codes)]),
  /** Only used by imports. On the page it is a city setting, shared by all the city's rows. */
  hotelCityCode,
});
export type DestinationInput = z.infer<typeof destinationInputSchema>;

export const destinationUpdateSchema = destinationInputSchema.extend({
  expectedVersion: z.number().int().min(0),
});

export const destinationListQuerySchema = z.object({
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/)
    .transform(upper)
    .optional(),
  /** The exact city name, as the filter list gives it. */
  city: z.string().trim().min(1).max(80).optional(),
  category: z.enum(DESTINATION_CATEGORIES).optional(),
  verified: z.enum(['yes', 'no']).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/** Sets the airports and the hotel city code for every destination of one city at once. */
export const cityAirportsSchema = z.object({
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/)
    .transform(upper),
  city: z.string().trim().min(1).max(80),
  airportCodes: z
    .array(airportCode)
    .max(6, 'At most 6 airports')
    .transform((codes) => [...new Set(codes)]),
  /** A number sets it, null clears it, and leaving it out keeps what is there. */
  hotelCityCode: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z
      .union([
        z
          .string()
          .trim()
          .regex(/^\d{1,12}$/, 'The hotel city code is a number, such as 128734'),
        z.null(),
      ])
      .optional(),
  ),
});

/** A file of destinations. Each row is checked on its own, so one bad row does not stop the rest. */
/** The dashboard's hotel check: the same search the app's hotel call makes, for one city. */
export const hotelCheckSchema = z
  .object({
    country: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
      .transform(upper),
    city: z.string().trim().min(1).max(80),
    /** One destination to rank around. Left out, every destination of the city is used. */
    destinationId: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-15'),
    nights: z.number().int().min(1).max(14),
    adults: z.number().int().min(1).max(8),
    children: z.number().int().min(0).max(6).default(0),
    /** Babies under 2. The search prices them as age 1. */
    infants: z.number().int().min(0).max(3).default(0),
    /** One age (2 to 17) per child. Left out, every child is priced as age 8, as the app's call does. */
    childAges: z.array(z.number().int().min(2).max(17)).max(6).optional(),
  })
  .refine((v) => v.childAges === undefined || v.childAges.length === v.children, {
    message: 'Give one age for each child',
    path: ['childAges'],
  });
export type HotelCheckInput = z.infer<typeof hotelCheckSchema>;

export interface HotelCheckHotel {
  hotel_code: string;
  name: string;
  star_rating: number | null;
  user_rating: number | null;
  total_reviews: number;
  latitude: number;
  longitude: number;
  address: string;
  price: { currency: string; total_fare: number; per_night: number; meal?: string };
  near: Array<{ destination: string; km: number }>;
  nearest_km: number;
  /** 0 to 100. The list is ordered by this, highest first. */
  score: number;
  score_parts: Record<
    'nearest' | 'coverage' | 'quality' | 'stars' | 'guests' | 'facilities' | 'pick',
    number
  >;
}

/** A hotel as listed under one destination: the distance is to that destination. */
export type HotelCheckCorridorHotel = Omit<HotelCheckHotel, 'nearest_km'> & { distance_km: number };

export interface HotelCheckCorridor {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  hotel_count: number;
  hotels: HotelCheckCorridorHotel[];
}

export interface HotelCheckResult {
  city: string;
  hotelCityCode: string;
  around: Array<{ name: string; latitude: number; longitude: number }>;
  stay: {
    check_in: string;
    check_out: string;
    nights: number;
    adults: number;
    children: number;
    infants: number;
    child_ages: number[];
    rooms: number;
  };
  hotel_count: number;
  /** Best overall, around every destination asked for. */
  hotels: HotelCheckHotel[];
  /** The same search grouped by destination, as the app receives it. */
  corridors: HotelCheckCorridor[];
  /** How long the live search took, in milliseconds. */
  took_ms: number;
  fetched_at: string;
}

export const MAX_IMPORT_ROWS = 500;
export const destinationImportSchema = z.object({
  destinations: z.array(z.unknown()).min(1, 'The file has no destinations').max(MAX_IMPORT_ROWS),
});

export interface DestinationDto {
  id: string;
  country: string;
  city: string;
  name: string;
  category: DestinationCategory;
  latitude: number;
  longitude: number;
  order: number;
  note?: string;
  verified: boolean;
  airportCodes: string[];
  hotelCityCode?: string;
  version: number;
  updatedAt: string;
}

export interface DestinationCityOption {
  city: string;
  country: string;
  count: number;
  airportCodes: string[];
  /** The hotel search's number for this city, once the team has entered it. */
  hotelCityCode?: string;
}

export interface DestinationImportResult {
  inserted: number;
  /** Already in the list (same country, city and name), so left as they are. */
  skipped: number;
  invalid: Array<{ row: number; name?: string; reason: string }>;
}
