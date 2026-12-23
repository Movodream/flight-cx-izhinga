/**
 * Applies the production settings to the boarding-pass bucket. Safe to run again: it sets the
 * same values each time and never deletes anything.
 *
 *   npm run storage:setup            (create the bucket if it is missing, then apply settings)
 *
 * Needs an AWS key allowed to manage the bucket (an admin key, not the app's day-to-day key).
 * The app itself only needs s3:PutObject, s3:GetObject and s3:DeleteObject on the bucket's objects,
 * and s3:ListBucket for the health check.
 */
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketEncryptionCommand,
  PutBucketLifecycleConfigurationCommand,
  PutBucketOwnershipControlsCommand,
  PutBucketPolicyCommand,
  PutPublicAccessBlockCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { parseEnv, storageSettings } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';

loadRootEnvFile();
const env = parseEnv();
const cfg = storageSettings(env);
if (!cfg) throw new Error('S3 is not configured in .env');
const { bucket, region } = cfg;
const client = new S3Client({
  region,
  credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
});

async function exists(): Promise<boolean> {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return true;
  } catch (e) {
    if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404)
      return false;
    throw e;
  }
}

if (!(await exists())) {
  await client.send(
    new CreateBucketCommand({
      Bucket: bucket,
      ...(region === 'us-east-1'
        ? {}
        : { CreateBucketConfiguration: { LocationConstraint: region as never } }),
    }),
  );
  console.log(`Created bucket ${bucket} in ${region}`);
}

// 1. Nothing in the bucket can ever be made public.
await client.send(
  new PutPublicAccessBlockCommand({
    Bucket: bucket,
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true,
      IgnorePublicAcls: true,
      BlockPublicPolicy: true,
      RestrictPublicBuckets: true,
    },
  }),
);
// 2. Access lists (ACLs) are switched off; only policies decide access.
await client.send(
  new PutBucketOwnershipControlsCommand({
    Bucket: bucket,
    OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
  }),
);
// 3. Encrypted at rest. A bucket key cuts the encryption request cost for many small files.
await client.send(
  new PutBucketEncryptionCommand({
    Bucket: bucket,
    ServerSideEncryptionConfiguration: {
      Rules: [
        { ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' }, BucketKeyEnabled: true },
      ],
    },
  }),
);
// 4. Refuse any request that is not over HTTPS.
await client.send(
  new PutBucketPolicyCommand({
    Bucket: bucket,
    Policy: JSON.stringify({
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'DenyInsecureTransport',
          Effect: 'Deny',
          Principal: '*',
          Action: 's3:*',
          Resource: [`arn:aws:s3:::${bucket}`, `arn:aws:s3:::${bucket}/*`],
          Condition: { Bool: { 'aws:SecureTransport': 'false' } },
        },
      ],
    }),
  }),
);
// 5. Cost and privacy backstop. The worker deletes passes after CHECKIN_PASS_RETENTION_DAYS; this
//    removes anything the worker missed a month later, and clears abandoned half-uploads.
const days = env.CHECKIN_PASS_RETENTION_DAYS + 30;
await client.send(
  new PutBucketLifecycleConfigurationCommand({
    Bucket: bucket,
    LifecycleConfiguration: {
      Rules: [
        {
          ID: 'expire-boarding-passes-backstop',
          Status: 'Enabled',
          Filter: { Prefix: 'boarding-passes/' },
          Expiration: { Days: days },
        },
        {
          ID: 'abort-incomplete-uploads',
          Status: 'Enabled',
          Filter: { Prefix: '' },
          AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
        },
      ],
    },
  }),
);
console.log(`Bucket ${bucket} (${region}) is set up:`);
console.log('  - all public access blocked, ACLs disabled');
console.log('  - encrypted at rest (SSE-S3, bucket key on)');
console.log('  - HTTPS required');
console.log(
  `  - boarding passes expire after ${days} days at the latest (worker deletes at ${env.CHECKIN_PASS_RETENTION_DAYS})`,
);
console.log('  - abandoned uploads are cleaned up after 1 day');
