import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Load the nearest .env walking up from `startDir` (local development only; never overrides real env). */
export function loadRootEnvFile(startDir: string = process.cwd()): string | undefined {
  let dir = resolve(startDir);
  for (;;) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}
