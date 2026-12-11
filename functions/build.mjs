// Bundles the functions with the workspace engine/rules/content/platform packages inlined. They are
// resolved through the `paths` in tsconfig.json rather than declared as dependencies, because Cloud
// Build runs plain npm on the uploaded package.json and cannot resolve `workspace:*` specifiers.
import { build, context } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scenariosLocalEntry } from '../packages/content/scenariosLocal.mjs';
execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/runtime/check.mjs', import.meta.url)), '--artifacts-only'], { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'inherit' });
import { cp, mkdir } from 'node:fs/promises';
/** The recording runtimes go beside the bundle (functions/lib/runtimes), where the deployed functions load them from. */
const copyRuntimes = async () => {
  await mkdir('lib/runtimes', { recursive: true });
  await cp('../runtime-archive', 'lib/runtimes', { recursive: true });
};
await copyRuntimes();

const scenariosLocalPlugin = {
  name: 'scenarios-local',
  setup(b) {
    b.onResolve({ filter: /^@asl\/scenarios-local$/ }, () => ({ path: scenariosLocalEntry() }));
    b.onResolve({ filter: /^@asl\/content\/areas$/ }, () => ({ path: fileURLToPath(new URL('../packages/content/src/scenarios/areas.ts', import.meta.url)) }));
  },
};

const options = {
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  plugins: [scenariosLocalPlugin],
  // The share-card renderer is a native module: installed on deploy, never bundled.
  external: ['firebase-admin', 'firebase-functions', '@resvg/resvg-js'],
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  // A runtime added to the archive comes with a new manifest, which the bundle imports: each rebuild copies the archive
  // again, so a running emulator finds the new runtime's module beside the rebuilt bundle.
  const runtimesPlugin = { name: 'runtimes', setup: (b) => b.onEnd(() => copyRuntimes()) };
  await (await context({ ...options, plugins: [scenariosLocalPlugin, runtimesPlugin] })).watch();
} else {
  await build(options);
}
