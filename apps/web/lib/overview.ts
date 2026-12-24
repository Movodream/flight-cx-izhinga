import type { OverviewDto, PlaceKind, PlaceStatus } from '@izhinga/contracts';
import { countContent, listAudit } from '@izhinga/database';
import { storageSettings } from '@izhinga/config';
import { toAuditDto } from './content-dto';
import { ensureMongo, getEnv } from './runtime';

const KINDS: PlaceKind[] = ['hotel', 'cafe', 'shop', 'poi', 'lounge'];
const STATUSES: PlaceStatus[] = ['draft', 'published', 'archived'];

export async function getOverview(): Promise<OverviewDto> {
  await ensureMongo();
  const env = getEnv();
  const [counts, audit] = await Promise.all([countContent(), listAudit({ limit: 8 })]);

  const places = Object.fromEntries(
    KINDS.map((k) => [k, Object.fromEntries(STATUSES.map((s) => [s, 0]))]),
  ) as OverviewDto['places'];
  for (const row of counts.places) {
    const kind = row._id.kind as PlaceKind;
    const status = row._id.status as PlaceStatus;
    if (places[kind]) places[kind][status] = row.n;
  }
  const packing = { active: 0, archived: 0 };
  for (const row of counts.packing) packing[row._id ? 'active' : 'archived'] = row.n;

  return {
    places,
    packing,
    recent: audit.items.map(toAuditDto),
    services: {
      database: 'connected',
      redis: env.REDIS_URL ? 'configured' : 'not_configured',
      storage: storageSettings(env) ? 'configured' : 'not_configured',
    },
  };
}
