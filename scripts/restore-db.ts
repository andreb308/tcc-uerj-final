// Restores Analysis Reports from a backup file made by `yarn db:dump` (or the July 2026 backup).
//
//   yarn db:restore <backup.json> --owner <Clerk user ID> [--confirm-wipe]
//
// - Every restored report gets the given Owner. There is no fallback Owner.
// - If the database already has reports, it refuses unless --confirm-wipe is passed. With the
//   flag, the existing reports are deleted and replaced, in one transaction.
// - Original IDs and creation dates are kept. JSON fields are written as parsed objects.
// - Connects with DATABASE_URL (see lib/prisma.ts).
import * as fs from 'fs/promises';
import * as path from 'path';
import { parseRestoreArgs, RESTORE_USAGE, toReportRows, UsageError } from './restore-plan';

/** Where DATABASE_URL points, without credentials, so the operator can see the target. */
function describeTarget(url: string | undefined): string {
  if (!url) return '(DATABASE_URL is not set)';
  try {
    const { hostname, port, pathname } = new URL(url);
    return `${hostname}${port ? `:${port}` : ''}${pathname}`;
  } catch {
    return '(DATABASE_URL is not a valid URL)';
  }
}

async function main() {
  let args;
  try {
    args = parseRestoreArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`Error: ${error.message}\n${RESTORE_USAGE}`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const backupPath = path.resolve(process.cwd(), args.backupPath);
  const rows = toReportRows(JSON.parse(await fs.readFile(backupPath, 'utf-8')), args.ownerId);
  console.log(`Loaded ${rows.length} reports from ${backupPath}.`);
  console.log(`Target database: ${describeTarget(process.env.DATABASE_URL)}`);
  console.log(`Owner for every report: ${args.ownerId}`);

  // Imported only now, so a usage error never creates a database client.
  const { prisma } = await import('../lib/prisma');
  try {
    const { deleted, created } = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.report.count();
        if (existing > 0 && !args.confirmWipe) {
          throw new UsageError(
            `The database already has ${existing} reports. Nothing was deleted or written. ` +
              'Pass --confirm-wipe to delete them and restore the backup in their place.',
          );
        }
        const deleted = existing > 0 ? (await tx.report.deleteMany({})).count : 0;
        const created = (await tx.report.createMany({ data: rows })).count;
        return { deleted, created };
      },
      { timeout: 60_000 },
    );

    console.log(`Deleted ${deleted} existing reports. Restored ${created} reports.`);
    await printSummary(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

/** The checks to do by hand after a restore, read back from the database. */
async function printSummary(prisma: (typeof import('../lib/prisma'))['prisma']) {
  const [summary] = await prisma.$queryRaw<
    {
      reports: number;
      owners: string[];
      statuses: string[];
      report_data_types: string[];
      chat_histories: number;
      album_covers: number;
    }[]
  >`
    SELECT
      count(*)::int AS reports,
      array_agg(DISTINCT "userId") AS owners,
      array_agg(DISTINCT status::text) AS statuses,
      array_agg(DISTINCT coalesce(jsonb_typeof("reportData"), 'null')) AS report_data_types,
      count(nullif(jsonb_typeof("chatHistory"), 'null'))::int AS chat_histories,
      count(nullif(jsonb_typeof("albumCover"), 'null'))::int AS album_covers
    FROM reports`;
  console.log('Database now holds:', summary);
}

main().catch((error) => {
  console.error('Restore failed:', error instanceof UsageError ? error.message : error);
  process.exitCode = 1;
});
