import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Resolves `@asl/scenarios-local` to `<repo>/scenarios-local/index.ts` when a standalone
 * private scenarios repo is checked out, else to the empty fallback module.
 */
export function scenariosLocalEntry() {
  const local = fileURLToPath(new URL('../../scenarios-local/index.ts', import.meta.url));
  return existsSync(local) ? local : fileURLToPath(new URL('./src/scenarios/localFallback.ts', import.meta.url));
}

/** Vite/Vitest resolve.alias entries for loading standalone `scenarios-local/` modules. */
export function scenariosLocalAliases() {
  return {
    '@asl/scenarios-local': scenariosLocalEntry(),
    '@asl/content/areas': fileURLToPath(new URL('./src/scenarios/areas.ts', import.meta.url)),
  };
}
