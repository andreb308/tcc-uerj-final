import type { PoolConfig } from 'pg';

// Builds the pg pool config the app's Prisma client (lib/prisma.ts) connects with.
//
// Runtime connection: DATABASE_URL points at Supavisor transaction mode (port 6543) in
// production, or at `prisma dev` locally. The pool is kept small because each serverless
// instance gets its own, and Supavisor does the real pooling (see
// docs/research/2026-12-05-supabase-migration-research.md, "Vercel concerns").
// Don't set `statementNameGenerator`: transaction mode can't handle named prepared statements.
//
// TLS
// ---
// With the installed pg-connection-string (2.14, node_modules/pg-connection-string/index.js),
// `sslmode=prefer|require|verify-ca` are aliases for `verify-full` unless `uselibpqcompat=true`
// is set: pg verifies the server's chain against Node's built-in public CAs and checks the host
// name. Supabase's certificate chains to Supabase's own root CA ("prod-ca-2021.crt", downloaded
// from Database Settings > SSL Configuration), which is not a public CA, so a plain
// `sslmode=require` URL fails verification. Supabase recommends `verify-full` with that CA, and
// on the shared pooler the setting covers the client-to-pooler leg too
// (https://supabase.com/docs/guides/platform/ssl-enforcement).
//
// So DATABASE_CA_CERT holds that CA's PEM (Vercel can't ship a file next to the function for
// `sslrootcert=<path>`). When it is set, the connection is TLS with full verification against
// that CA only. The URL's own TLS parameters are dropped first, because pg merges the parsed URL
// over the config object (node_modules/pg/lib/connection-parameters.js), so `sslmode=...` in the
// URL would otherwise replace this `ssl` setting.
// When it is unset, the URL decides, as before: local `prisma dev` uses `sslmode=disable`.

/** URL parameters that configure TLS in pg-connection-string, replaced by DATABASE_CA_CERT. */
const URL_TLS_PARAMS = ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat'];

export interface DatabaseEnv {
  DATABASE_URL?: string;
  DATABASE_CA_CERT?: string;
  [name: string]: string | undefined;
}

export function pgPoolConfig(env: DatabaseEnv = process.env): PoolConfig {
  const pool = { max: 3, idleTimeoutMillis: 5_000 };
  const ca = env.DATABASE_CA_CERT?.trim() ? env.DATABASE_CA_CERT.replace(/\\n/g, '\n') : undefined;

  if (!ca || !env.DATABASE_URL) {
    return { connectionString: env.DATABASE_URL, ...pool };
  }

  const url = new URL(env.DATABASE_URL);
  if (url.searchParams.get('sslmode') === 'disable') {
    throw new Error(
      'DATABASE_CA_CERT is set but DATABASE_URL has sslmode=disable. Remove one of them: ' +
        'the CA is only used for TLS connections.'
    );
  }
  for (const param of URL_TLS_PARAMS) url.searchParams.delete(param);

  return {
    connectionString: url.toString(),
    ssl: { ca, rejectUnauthorized: true },
    ...pool,
  };
}
