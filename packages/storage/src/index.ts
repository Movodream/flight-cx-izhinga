import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface StorageConfig {
  endpoint?: string | undefined;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle: boolean;
}

/**
 * One client per process, with limits so a slow or unreachable S3 can never hang a request or a
 * worker run: a few quick retries for transient errors, and hard connect and response timeouts.
 */
export function createStorageClient(config: StorageConfig): S3Client {
  return new S3Client({
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
  });
}

/**
 * Checks the bucket is reachable. Health checks can be polled often and each check is a billed S3
 * request, so a recent answer is reused for `ttlMs`. A failure is never cached for long.
 */
export function bucketPinger(client: S3Client, bucket: string, ttlMs = 30_000) {
  let okUntil = 0;
  return async (): Promise<void> => {
    if (Date.now() < okUntil) return;
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    okUntil = Date.now() + ttlMs;
  };
}

/** Stores a private object, encrypted at rest. The key must be opaque: no names, PNRs or dates. */
export async function putPrivateObject(
  client: S3Client,
  bucket: string,
  key: string,
  body: Buffer,
  contentType: string,
): Promise<void> {
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      ContentLength: body.length,
      ServerSideEncryption: 'AES256',
      CacheControl: 'private, no-store',
    }),
  );
}

/** Removes an object. Safe to repeat: deleting something already gone is not an error. */
export async function deleteObject(client: S3Client, bucket: string, key: string): Promise<void> {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/**
 * Short-lived link made locally, with no request to S3 (so no cost until it is used). The bucket
 * itself stays private. `inline` shows the file in the browser; otherwise it downloads.
 */
export function signedDownloadUrl(
  client: S3Client,
  bucket: string,
  key: string,
  fileName: string,
  options: { expiresInSeconds?: number; inline?: boolean; contentType?: string } = {},
): Promise<string> {
  const safeName = fileName.replace(/[^\w.-]/g, '_');
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentDisposition: `${options.inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
      ...(options.contentType ? { ResponseContentType: options.contentType } : {}),
    }),
    { expiresIn: options.expiresInSeconds ?? 300 },
  );
}

/**
 * What a boarding pass file really is, judged by its first bytes and not by its name or the type
 * the sender claims. Returns undefined for anything that is not a PDF, PNG or JPEG.
 */
export function sniffBoardingPassType(
  body: Uint8Array,
): { contentType: string; extension: string } | undefined {
  const starts = (...bytes: number[]) => bytes.every((b, i) => body[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) {
    return { contentType: 'application/pdf', extension: '.pdf' };
  }
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return { contentType: 'image/png', extension: '.png' };
  }
  if (starts(0xff, 0xd8, 0xff)) return { contentType: 'image/jpeg', extension: '.jpg' };
  return undefined;
}

/** A place photo is a JPEG, PNG or WebP, judged by its first bytes and not by its name. */
export function sniffImageType(
  body: Uint8Array,
): { contentType: string; extension: string } | undefined {
  const starts = (...bytes: number[]) => bytes.every((b, i) => body[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return { contentType: 'image/png', extension: '.png' };
  }
  if (starts(0xff, 0xd8, 0xff)) return { contentType: 'image/jpeg', extension: '.jpg' };
  // WebP is "RIFF", four size bytes, then "WEBP".
  if (
    starts(0x52, 0x49, 0x46, 0x46) &&
    [8, 9, 10, 11].every((i, n) => body[i] === [0x57, 0x45, 0x42, 0x50][n])
  ) {
    return { contentType: 'image/webp', extension: '.webp' };
  }
  return undefined;
}
