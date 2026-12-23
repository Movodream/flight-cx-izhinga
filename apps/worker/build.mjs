import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { dependencies } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);
const external = Object.keys(dependencies).flatMap((name) => [name, `${name}/*`]);

// Code under packages/ is bundled into the worker; third-party dependencies stay external.
await build({
  entryPoints: ['apps/worker/src/index.ts'],
  outfile: 'apps/worker/dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  external,
  tsconfig: 'tsconfig.json',
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
console.log('worker built: apps/worker/dist/index.js');
