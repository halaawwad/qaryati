import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/integration/**/*.integration.ts'],
    setupFiles: ['tests/integration-network.setup.ts'],
    allowOnly: false,
    passWithNoTests: false,
    fileParallelism: false,
    sequence: { concurrent: false },
  },
});
