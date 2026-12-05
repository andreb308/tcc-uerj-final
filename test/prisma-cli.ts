import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PRISMA_BIN = fileURLToPath(new URL('../node_modules/.bin/prisma', import.meta.url));
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Refuses any database URL that isn't on this machine, so tests can never reach production. */
export function assertLocalDatabaseUrl(url: string): void {
  const { hostname } = new URL(url);
  if (!LOCAL_HOSTS.has(hostname)) {
    throw new Error(`Refusing to run tests against non-local database host "${hostname}"`);
  }
}

/**
 * Runs the Prisma CLI against the given (local) database and resolves with its stdout.
 *
 * Must stay async: the test `prisma dev` server runs inside the Vitest process, so a
 * synchronous child process would block it and the CLI could never connect.
 * DIRECT_URL and DATABASE_URL are set explicitly, so they win over anything a `.env` file
 * would load (dotenv never overrides variables that are already set). SHADOW_DATABASE_URL is only
 * set when `shadowDatabaseUrl` is given (commands that replay migrations on a shadow database).
 */
export async function runPrismaCli(
  args: string[],
  databaseUrl: string,
  { shadowDatabaseUrl }: { shadowDatabaseUrl?: string } = {}
): Promise<string> {
  assertLocalDatabaseUrl(databaseUrl);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DIRECT_URL: databaseUrl,
    DATABASE_URL: databaseUrl,
  };
  delete env.SHADOW_DATABASE_URL;
  if (shadowDatabaseUrl) {
    assertLocalDatabaseUrl(shadowDatabaseUrl);
    env.SHADOW_DATABASE_URL = shadowDatabaseUrl;
  }
  const { stdout } = await promisify(execFile)(PRISMA_BIN, args, {
    cwd: ROOT,
    env,
    encoding: 'utf8',
  });
  return stdout;
}
