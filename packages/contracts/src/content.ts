import { z } from 'zod';

export const PLACE_KINDS = ['hotel', 'cafe', 'shop', 'poi', 'lounge'] as const;
/** What the team adds on the Places screen. Hotels are no longer added by hand. */
export const LOCAL_GURU_KINDS = ['cafe', 'shop', 'poi', 'lounge'] as const;
/**
 * What the server accepts per photo. Hosting platforms refuse request bodies of about 4.5 MB, so the
 * admin screen shrinks bigger photos before sending; staff can pick a file of any size.
 */
export const PLACE_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const PLACE_IMAGE_MAX_COUNT = 5;
export const PLACE_STATUSES = ['draft', 'published', 'archived'] as const;
export const PRICE_TIERS = ['budget', 'balanced', 'premium'] as const;
export const PACKING_PROFILES = ['shared', 'adult', 'child', 'senior', 'international'] as const;
export const PACKING_ROUTES = ['any', 'domestic', 'international'] as const;

export type PlaceKind = (typeof PLACE_KINDS)[number];
export type PlaceStatus = (typeof PLACE_STATUSES)[number];
export type PriceTier = (typeof PRICE_TIERS)[number];
export type PackingProfile = (typeof PACKING_PROFILES)[number];
export type PackingRoute = (typeof PACKING_ROUTES)[number];

/** Empty strings from forms become "not provided". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();

const optionalIata = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => v || undefined)
  .pipe(
    z
      .string()
      .regex(/^[A-Z]{3}$/, 'Use the 3-letter airport code, for example DEL')
      .optional(),
  )
  .optional();

const optionalCountry = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => v || undefined)
  .pipe(
    z
      .string()
      .regex(/^[A-Z]{2}$/, 'Choose the country from the list')
      .optional(),
  )
  .optional();

export const placeInputSchema = z
  .object({
    kind: z.enum(PLACE_KINDS),
    name: z.string().trim().min(1, 'Enter a name').max(120),
    country: optionalCountry,
    city: z.string().trim().min(1, 'Enter a city').max(80),
    locality: optionalText(80),
    address: optionalText(200),
    airportCode: optionalIata,
    /** Inside the airport (default) or in the city near it. */
    inAirport: z.boolean().optional(),
    /** Optional position, for example copied from a map. Both or neither. */
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    /** Terminal, floor or zone for airport outlets. */
    zone: optionalText(80),
    priceTier: z.enum(PRICE_TIERS).optional(),
    /** Cuisine for cafés, category for places of interest. */
    category: optionalText(80),
    /** Cafes only: codes from the cuisine list. */
    cuisines: z
      .array(
        z
          .string()
          .trim()
          .regex(/^CU[IX]\d{3,}$/, 'Choose cuisines from the list'),
      )
      .max(12, 'Choose up to 12 cuisines')
      .optional(),
    /** Shops only: codes from the shop category list. */
    shopCategories: z
      .array(
        z
          .string()
          .trim()
          .regex(/^SHOP\d{3}$/, 'Choose categories from the list'),
      )
      .max(10, 'Choose up to 10 categories')
      .optional(),
    /** Shops only: what the shop sells, in the team's words, when "Others" is chosen. */
    shopCategoryOther: optionalText(80),
    /** Cafes and shops: the team's rating from 0.0 to 10.0, one decimal. */
    rating: z
      .number()
      .min(0, 'Rating is from 0.0 to 10.0')
      .max(10, 'Rating is from 0.0 to 10.0')
      .refine((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9, 'Use one decimal, like 8.5')
      .optional(),
    averageSpendInr: z.number().int().min(0).max(100000).optional(),
    signatureItem: optionalText(120),
    hoursNote: optionalText(120),
    description: optionalText(1000),
    insight: optionalText(1500),
    whatToEat: optionalText(1500),
    whatNotToEat: optionalText(1500),
    verifiedOn: z.iso.date().optional(),
    status: z.enum(PLACE_STATUSES).default('draft'),
  })
  .refine((v) => v.kind === 'hotel' || v.priceTier === undefined, {
    path: ['priceTier'],
    message: 'Price tier applies to hotels only',
  })
  .refine((v) => v.kind === 'shop' || (v.shopCategories === undefined && !v.shopCategoryOther), {
    path: ['shopCategories'],
    message: 'Shop categories apply to shops only',
  })
  .refine((v) => new Set(v.shopCategories ?? []).size === (v.shopCategories ?? []).length, {
    path: ['shopCategories'],
    message: 'A category is listed twice',
  })
  .refine((v) => (v.shopCategories ?? []).every((c) => SHOP_CATEGORIES.some((x) => x.code === c)), {
    path: ['shopCategories'],
    message: 'Choose categories from the list',
  })
  .refine(
    (v) => !(v.shopCategories ?? []).includes(SHOP_CATEGORY_OTHER) || Boolean(v.shopCategoryOther),
    { path: ['shopCategoryOther'], message: 'Type the category, since you chose Others' },
  )
  .refine((v) => !v.shopCategoryOther || (v.shopCategories ?? []).includes(SHOP_CATEGORY_OTHER), {
    path: ['shopCategoryOther'],
    message: 'Choose Others to type your own category',
  })
  .refine((v) => v.kind === 'cafe' || v.cuisines === undefined, {
    path: ['cuisines'],
    message: 'Cuisines apply to cafes only',
  })
  .refine((v) => v.kind === 'cafe' || v.kind === 'shop' || v.rating === undefined, {
    path: ['rating'],
    message: 'Rating applies to cafes and shops only',
  })
  .refine((v) => new Set(v.cuisines ?? []).size === (v.cuisines ?? []).length, {
    path: ['cuisines'],
    message: 'A cuisine is listed twice',
  })
  .refine((v) => (v.latitude === undefined) === (v.longitude === undefined), {
    path: ['latitude'],
    message: 'Enter both latitude and longitude, or leave both empty',
  })
  .refine((v) => v.kind === 'hotel' || Boolean(v.airportCode), {
    path: ['airportCode'],
    message: 'Choose the airport this place belongs to',
  });

export const placeUpdateSchema = placeInputSchema.safeExtend({
  expectedVersion: z.number().int().nonnegative(),
});

export const packingItemInputSchema = z.object({
  label: z.string().trim().min(1, 'Enter an item').max(120),
  profile: z.enum(PACKING_PROFILES),
  route: z.enum(PACKING_ROUTES).default('any'),
  note: optionalText(200),
  active: z.boolean().default(true),
});

export const packingItemUpdateSchema = packingItemInputSchema.safeExtend({
  expectedVersion: z.number().int().nonnegative(),
});

const objectId = z.string().regex(/^[a-f0-9]{24}$/);

export const placeListQuerySchema = z.object({
  kind: z.enum(PLACE_KINDS).optional(),
  status: z.enum(PLACE_STATUSES).optional(),
  airportCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/)
    .transform((v) => v.toUpperCase())
    .optional(),
  city: z.string().trim().min(1).max(80).optional(),
  /** yes: has a verified date. no: not verified yet. */
  verified: z.enum(['yes', 'no']).optional(),
  photos: z.enum(['with', 'without']).optional(),
  q: z.string().trim().max(80).optional(),
  /** 1-based page number. Capped so a request cannot ask the database to skip without end. */
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const packingListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(200),
  cursor: objectId.optional(),
});

export const auditListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: objectId.optional(),
});

export interface PlaceImageDto {
  id: string;
  /** Short-lived link: it stops working after about an hour, so it is never stored. */
  url: string;
}

export interface PlaceDto {
  id: string;
  kind: PlaceKind;
  name: string;
  country?: string;
  city: string;
  locality?: string;
  address?: string;
  airportCode?: string;
  inAirport?: boolean;
  latitude?: number;
  longitude?: number;
  zone?: string;
  priceTier?: PriceTier;
  category?: string;
  cuisines?: string[];
  rating?: number;
  shopCategories?: string[];
  shopCategoryOther?: string;
  averageSpendInr?: number;
  signatureItem?: string;
  hoursNote?: string;
  description?: string;
  insight?: string;
  whatToEat?: string;
  whatNotToEat?: string;
  images?: PlaceImageDto[];
  verifiedOn?: string;
  status: PlaceStatus;
  version: number;
}

export interface PackingItemDto {
  id: string;
  label: string;
  profile: PackingProfile;
  route: PackingRoute;
  note?: string;
  active: boolean;
  version: number;
}

export interface AuditEntryDto {
  id: string;
  at: string;
  action: string;
  outcome: 'success' | 'failure';
  /** The admin's email, or the name of the app's API key. Null when it cannot be told. */
  actor: string | null;
  /** Whether a team member (admin) or the app (an API key) did it. */
  actorKind: 'admin' | 'app' | 'unknown';
  /** What the action was done to. For a place, its name is included. */
  target?: { type: string; id: string; name?: string };
  /** Short, non-sensitive facts stored with the entry, for example the old and new answer. */
  detail?: Record<string, string | number | boolean>;
  requestId: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** One page of a list, with the total so the screen can show page numbers. */
export interface PagedResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface OverviewDto {
  places: Record<PlaceKind, Record<PlaceStatus, number>>;
  packing: { active: number; archived: number };
  recent: AuditEntryDto[];
  services: {
    database: 'connected';
    redis: 'configured' | 'not_configured';
    storage: 'configured' | 'not_configured';
  };
}

// ---------- cuisines (the list a cafe is linked to) ----------

export const CUISINE_GROUPS = ['Indian', 'International', 'Other'] as const;

export const cuisineInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Enter the cuisine name')
    .max(60)
    .regex(/^[\p{L}\p{N}][\p{L}\p{N} &'./-]*$/u, 'Use letters, numbers and spaces'),
  group: z.enum(CUISINE_GROUPS).default('Other'),
});

export interface CuisineDto {
  code: string;
  name: string;
  group: (typeof CUISINE_GROUPS)[number];
  /** True for a cuisine the team added; false for one from the master sheet. */
  custom: boolean;
}

// ---------- shop categories (the list a shop is linked to) ----------

/** Code of the "Others" entry: choosing it asks for the category in the team's own words. */
export const SHOP_CATEGORY_OTHER = 'SHOP038';

/** The airport shop category master (source: the iZhinga Airport Shop Category Master sheet). */
export const SHOP_CATEGORIES: ReadonlyArray<{ code: string; name: string; products: string }> = [
  { code: 'SHOP001', name: 'Clothing & Apparel', products: 'Branded and casual wear' },
  { code: 'SHOP002', name: 'Ethnic & Traditional Wear', products: 'Kurtas, sarees, Punjabi suits' },
  { code: 'SHOP003', name: 'Fashion Accessories', products: 'Belts, wallets, scarves, socks' },
  { code: 'SHOP004', name: 'Footwear', products: 'Shoes, sandals, slippers' },
  { code: 'SHOP005', name: 'Jewellery', products: 'Gold, silver, fashion jewellery' },
  { code: 'SHOP006', name: 'Watches', products: 'Wristwatches, luxury watches' },
  { code: 'SHOP007', name: 'Eyewear', products: 'Sunglasses, spectacles' },
  {
    code: 'SHOP008',
    name: 'Handbags & Leather Goods',
    products: 'Purses, handbags, leather accessories',
  },
  { code: 'SHOP009', name: 'Luggage & Travel Bags', products: 'Suitcases, backpacks' },
  { code: 'SHOP010', name: 'Travel Essentials', products: 'Neck pillows, luggage locks, adapters' },
  { code: 'SHOP011', name: 'Electronics & Gadgets', products: 'Headphones, electronic devices' },
  { code: 'SHOP012', name: 'Mobile Accessories', products: 'Chargers, cables, power banks' },
  { code: 'SHOP013', name: 'Books & Magazines', products: 'Books, newspapers, magazines' },
  { code: 'SHOP014', name: 'Stationery', products: 'Pens, notebooks, stationery sets' },
  { code: 'SHOP015', name: 'Toys & Games', products: "Children's toys, puzzles" },
  { code: 'SHOP016', name: 'Gifts & Souvenirs', products: 'Magnets, keychains, memorabilia' },
  { code: 'SHOP017', name: 'Handicrafts', products: 'Regional crafts, handmade products' },
  {
    code: 'SHOP018',
    name: 'Handloom & Textiles',
    products: 'Shawls, phulkari, silk, regional fabrics',
  },
  {
    code: 'SHOP019',
    name: 'Art & Home Décor',
    products: 'Decorative products, paintings, sculptures',
  },
  {
    code: 'SHOP020',
    name: 'Religious & Spiritual Products',
    products: 'Idols, prayer accessories',
  },
  { code: 'SHOP021', name: 'Perfumes & Fragrances', products: 'Perfumes, colognes' },
  { code: 'SHOP022', name: 'Beauty & Cosmetics', products: 'Makeup, skincare products' },
  { code: 'SHOP023', name: 'Personal Care & Grooming', products: 'Toiletries, grooming products' },
  {
    code: 'SHOP024',
    name: 'Ayurveda & Herbal Products',
    products: 'Herbal personal care products',
  },
  { code: 'SHOP025', name: 'Pharmacy & Healthcare', products: 'Medicines, first-aid products' },
  { code: 'SHOP026', name: 'Chocolates & Confectionery', products: 'Chocolates, candies' },
  { code: 'SHOP027', name: 'Indian Sweets & Namkeen', products: 'Mithai, regional savoury snacks' },
  {
    code: 'SHOP028',
    name: 'Packaged Food & Snacks',
    products: 'Biscuits, chips, ready-to-eat products',
  },
  { code: 'SHOP029', name: 'Dry Fruits & Nuts', products: 'Dry fruit packs, nuts' },
  { code: 'SHOP030', name: 'Tea & Coffee Products', products: 'Packaged tea, coffee beans' },
  {
    code: 'SHOP031',
    name: 'Spices & Regional Food Products',
    products: 'Spices, pickles, local packaged specialties',
  },
  { code: 'SHOP032', name: 'Liquor', products: 'Alcoholic beverages' },
  { code: 'SHOP033', name: 'Tobacco & Cigars', products: 'Tobacco products' },
  {
    code: 'SHOP034',
    name: 'Convenience Store',
    products: 'Everyday essentials, mixed merchandise',
  },
  {
    code: 'SHOP035',
    name: "Baby & Kids' Products",
    products: "Baby care items, children's accessories",
  },
  { code: 'SHOP036', name: 'Duty-Free Store', products: 'Multi-category duty-free merchandise' },
  {
    code: 'SHOP037',
    name: 'Multi-Category Retail Store',
    products: 'Stores covering several product categories',
  },
  { code: 'SHOP038', name: 'Others', products: 'Shops not covered by the above options' },
];

export interface ShopCategoryDto {
  code: string;
  name: string;
  products: string;
}
