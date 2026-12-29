import type { AuditEntryDto, CheckinJobDto, PackingItemDto, PlaceDto } from '@izhinga/contracts';
import type { CheckinJobWithPasses, PackingItemRecord, PlaceRecord } from '@izhinga/database';

const defined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as T;

export function toPlaceDto(r: PlaceRecord): PlaceDto {
  return defined({
    id: String(r._id),
    kind: r.kind,
    name: r.name,
    country: r.country,
    city: r.city,
    locality: r.locality,
    address: r.address,
    airportCode: r.airportCode,
    inAirport: r.inAirport,
    latitude: r.latitude,
    longitude: r.longitude,
    zone: r.zone,
    priceTier: r.priceTier,
    category: r.category,
    cuisines: r.cuisines?.length ? r.cuisines : undefined,
    rating: r.rating,
    shopCategories: r.shopCategories?.length ? r.shopCategories : undefined,
    shopCategoryOther: r.shopCategoryOther,
    averageSpendInr: r.averageSpendInr,
    signatureItem: r.signatureItem,
    hoursNote: r.hoursNote,
    description: r.description,
    insight: r.insight,
    whatToEat: r.whatToEat,
    whatNotToEat: r.whatNotToEat,
    verifiedOn: r.verifiedOn ? r.verifiedOn.toISOString().slice(0, 10) : undefined,
    status: r.status,
    version: r.__v,
  });
}

export function toPackingDto(r: PackingItemRecord): PackingItemDto {
  return defined({
    id: String(r._id),
    label: r.label,
    profile: r.profile,
    route: r.route,
    note: r.note,
    active: r.active,
    version: r.__v,
  });
}

export function toAuditDto(r: {
  id: string;
  at: Date;
  action: string;
  outcome: 'success' | 'failure';
  actor: string | null;
  actorKind: 'admin' | 'app' | 'unknown';
  target?: { type: string; id: string; name?: string };
  detail?: Record<string, string | number | boolean>;
  requestId: string;
}): AuditEntryDto {
  return { ...r, at: r.at.toISOString() };
}

export function toCheckinDto(r: CheckinJobWithPasses): CheckinJobDto {
  return defined({
    id: String(r._id),
    airline: r.airline as CheckinJobDto['airline'],
    status: r.status,
    reason: r.reason as CheckinJobDto['reason'],
    customerRef: r.customerRef,
    customerName: r.customerName,
    passengerLabel: r.passengerLabel,
    route: r.route,
    travelDate: r.travelDate,
    bookingHint: r.bookingHint,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    finishedAt: r.finishedAt ? r.finishedAt.toISOString() : undefined,
    manual: r.manual ? true : undefined,
    passes: r.passes.map((p) =>
      defined({
        id: String(p._id),
        fileName: p.fileName,
        sizeBytes: p.sizeBytes,
        passengerLabel: p.passengerLabel,
        manual: p.source === 'manual' ? true : undefined,
        createdAt: p.createdAt.toISOString(),
      }),
    ),
  });
}
