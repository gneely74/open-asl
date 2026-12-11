import { defineProject } from 'vitest/config';
import { TEST_TIMEOUT } from '../../testing/slow';
import { scenariosLocalAliases } from '../../packages/content/scenariosLocal.mjs';

export default defineProject({
  resolve: {
    alias: scenariosLocalAliases(),
  },
  test: {
    name: 'web',
    include: ['test/**/*.test.{ts,tsx}'],
    // No limit decides pass or fail: a seeded test measures only the machine's load (testing/slow.ts).
    testTimeout: TEST_TIMEOUT,
  },
});
