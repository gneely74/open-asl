import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';
import { TEST_TIMEOUT } from '../testing/slow';
import { scenariosLocalEntry } from '../packages/content/scenariosLocal.mjs';

// Pure helpers only (lib/views.ts): nothing here touches firebase-admin or the emulators. The workspace packages
// are reached the way the bundle reaches them (tsconfig `paths`), since functions/ declares no workspace deps.
export default defineProject({
  resolve: {
    alias: [
      { find: '@asl/scenarios-local', replacement: scenariosLocalEntry() },
      { find: '@asl/content/areas', replacement: fileURLToPath(new URL('../packages/content/src/scenarios/areas.ts', import.meta.url)) },
      { find: /^@asl\/(.*)$/, replacement: fileURLToPath(new URL('../packages/$1/src/index.ts', import.meta.url)) },
    ],
  },
  test: { name: 'functions', include: ['test/**/*.test.ts'], testTimeout: TEST_TIMEOUT },
});
