import type { S3Client } from '@aws-sdk/client-s3';
import {
  backfillPurgeDates,
  listDueBookings,
  passesOfBooking,
  purgeBooking,
} from '@izhinga/database';
import { deleteObject } from '@izhinga/storage';
import type { Logger } from 'pino';

const SWEEP_EVERY_MS = 60 * 60 * 1000;
const BATCH = 50;

/**
 * A booking is kept until 24 hours after the traveller's last arrival, then deleted: the booking,
 * its check-in jobs, its boarding pass files and records. Only counts are logged, never details.
 * The pass files go first. If the bucket cannot be reached the booking stays and the next sweep
 * tries again, so no file is ever left behind with nothing pointing to it.
 * It runs whether or not file storage is set up; a booking that holds a pass waits for storage.
 */
export function startBookingRetention(args: {
  log: Logger;
  s3: S3Client | undefined;
  bucket: string | undefined;
}): { stop(): void } {
  const { log, s3, bucket } = args;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function sweep(): Promise<void> {
    const backfilled = await backfillPurgeDates(500);
    let removed = 0;
    let waiting = 0;
    let failed = 0;
    const skip = new Set<string>();
    // Bounded: a large backlog is cleared over several sweeps, never in one long run.
    for (let round = 0; round < 20 && !stopped; round++) {
      const due = (await listDueBookings(new Date(), BATCH)).filter(
        (b) => !skip.has(String(b._id)),
      );
      if (due.length === 0) break;
      for (const booking of due) {
        try {
          const passes = await passesOfBooking(booking);
          if (passes.length > 0 && (!s3 || !bucket)) {
            skip.add(String(booking._id));
            waiting++;
            continue;
          }
          for (const pass of passes) await deleteObject(s3!, bucket!, pass.objectKey);
          if (await purgeBooking(booking, new Date())) removed++;
          else skip.add(String(booking._id));
        } catch (err) {
          skip.add(String(booking._id));
          failed++;
          log.warn({ event: 'BOOKING_RETENTION_FAILED', name: (err as Error).name });
        }
      }
    }
    if (removed > 0 || failed > 0 || waiting > 0 || backfilled > 0) {
      log.info({ event: 'BOOKING_RETENTION_SWEEP', removed, waiting, failed, backfilled });
    }
  }

  function schedule(delayMs: number): void {
    if (stopped) return;
    timer = setTimeout(() => {
      sweep()
        .catch((err: unknown) =>
          log.error({ event: 'BOOKING_RETENTION_TICK_FAILED', name: (err as Error)?.name }),
        )
        .finally(() => schedule(SWEEP_EVERY_MS));
    }, delayMs);
    timer.unref();
  }

  log.info({ event: 'BOOKING_RETENTION_STARTED' });
  schedule(15_000);
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
