import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = { '@': fileURLToPath(new URL('./', import.meta.url)) };
const exclude = ['node_modules/**', '.next/**', 'generated/**'];

export default defineConfig({
  test: {
    projects: [
      {
        // Integration tests run against a throwaway `prisma dev` server (see test/global-setup.ts).
        // PGlite serves one connection at a time, so test files run serially in a single worker.
        resolve: { alias },
        test: {
          name: 'database',
          environment: 'node',
          include: ['**/*.test.ts'],
          exclude,
          globalSetup: ['test/global-setup.ts'],
          // Order matters: setup-env must point DATABASE_URL at the test server before anything
          // imports lib/prisma.
          setupFiles: ['test/setup-env.ts', 'test/setup.ts'],
          fileParallelism: false,
          maxWorkers: 1,
          hookTimeout: 60_000,
        },
      },
      {
        // Rendered Intake tests (see test/intake/render-intake.tsx). They never start the test
        // database, so `yarn test:intake` runs them on their own in seconds.
        resolve: { alias },
        test: {
          name: 'intake',
          environment: 'jsdom',
          include: ['components/intake/**/*.test.tsx'],
          exclude,
          setupFiles: ['test/intake/setup.ts'],
          testTimeout: 15_000,
        },
      },
      {
        // Other rendered component and page tests. They never start the test database.
        resolve: { alias },
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['**/*.test.tsx'],
          exclude: [...exclude, 'components/intake/**/*.test.tsx'],
          setupFiles: ['test/dom/setup.ts'],
          testTimeout: 15_000,
        },
      },
    ],
  },
});
