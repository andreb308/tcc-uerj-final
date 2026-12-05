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

  it('rejects an Analysis Report without an Owner', async () => {
    await expect(
      testDb.$executeRaw`
        INSERT INTO reports (id, artist, "trackTitle", "targetLanguage", "artifactData")
        VALUES ('no-owner', 'Gal Costa', 'Vapor Barato', 'ENGLISH', 'lyrics')
      `
    ).rejects.toThrow(/userId/);
  });

  it('has row-level security enabled on reports, with no policies (ADR 0007)', async () => {
    const [table] = await testDb.$queryRaw<{ rls: boolean }[]>`
      SELECT relrowsecurity AS rls FROM pg_class WHERE oid = 'public.reports'::regclass
    `;
    const policies = await testDb.$queryRaw<{ policyname: string }[]>`
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reports'
    `;

    expect(table.rls).toBe(true);
    expect(policies).toEqual([]);
  });
});
