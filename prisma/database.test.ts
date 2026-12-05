import { describe, expect, inject, it } from 'vitest';
import { testDb } from '@/test/helpers';
import { runPrismaCli } from '@/test/prisma-cli';

// Facts about the migrated database itself, which the app's interfaces can't show.

describe('database', () => {
  it('has every migration applied, with none pending or failed', async () => {
    const output = await runPrismaCli(['migrate', 'status'], inject('databaseUrl'));

    expect(output).toMatch(/Database schema is up to date/);
  });

  it('matches the Prisma schema exactly once migrated (no schema change without a migration)', async () => {
    const diff = runPrismaCli(
      [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      inject('databaseUrl')
    );

    // --exit-code makes the CLI exit with 2 (and the promise reject) when there is any difference.
    await expect(diff).resolves.toMatch(/No difference detected/);
  });

  it('replays every migration on an empty shadow database, as `prisma migrate dev` does', async () => {
    const diff = runPrismaCli(
      [
        'migrate',
        'diff',
        '--from-migrations',
        'prisma/migrations',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      inject('databaseUrl'),
      { shadowDatabaseUrl: inject('shadowDatabaseUrl') }
    );

    await expect(diff).resolves.toMatch(/No difference detected/);
  });

  it('rejects an Analysis Report without an Owner', async () => {
    await expect(
      testDb.$executeRaw`
        INSERT INTO reports (id, artist, "trackTitle", "targetLanguage", "artifactData")
        VALUES ('no-owner', 'Gal Costa', 'Vapor Barato', 'ENGLISH', 'lyrics')
      `
    ).rejects.toThrow(/userId/);
  });

  // Every table in `public` is exposed through Supabase's Data API, Prisma's migration history
  // included, and the Supabase security advisor flags any of them without RLS.
  it.each(['reports', '_prisma_migrations'])(
    'has row-level security enabled on %s, with no policies (ADR 0007)',
    async (tablename) => {
      const [table] = await testDb.$queryRaw<{ rls: boolean }[]>`
        SELECT c.relrowsecurity AS rls FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = ${tablename}
      `;
      const policies = await testDb.$queryRaw<{ policyname: string }[]>`
        SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = ${tablename}
      `;

      expect(table.rls).toBe(true);
      expect(policies).toEqual([]);
    }
  );

  it('has row-level security enabled on every table in public', async () => {
    const withoutRls = await testDb.$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
    `;

    expect(withoutRls).toEqual([]);
  });
});
