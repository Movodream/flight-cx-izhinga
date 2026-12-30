export { connectMongo, disconnectMongo, pingMongo, withTransaction } from './connection';
export { ensureIndexes } from './indexes';
export type { AdminUserRecord } from './models/admin-user';
export {
  findAdminByEmail,
  upsertAdmin,
  createSession,
  markLogin,
  findActiveAdminByTokenHash,
  deleteSession,
  recordAudit,
} from './repositories/admin';
export {
  BundleInvalidError,
  DuplicateError,
  InvalidStateError,
  NotFoundError,
  VersionConflictError,
} from './errors';
export type { PlaceRecord, PlaceImage } from './models/place';
export type { PackingItemRecord } from './models/packing-item';
export {
  listPlaces,
  listHotelsForDestination,
  listLocalGuruPlaces,
  addPlaceImage,
  deletePlace,
  placeFilterOptions,
  removePlaceImage,
  createPlace,
  updatePlace,
  listPackingItems,
  createPackingItem,
  updatePackingItem,
  listAudit,
  countContent,
} from './repositories/content';
export type { PlaceFields, PackingFields } from './repositories/content';
export type { CheckinJobRecord } from './models/checkin-job';
export type { BoardingPassRecord } from './models/boarding-pass';
export type { BoardingPassWithJob } from './repositories/checkin';
export {
  createCheckinJob,
  listCheckinJobs,
  getBoardingPass,
  completeJobManually,
  getCheckinJobForManual,
  listBoardingPasses,
  listExpiredBoardingPasses,
  removeBoardingPassRecord,
  cancelCheckinJob,
  updateCheckinJob,
  markCheckinDone,
  reopenCheckin,
  deleteCheckinJob,
} from './repositories/checkin';
export type {
  NewCheckinJob,
  CheckinJobWithPasses,
  CheckinJobChanges,
} from './repositories/checkin';
export type {
  PackingBundleRecord,
  PackingDraftRecord,
  BundleContent,
} from './models/packing-master';
export {
  getActiveBundle,
  getActiveBundleRef,
  getBundle,
  getDraft,
  importLegacyItems,
  listBundles,
  publishDraft,
  rollbackTo,
  saveDraft,
  setBundleRetired,
  validateDraft,
} from './repositories/packing-masters';
export type { BundleSummary } from './repositories/packing-masters';
export type {
  GeoAirportRecord,
  GeoClimateRecord,
  GeoCountryRecord,
  GeoDatasetRecord,
  GeoAirportCorrectionRecord,
  GeoElectricalRecord,
  GeoSubdivisionRecord,
} from './models/geography';
export {
  browseGeo,
  deleteCorrection,
  listCorrections,
  removePlaceholderRegions,
  saveCorrection,
  geoQuality,
  placeDetail,
  deleteClimate,
  deleteElectrical,
  geoStatus,
  getAirport,
  getAirportRef,
  importAirports,
  importCountries,
  importSubdivisions,
  listClimate,
  listCountries,
  listElectrical,
  resolveDestination,
  resolveDestinationRef,
  storeFetchedClimate,
  saveClimate,
  saveElectrical,
  searchAirports,
  airportsInPlace,
  citiesInCountry,
  addAirport,
  airportCountries,
  airportCountriesRef,
  airportPositionsRef,
} from './repositories/geography';
export type {
  BrowseKind,
  BrowseQuery,
  AirportView,
  BrowseResult,
  DestinationQuery,
  GeoStatus,
  ImportBatch,
  PlaceDetail,
  QualityCheck,
  Resolved,
} from './repositories/geography';
export {
  createApiClient,
  listApiClients,
  revokeApiClient,
  findActiveApiClient,
} from './repositories/api-clients';
export type { ApiClientRecord } from './models/api-client';
export {
  backfillPurgeDates,
  listDueBookings,
  passesOfBooking,
  purgeBooking,
} from './repositories/booking-retention';
export type { DueBooking } from './repositories/booking-retention';
export {
  storeFlightBooking,
  getTripStatus,
  getLegForJob,
  listDeclinedBookings,
  listLegsOnDate,
  listBookings,
  getTripPass,
  cancelFlightBooking,
  syncCheckinJobs,
  recordConsent,
  getBooking,
  getBookingLite,
  BookingCancelledError,
} from './repositories/trip-intake';
export type {
  IntakeInput,
  IntakeLeg,
  IntakeResult,
  LegOnDate,
  ConsentLegResult,
  ConsentResult,
  SyncResult,
  TripStatus,
} from './repositories/trip-intake';
export type { FlightBookingRecord, FlightBookingLeg } from './models/flight-booking';
export {
  createTimingRule,
  deleteTimingRule,
  listTimingRules,
  listTimingRulesCached,
  saveTimingRule,
} from './repositories/checkin-timing';
export type { TimingRuleInput } from './repositories/checkin-timing';
export type { CheckinTimingRuleRecord, TimingRuleFields } from './models/checkin-timing-rule';

export {
  listDestinations,
  destinationCities,
  createDestination,
  updateDestination,
  deleteDestination,
  setCityAirports,
  importDestinations,
  destinationsForAirport,
  destinationsOfCity,
} from './repositories/destinations';
export type { DestinationFields } from './repositories/destinations';
export type { PopularDestinationRecord } from './models/popular-destination';

export {
  readHotelCredential,
  saveHotelCredential,
  claimHotelRenewal,
  finishHotelRenewal,
  releaseHotelRenewal,
  markHotelNeedsLogin,
} from './repositories/hotel-credential';
export type { HotelCredentialInput } from './repositories/hotel-credential';
export type { HotelCredentialRecord, HotelCredentialStatus } from './models/hotel-credential';
export { clearRefCache } from './ref-cache';
export type { FlightInstanceRecord, TrackingEnvironment } from './models/flight-instance';
export type { FlightMonitoringRecord } from './models/flight-monitoring';
export type { FlightStatusSnapshotRecord } from './models/flight-status-snapshot';
export {
  MAX_RETRIES as FLIGHT_MAX_RETRIES,
  applyToSnapshot,
  claimDueChecks,
  takeProviderBudget,
  claimInboxEvent,
  claimRegistration,
  failMonitoring,
  finishInboxEvent,
  getFlight,
  linkBookingFlights,
  listActivationCandidates,
  listReleasable,
  markMonitoring,
  acceptNudge,
  releaseBookingFlights,
  resolveEventFlight,
  setProviderFlightId,
  storeInboxEvent,
} from './repositories/flight-tracking';
export type { DesiredSegment } from './repositories/flight-tracking';
// The flight tracking collections, read directly by the acceptance runner (npm run flight:check).
export { ProviderUsageModel } from './models/provider-usage';
export { FlightInstanceModel } from './models/flight-instance';
export { BookingFlightLinkModel } from './models/booking-flight-link';
export { FlightStatusSnapshotModel } from './models/flight-status-snapshot';
export { FlightChangeEventModel } from './models/flight-change-event';
export type { FlightChangeEventRecord } from './models/flight-change-event';
export { FlightMonitoringModel } from './models/flight-monitoring';
export { FlightEventInboxModel } from './models/flight-event-inbox';
export type { CuisineGroup } from './models/cuisine';
export {
  addCustomCuisine,
  cuisineMapRef,
  listCuisines,
  seedCuisineMaster,
  unknownCuisineCodes,
} from './repositories/cuisines';
export type { CuisineItem } from './repositories/cuisines';

export {
  findPassForDownload,
  readCheckinContext,
  readBookingFlightExperience,
  readFlightChanges,
  type ExperienceJobs,
} from './repositories/flight-experience';
export type { ChangeEventDraft } from './repositories/flight-tracking';
