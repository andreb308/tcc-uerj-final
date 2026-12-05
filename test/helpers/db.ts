import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * The app's own Prisma client, connected to the throwaway test database. Use it to arrange
 * data a test needs. Assert through the app's interfaces where you can.
 */
export { prisma as testDb };

/**
 * Empties every application table (everything in `public` except Prisma's migration table),
 * so new tables added by later migrations are covered without touching this helper.
 * test/setup.ts runs it before each test.
 */
export async function resetDatabase(): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length === 0) return;
  const list = tables.map(({ tablename }) => `"public"."${tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

/**
 * Inserts an Analysis Report straight into the database, bypassing the Owner checks, for
 * arranging a test. Pass at least `userId` (the Owner); everything else has a sensible default.
 */
export async function seedReport(
  data: Pick<Prisma.ReportUncheckedCreateInput, 'userId'> &
    Partial<Prisma.ReportUncheckedCreateInput>
) {
  return prisma.report.create({
    data: {
      artist: 'Chico Buarque',
      trackTitle: 'Construção',
      targetLanguage: 'ENGLISH',
      artifactData: 'Amou daquela vez como se fosse a última',
      ...data,
    },
  });
}
