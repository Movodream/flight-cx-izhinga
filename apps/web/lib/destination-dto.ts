import type { DestinationDto } from '@izhinga/contracts';
import type { PopularDestinationRecord } from '@izhinga/database';

export function toDestinationDto(r: PopularDestinationRecord): DestinationDto {
  return {
    id: String(r._id),
    country: r.country,
    city: r.city,
    name: r.name,
    category: r.category,
    latitude: r.latitude,
    longitude: r.longitude,
    order: r.order,
    ...(r.note ? { note: r.note } : {}),
    verified: r.verified,
    airportCodes: r.airportCodes ?? [],
    ...(r.hotelCityCode ? { hotelCityCode: r.hotelCityCode } : {}),
    version: r.__v,
    updatedAt: (r as unknown as { updatedAt: Date }).updatedAt.toISOString(),
  };
}
