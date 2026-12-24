import type { PlaceDto, PlaceImageDto } from '@izhinga/contracts';
import type { PlaceRecord } from '@izhinga/database';
import { signedDownloadUrl } from '@izhinga/storage';
import { getStorage } from './runtime';

/** How long a photo link works. The apps fetch fresh data, so a link is never kept. */
const LINK_SECONDS = 3600;

/** Photo links for a place. Made locally, with no request to S3. Empty when storage is not set up. */
export async function placeImageLinks(record: PlaceRecord): Promise<PlaceImageDto[]> {
  const storage = getStorage();
  const images = record.images ?? [];
  if (!storage || images.length === 0) return [];
  return Promise.all(
    images.map(async (i) => ({
      id: String(i._id),
      url: await signedDownloadUrl(storage.client, storage.bucket, i.key, 'place-photo', {
        expiresInSeconds: LINK_SECONDS,
        inline: true,
        contentType: i.contentType,
      }),
    })),
  );
}

export async function withImages(dto: PlaceDto, record: PlaceRecord): Promise<PlaceDto> {
  const images = await placeImageLinks(record);
  return images.length ? { ...dto, images } : dto;
}
