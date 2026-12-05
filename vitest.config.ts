import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Integration tests run against a throwaway `prisma dev` server (see test/global-setup.ts).
// PGlite serves one connection at a time, so test files run serially in a single worker.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['**/*.test.ts'],
    exclude: ['node_modules/**', '.next/**', 'generated/**'],
    globalSetup: ['test/global-setup.ts'],
    // Order matters: setup-env must point DATABASE_URL at the test server before anything
    // imports lib/prisma.
    setupFiles: ['test/setup-env.ts', 'test/setup.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    hookTimeout: 60_000,
  },
});
