import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    globalSetup: ['tests/e2e/setup.ts'],
    // One bridge port, one browser at a time.
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
