import { startPrismaDevServer, type Server } from '@prisma/dev';
import type { TestProject } from 'vitest/node';
import { runPrismaCli } from './prisma-cli';

// Starts a dedicated, in-memory `prisma dev` server for the test run and applies the
// migrations to it. It uses its own name and ports, so it never touches a developer's
// `prisma dev` instance (default ports 51213-51216), let alone production.
// Set TEST_DB_PORT_BASE to run several test suites at once (e.g. in parallel worktrees):
// each run uses four consecutive ports starting there.
const PORT_BASE = Number(process.env.TEST_DB_PORT_BASE ?? 51313);
const TEST_SERVER = {
  name: PORT_BASE === 51313 ? 'semantos-test' : `semantos-test-${PORT_BASE}`,
  persistenceMode: 'stateless',
  port: PORT_BASE,
  databasePort: PORT_BASE + 1,
  shadowDatabasePort: PORT_BASE + 2,
  streamsPort: PORT_BASE + 3,
} as const;

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    /** The test server's shadow database, for `prisma migrate dev`-style replays. */
    shadowDatabaseUrl: string;
  }
}

let server: Server | undefined;

export async function setup(project: TestProject) {
  server = await startPrismaDevServer(TEST_SERVER);
  const databaseUrl = server.database.connectionString;

  await runPrismaCli(['migrate', 'deploy'], databaseUrl);

  project.provide('databaseUrl', databaseUrl);
  project.provide('shadowDatabaseUrl', server.shadowDatabase.connectionString);
}

export async function teardown() {
  await server?.close();
}
