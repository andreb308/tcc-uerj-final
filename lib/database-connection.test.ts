import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { pgPoolConfig } from '@/lib/database-connection';

// A stand-in PEM: pg only hands it to Node's TLS layer when connecting, which these tests don't do.
const SUPABASE_CA =
  '-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod\n-----END CERTIFICATE-----\n';
const POOLER_URL =
  'postgresql://prisma.ref:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=verify-full&pgbouncer=true';
const LOCAL_URL = 'postgres://postgres:postgres@localhost:51214/template1?sslmode=disable';

/** The TLS settings pg actually connects with, after it merges the URL into the config. */
function effectiveSsl(config: pg.PoolConfig) {
  return (new pg.Client(config) as unknown as { ssl: unknown }).ssl;
}

describe('pgPoolConfig', () => {
  it('keeps local `prisma dev` URLs working without TLS', () => {
    const config = pgPoolConfig({ DATABASE_URL: LOCAL_URL });

    expect(effectiveSsl(config)).toBe(false);
    expect(new pg.Client(config).port).toBe(51214);
  });

  it('verifies the server against DATABASE_CA_CERT when it is set, whatever sslmode the URL has', () => {
    for (const sslmode of ['require', 'verify-full', 'prefer']) {
      const config = pgPoolConfig({
        DATABASE_URL: POOLER_URL.replace('sslmode=verify-full', `sslmode=${sslmode}`),
        DATABASE_CA_CERT: SUPABASE_CA,
      });

      expect(effectiveSsl(config)).toEqual({ ca: SUPABASE_CA, rejectUnauthorized: true });
    }
  });

  it('accepts a CA pasted with literal \\n sequences (one-line env var)', () => {
    const config = pgPoolConfig({
      DATABASE_URL: POOLER_URL,
      DATABASE_CA_CERT: SUPABASE_CA.replace(/\n/g, '\\n'),
    });

    expect(effectiveSsl(config)).toEqual({ ca: SUPABASE_CA, rejectUnauthorized: true });
  });

  it('keeps the rest of the URL (host, database, other parameters) when a CA is set', () => {
    const config = pgPoolConfig({ DATABASE_URL: POOLER_URL, DATABASE_CA_CERT: SUPABASE_CA });
    const client = new pg.Client(config);

    expect(client.host).toBe('aws-0-us-east-1.pooler.supabase.com');
    expect(client.port).toBe(6543);
    expect(client.database).toBe('postgres');
    expect(client.user).toBe('prisma.ref');
  });

  it('refuses a CA together with sslmode=disable, instead of silently connecting in plain text', () => {
    expect(() =>
      pgPoolConfig({
        DATABASE_URL: POOLER_URL.replace('sslmode=verify-full', 'sslmode=disable'),
        DATABASE_CA_CERT: SUPABASE_CA,
      })
    ).toThrow(/sslmode=disable/);
  });

  it('keeps the small serverless pool', () => {
    expect(pgPoolConfig({ DATABASE_URL: LOCAL_URL })).toMatchObject({
      max: 3,
      idleTimeoutMillis: 5_000,
    });
  });
});
