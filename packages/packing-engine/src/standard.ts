import type { FieldDef, MasterBundle } from './types';

/**
 * The standard context fields. This is schema, not data: it says what the engine can be told,
 * never what is true. Every field is optional for baseline generation.
 *
 * Geographic and climate fields marked "derived" are filled by the destination resolver from
 * reference data, never typed in by hand, and carry their source.
 */
export const STANDARD_FIELDS: FieldDef[] = [
  // Journey
  { key: 'trip.international', type: 'boolean', label: 'International journey' },
  { key: 'trip.originCountry', type: 'string', label: 'Departure country (ISO 3166-1 alpha-2)' },
  { key: 'trip.originAirport', type: 'string', label: 'Departure airport (IATA)' },
  { key: 'trip.destinationAirport', type: 'string', label: 'Arrival airport (IATA)' },
  { key: 'trip.transitCountries', type: 'string[]', label: 'Transit countries (ISO alpha-2)' },
  { key: 'trip.flightHours', type: 'number', label: 'Longest flight (hours)' },
  { key: 'trip.layovers', type: 'number', label: 'Number of layovers' },
  // Destination
  { key: 'trip.destinationCity', type: 'string', label: 'Destination city' },
  { key: 'trip.destinationCountry', type: 'string', label: 'Destination country (ISO alpha-2)' },
  { key: 'trip.destinationRegion', type: 'string', label: 'Global region' },
  { key: 'trip.destinationSubdivision', type: 'string', label: 'State or province (ISO 3166-2)' },
  { key: 'trip.latitude', type: 'number', label: 'Latitude' },
  { key: 'trip.longitude', type: 'number', label: 'Longitude' },
  { key: 'trip.elevationM', type: 'number', label: 'Elevation (metres)' },
  { key: 'trip.terrain', type: 'string[]', label: 'Terrain' },
  { key: 'trip.timezone', type: 'string', label: 'Timezone (IANA)' },
  // Time and climate (derived from reference data, or from a forecast)
  { key: 'trip.month', type: 'number', label: 'Month of travel (1 to 12)' },
  { key: 'trip.hemisphere', type: 'string', label: 'Hemisphere', options: ['north', 'south'] },
  {
    key: 'trip.latitudeBand',
    type: 'string',
    label: 'Latitude band',
    options: ['tropical', 'temperate', 'polar'],
  },
  {
    key: 'trip.temperateSeason',
    type: 'string',
    label: 'Season (temperate and polar latitudes only)',
    options: ['spring', 'summer', 'autumn', 'winter'],
  },
  { key: 'trip.koppen', type: 'string', label: 'Köppen-Geiger climate class' },
  { key: 'trip.avgTempMaxC', type: 'number', label: 'Typical daytime high this month (°C)' },
  { key: 'trip.avgTempMinC', type: 'number', label: 'Typical night low this month (°C)' },
  { key: 'trip.avgRainfallMm', type: 'number', label: 'Typical rainfall this month (mm)' },
  { key: 'trip.wetSeason', type: 'boolean', label: 'Wet season' },
  { key: 'trip.forecastSummary', type: 'string', label: 'Forecast', maxAgeDays: 2 },
  // Stay
  { key: 'trip.startDate', type: 'string', label: 'Start date (YYYY-MM-DD)' },
  { key: 'trip.endDate', type: 'string', label: 'End date (YYYY-MM-DD)' },
  { key: 'trip.durationDays', type: 'number', label: 'Days away' },
  { key: 'trip.purpose', type: 'string', label: 'Purpose of travel' },
  { key: 'trip.activities', type: 'string[]', label: 'Planned activities' },
  {
    key: 'trip.accommodationFacilities',
    type: 'string[]',
    label: 'Confirmed accommodation facilities',
  },
  { key: 'trip.laundry', type: 'boolean', label: 'Laundry available' },
  // Baggage and electrical
  { key: 'trip.checkedAllowanceKg', type: 'number', label: 'Checked baggage allowance (kg)' },
  { key: 'trip.cabinAllowanceKg', type: 'number', label: 'Cabin baggage allowance (kg)' },
  { key: 'trip.plugTypes', type: 'string[]', label: 'Destination plug types' },
  { key: 'trip.voltageV', type: 'number', label: 'Destination voltage (V)' },
  // Travellers
  {
    key: 'traveller.ageBand',
    type: 'string',
    label: 'Age group',
    options: ['infant', 'child', 'teen', 'adult', 'senior'],
  },
  { key: 'traveller.nationality', type: 'string', label: 'Nationality (ISO alpha-2)' },
  { key: 'traveller.needs', type: 'string[]', label: 'Needs the traveller chose to share' },
];

/** A bundle with the standard fields and no rules. Not publishable until rules are added. */
export function emptyBundleContent(): Omit<MasterBundle, 'version'> {
  return {
    fields: STANDARD_FIELDS.map((f) => ({ ...f })),
    items: [],
    rules: [],
    capabilities: [],
    questions: [],
    fallbacks: [],
    sourceRanks: { booking: 3, customer: 2, geo: 1, climate: 1, electrical: 1, engine: 0 },
    sourceQuality: {
      booking: 1,
      customer: 0.9,
      geo: 0.8,
      climate: 0.7,
      electrical: 0.8,
      engine: 0.7,
    },
  };
}
