import { startPrismaDevServer, type Server } from '@prisma/dev';
import type { TestProject } from 'vitest/node';
import { runPrismaCli } from './prisma-cli';

// Starts a dedicated, in-memory `prisma dev` server for the test run and applies the
// migrations to it. It uses its own name and ports, so it never touches a developer's
// `prisma dev` instance (default ports 51213-51216), let alone production.
const TEST_SERVER = {
  name: 'semantos-test',
  persistenceMode: 'stateless',
  port: 51313,
  databasePort: 51314,
  shadowDatabasePort: 51315,
  streamsPort: 51316,
} as const;

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

let server: Server | undefined;

export async function setup(project: TestProject) {
  server = await startPrismaDevServer(TEST_SERVER);
  const databaseUrl = server.database.connectionString;

  await runPrismaCli(['migrate', 'deploy'], databaseUrl);

  project.provide('databaseUrl', databaseUrl);
}

export async function teardown() {
  await server?.close();
}
