// Dumps every Analysis Report to a JSON backup file that `yarn db:restore` can load.
//
//   yarn db:dump [output directory]   (default: the current directory)
//
// On Postgres, jsonb columns come back as objects and createdAt as a Date, so the file holds
// real JSON values and ISO timestamps. Connects with DATABASE_URL (see lib/prisma.ts).
import * as fs from 'fs/promises';
import * as path from 'path';
import { prisma } from '../lib/prisma';

async function main() {
  const outputDir = path.resolve(process.cwd(), process.argv[2] ?? '.');
  console.log('Starting database dump...');

  try {
    const reports = await prisma.$queryRaw<unknown[]>`SELECT * FROM reports ORDER BY "createdAt", id`;
    console.log(`Retrieved ${reports.length} records from the database.`);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filepath = path.join(outputDir, `db_backup_${timestamp}.json`);
    // 'wx' never overwrites an existing backup.
    await fs.writeFile(filepath, JSON.stringify(reports, null, 2), { encoding: 'utf-8', flag: 'wx' });

    console.log(`Success! Database dumped to: ${filepath}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('Error dumping database:', error);
  process.exitCode = 1;
});
