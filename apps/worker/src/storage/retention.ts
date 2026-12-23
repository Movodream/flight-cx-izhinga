import type { S3Client } from '@aws-sdk/client-s3';
import type { Env } from '@izhinga/config';
import { listExpiredBoardingPasses, removeBoardingPassRecord } from '@izhinga/database';
import type { Logger } from 'pino';
import { deleteObject } from '@izhinga/storage';

const SWEEP_EVERY_MS = 60 * 60 * 1000;
const BATCH = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Boarding passes are personal documents, so they are not kept forever. Once a pass is older than
 * CHECKIN_PASS_RETENTION_DAYS the file and its record are deleted, and each deletion is audited.
 * The file goes first: if S3 fails the record stays and the next sweep tries again.
 * This runs whether or not any airline is switched on, because old passes must still expire.
 */
export function startPassRetention(args: {
  env: Env;
  log: Logger;
  s3: S3Client | undefined;
  bucket: string | undefined;
}): { stop(): void } | undefined {
  const { env, log, s3, bucket } = args;
  if (!s3 || !bucket) return undefined;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function sweep(): Promise<void> {
    const cutoff = new Date(Date.now() - env.CHECKIN_PASS_RETENTION_DAYS * DAY_MS);
    let removed = 0;
    let failed = 0;
    // Bounded: a very large backlog is cleared over several sweeps, never in one long run.
    for (let round = 0; round < 20 && !stopped; round++) {
      const batch = await listExpiredBoardingPasses(cutoff, BATCH);
      if (batch.length === 0) break;
      let progressed = 0;
      for (const pass of batch) {
        try {
          await deleteObject(s3!, bucket!, pass.objectKey);
          const gone = await removeBoardingPassRecord(pass, 'boarding_pass.expire', {
            actorId: null,
            requestId: `retention-${String(pass._id)}`,
          });
          if (gone) removed++;
          progressed++;
        } catch (err) {
          failed++;
          log.warn({
            event: 'PASS_RETENTION_FAILED',
            passId: String(pass._id),
            name: (err as Error).name,
          });
        }
      }
      // If nothing in a batch could be deleted, stop instead of retrying the same ones in a loop.
      if (progressed === 0) break;
    }
    if (removed > 0 || failed > 0) {
      log.info({ event: 'PASS_RETENTION_SWEEP', removed, failed });
    }
  }

  function schedule(delayMs: number): void {
    if (stopped) return;
    timer = setTimeout(() => {
      sweep()
        .catch((err: unknown) =>
          log.error({ event: 'PASS_RETENTION_TICK_FAILED', name: (err as Error)?.name }),
        )
        .finally(() => schedule(SWEEP_EVERY_MS));
    }, delayMs);
    timer.unref();
  }

  log.info({ event: 'PASS_RETENTION_STARTED', days: env.CHECKIN_PASS_RETENTION_DAYS });
  schedule(30_000);
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
