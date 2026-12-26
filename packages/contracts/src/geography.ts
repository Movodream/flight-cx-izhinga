import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.');
const country = z
  .string()
  .regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code.')
  .transform((s) => s.toUpperCase());

export const monthSchema = z.object({
  tMaxC: z.number().min(-90).max(65),
  tMinC: z.number().min(-90).max(65),
  rainMm: z.number().min(0).max(12000),
});

export const climateSchema = z
  .object({
    scope: z.enum(['airport', 'country']),
    ref: z.string().trim().min(2).max(3),
    months: z.array(monthSchema).length(12, 'Enter all twelve months.'),
    wetMonths: z.array(z.number().int().min(1).max(12)).max(12).default([]),
    source: z.string().trim().min(3, 'Say where these figures came from.').max(200),
    verifiedOn: isoDate,
    validUntil: isoDate.optional(),
  })
  .superRefine((v, ctx) => {
    const ok = v.scope === 'airport' ? /^[A-Za-z]{3}$/.test(v.ref) : /^[A-Za-z]{2}$/.test(v.ref);
    if (!ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['ref'],
        message:
          v.scope === 'airport'
            ? 'Use a three-letter airport code.'
            : 'Use a two-letter country code.',
      });
    }
    v.months.forEach((m, i) => {
      if (m.tMinC > m.tMaxC) {
        ctx.addIssue({
          code: 'custom',
          path: ['months', i],
          message: 'The low must not be higher than the high.',
        });
      }
    });
    if (v.validUntil && v.validUntil < v.verifiedOn) {
      ctx.addIssue({
        code: 'custom',
        path: ['validUntil'],
        message: 'Valid until must not be before the verified date.',
      });
    }
  })
  .transform((v) => ({ ...v, ref: v.ref.toUpperCase() }));

export const electricalSchema = z
  .object({
    country,
    plugTypes: z
      .array(
        z
          .string()
          .trim()
          .regex(/^[A-Z]$/, 'Plug types are single letters, like C or G.'),
      )
      .min(1)
      .max(8),
    voltageV: z.number().min(50).max(500),
    frequencyHz: z.number().min(40).max(70).optional(),
    source: z.string().trim().min(3, 'Say where these figures came from.').max(200),
    verifiedOn: isoDate,
    validUntil: isoDate.optional(),
  })
  .refine((v) => !v.validUntil || v.validUntil >= v.verifiedOn, {
    path: ['validUntil'],
    message: 'Valid until must not be before the verified date.',
  });

export const destinationSchema = z.object({
  airport: z
    .string()
    .regex(/^[A-Za-z]{3}$/)
    .optional(),
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .optional(),
});

const shortText = (max: number) => z.string().trim().min(2).max(max);

/** A team correction to an imported airport. At least one thing must actually change. */
/** A new airport the team adds. Coordinates are the airport's, for example copied from a map. */
export const airportCreateSchema = z.object({
  iata: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Use a three-letter airport code.')
    .transform((s) => s.toUpperCase()),
  name: shortText(120),
  city: shortText(80),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Choose the country.'),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const airportCorrectionSchema = z
  .object({
    iata: z
      .string()
      .regex(/^[A-Za-z]{3}$/, 'Use a three-letter airport code.')
      .transform((s) => s.toUpperCase()),
    name: shortText(120).optional(),
    municipality: shortText(80).optional(),
    aliases: z.array(shortText(120)).max(10).default([]),
    source: z.string().trim().min(3, 'Say where this name came from.').max(200),
    verifiedOn: isoDate,
  })
  .superRefine((v, ctx) => {
    if (!v.name && !v.municipality && v.aliases.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['name'],
        message: 'Enter a corrected name, a city or at least one other name.',
      });
    }
  });
