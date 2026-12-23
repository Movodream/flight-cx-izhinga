import mongoose, { Schema, type Model, type Types } from 'mongoose';

/** One import of an open dataset. Proves where reference data came from. */
export interface GeoDatasetRecord {
  _id: Types.ObjectId;
  /** For example "ourairports-airports". */
  key: string;
  url: string;
  licence: string;
  sha256: string;
  rows: number;
  /** What the importer kept, for example "airports with an IATA code". */
  kept: number;
  importedAt: Date;
}
const datasetSchema = new Schema(
  {
    key: { type: String, required: true },
    url: { type: String, required: true },
    licence: { type: String, required: true },
    sha256: { type: String, required: true },
    rows: { type: Number, required: true },
    kept: { type: Number, required: true },
    importedAt: { type: Date, required: true },
  },
  { collection: 'geo_datasets', versionKey: false },
);
datasetSchema.index({ key: 1, importedAt: -1 });
export const GeoDatasetModel = (mongoose.models.GeoDataset ??
  mongoose.model('GeoDataset', datasetSchema)) as Model<GeoDatasetRecord>;

export interface GeoCountryRecord {
  /** ISO 3166-1 alpha-2. */
  code: string;
  code3?: string;
  name: string;
  region?: string;
  subregion?: string;
  dataset: string;
}
const countrySchema = new Schema(
  {
    code: { type: String, required: true },
    code3: String,
    name: { type: String, required: true },
    region: String,
    subregion: String,
    dataset: { type: String, required: true },
  },
  { collection: 'geo_countries', versionKey: false },
);
countrySchema.index({ code: 1 }, { unique: true });
export const GeoCountryModel = (mongoose.models.GeoCountry ??
  mongoose.model('GeoCountry', countrySchema)) as Model<GeoCountryRecord>;

export interface GeoSubdivisionRecord {
  /** ISO 3166-2, for example IN-MH. */
  code: string;
  name: string;
  country: string;
  dataset: string;
}
const subdivisionSchema = new Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    country: { type: String, required: true },
    dataset: { type: String, required: true },
  },
  { collection: 'geo_subdivisions', versionKey: false },
);
subdivisionSchema.index({ code: 1 }, { unique: true });
subdivisionSchema.index({ country: 1 });
export const GeoSubdivisionModel = (mongoose.models.GeoSubdivision ??
  mongoose.model('GeoSubdivision', subdivisionSchema)) as Model<GeoSubdivisionRecord>;

export interface GeoAirportRecord {
  iata: string;
  name: string;
  latitude: number;
  longitude: number;
  elevationM?: number;
  country: string;
  subdivision?: string;
  municipality?: string;
  /** large_airport, medium_airport or small_airport. */
  kind: string;
  dataset: string;
}
const airportSchema = new Schema(
  {
    iata: { type: String, required: true },
    name: { type: String, required: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    elevationM: Number,
    country: { type: String, required: true },
    subdivision: String,
    municipality: String,
    kind: { type: String, required: true },
    dataset: { type: String, required: true },
  },
  { collection: 'geo_airports', versionKey: false },
);
airportSchema.index({ iata: 1 }, { unique: true });
airportSchema.index({ country: 1 });
airportSchema.index({ name: 'text', municipality: 'text', iata: 'text' });
export const GeoAirportModel = (mongoose.models.GeoAirport ??
  mongoose.model('GeoAirport', airportSchema)) as Model<GeoAirportRecord>;

/**
 * Typical monthly climate for a place, entered and verified by the team. Never generated.
 * `scope` is "airport" (ref is an IATA code) or "country" (ref is an ISO alpha-2 code).
 */
export interface GeoClimateRecord {
  scope: 'airport' | 'country';
  ref: string;
  months: Array<{ tMaxC: number; tMinC: number; rainMm: number }>;
  wetMonths: number[];
  source: string;
  verifiedOn: string;
  validUntil?: string;
  updatedBy?: Types.ObjectId;
}
const climateSchema = new Schema(
  {
    scope: { type: String, enum: ['airport', 'country'], required: true },
    ref: { type: String, required: true },
    months: { type: Schema.Types.Mixed, required: true },
    wetMonths: { type: [Number], default: [] },
    source: { type: String, required: true },
    verifiedOn: { type: String, required: true },
    validUntil: String,
    updatedBy: Schema.Types.ObjectId,
  },
  { collection: 'geo_climate_profiles', timestamps: true, versionKey: false },
);
climateSchema.index({ scope: 1, ref: 1 }, { unique: true });
export const GeoClimateModel = (mongoose.models.GeoClimate ??
  mongoose.model('GeoClimate', climateSchema)) as Model<GeoClimateRecord>;

/** Plug types and voltage for a country, entered and verified by the team. */
export interface GeoElectricalRecord {
  country: string;
  plugTypes: string[];
  voltageV: number;
  frequencyHz?: number;
  source: string;
  verifiedOn: string;
  validUntil?: string;
  updatedBy?: Types.ObjectId;
}
const electricalSchema = new Schema(
  {
    country: { type: String, required: true },
    plugTypes: { type: [String], required: true },
    voltageV: { type: Number, required: true },
    frequencyHz: Number,
    source: { type: String, required: true },
    verifiedOn: { type: String, required: true },
    validUntil: String,
    updatedBy: Schema.Types.ObjectId,
  },
  { collection: 'geo_electrical_profiles', timestamps: true, versionKey: false },
);
electricalSchema.index({ country: 1 }, { unique: true });
export const GeoElectricalModel = (mongoose.models.GeoElectrical ??
  mongoose.model('GeoElectrical', electricalSchema)) as Model<GeoElectricalRecord>;

/**
 * A team-entered correction on top of an imported airport. The open dataset is never edited: the
 * correction is laid over it when reading, so a re-import cannot wipe it. A source and date are
 * required so each change can be traced.
 */
export interface GeoAirportCorrectionRecord {
  iata: string;
  /** The current official name, when the dataset has an older one. */
  name?: string;
  municipality?: string;
  /** Other names people search by, for example a former name. */
  aliases: string[];
  source: string;
  verifiedOn: string;
  updatedBy?: Types.ObjectId;
  updatedAt?: Date;
}
const airportCorrectionSchema = new Schema(
  {
    iata: { type: String, required: true },
    name: String,
    municipality: String,
    aliases: { type: [String], default: [] },
    source: { type: String, required: true },
    verifiedOn: { type: String, required: true },
    updatedBy: Schema.Types.ObjectId,
  },
  { collection: 'geo_airport_corrections', timestamps: true, versionKey: false },
);
airportCorrectionSchema.index({ iata: 1 }, { unique: true });
export const GeoAirportCorrectionModel = (mongoose.models.GeoAirportCorrection ??
  mongoose.model(
    'GeoAirportCorrection',
    airportCorrectionSchema,
  )) as Model<GeoAirportCorrectionRecord>;
