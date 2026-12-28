export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  destinationImportSchema,
  destinationInputSchema,
  type DestinationImportResult,
} from '@izhinga/contracts';
import { importDestinations, type DestinationFields } from '@izhinga/database';
import { Types } from 'mongoose';
import { ok, readJson, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { ensureMongo } from '@/lib/runtime';

const MAX_IMPORT_BYTES = 1024 * 1024;

/**
 * Adds destinations from a file. Every row is checked on its own: good rows are added, bad rows are
 * listed with the reason, and rows already in the list are left as they are.
 */
export const POST = route(async (ctx) => {
  const admin = await requireAdmin(ctx.req);
  const { destinations } = await readJson(ctx.req, destinationImportSchema, MAX_IMPORT_BYTES);
  const good: DestinationFields[] = [];
  const invalid: DestinationImportResult['invalid'] = [];
  destinations.forEach((row, i) => {
    const parsed = destinationInputSchema.safeParse(row);
    if (parsed.success) {
      good.push(parsed.data);
      return;
    }
    const name = (row as { name?: unknown } | null)?.name;
    const issue = parsed.error.issues[0];
    invalid.push({
      row: i + 1,
      ...(typeof name === 'string' ? { name: name.slice(0, 120) } : {}),
      reason: `${issue?.path.join('.') || 'row'}: ${issue?.message ?? 'not valid'}`,
    });
  });
  await ensureMongo();
  const { inserted, skipped } = await importDestinations(
    good,
    { actorId: new Types.ObjectId(admin.id), requestId: ctx.requestId },
    invalid.length,
  );
  const result: DestinationImportResult = { inserted, skipped, invalid: invalid.slice(0, 50) };
  return ok(ctx, result);
});
