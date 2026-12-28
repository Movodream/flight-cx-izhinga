import type { RankedHotel } from '@izhinga/hotel-search';

/** A hotel as listed under one popular destination. The long lists are shortened. */
export const hotelForApp = ({ nearest_km, images, facilities, ...hotel }: RankedHotel) => ({
  ...hotel,
  images: images.slice(0, 3),
  facilities: facilities.slice(0, 10),
  /** Straight-line distance to the destination this hotel is listed under. */
  distance_km: nearest_km,
});
