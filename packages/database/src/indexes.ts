import { AdminSessionModel } from './models/admin-session';
import { AdminUserModel } from './models/admin-user';
import { BoardingPassModel } from './models/boarding-pass';
import { ApiClientModel } from './models/api-client';
import { CheckinJobModel } from './models/checkin-job';
import { CheckinTimingRuleModel } from './models/checkin-timing-rule';
import { FlightBookingModel } from './models/flight-booking';
import { AuditLogModel } from './models/audit-log';
import { PackingItemModel } from './models/packing-item';
import { PackingBundleModel, PackingDraftModel } from './models/packing-master';
import {
  GeoAirportCorrectionModel,
  GeoAirportModel,
  GeoClimateModel,
  GeoCountryModel,
  GeoDatasetModel,
  GeoElectricalModel,
  GeoSubdivisionModel,
} from './models/geography';
import { PlaceModel } from './models/place';
import { HotelCredentialModel } from './models/hotel-credential';
import { PopularDestinationModel } from './models/popular-destination';

/** Explicit index creation. Every model that declares indexes must be listed here. */
export async function ensureIndexes(): Promise<string[]> {
  const models = [
    AdminUserModel,
    AdminSessionModel,
    AuditLogModel,
    PlaceModel,
    PopularDestinationModel,
    HotelCredentialModel,
    PackingItemModel,
    CheckinJobModel,
    CheckinTimingRuleModel,
    FlightBookingModel,
    ApiClientModel,
    BoardingPassModel,
    PackingDraftModel,
    PackingBundleModel,
    GeoDatasetModel,
    GeoCountryModel,
    GeoSubdivisionModel,
    GeoAirportCorrectionModel,
    GeoAirportModel,
    GeoClimateModel,
    GeoElectricalModel,
  ];
  for (const model of models) await model.createIndexes();
  return models.map((m) => m.modelName);
}
