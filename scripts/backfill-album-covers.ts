// Fills in album covers for Analysis Reports that have none, from the same Track search used at
// Intake (lyrics.ovh, which returns Deezer album art). Covers stay hotlinked Deezer URLs.
//
//   yarn db:backfill-covers --dry-run   # print the proposed covers, write nothing
//   yarn db:backfill-covers             # write them
//
// Safe to rerun: reports that already have a cover are never changed, and reports with no
// confident artist/title match are skipped and listed. Targets DATABASE_URL.
import { backfillAlbumCovers } from '../lib/album-cover-backfill';
import { prisma } from '../lib/prisma';
import { searchTracks, type SearchTracks } from '../lib/track-search';

const SEARCH_LIMIT = 10;
const DELAY_BETWEEN_SEARCHES_MS = 300;

function describeTarget(url: string | undefined): string {
  if (!url) return '(DATABASE_URL is not set)';
  try {
    const { hostname, port, pathname } = new URL(url);
    return `${hostname}${port ? `:${port}` : ''}${pathname}`;
  } catch {
    return '(unparseable DATABASE_URL)';
  }
}

/** The Intake search, one request at a time with a pause in between, to be gentle on lyrics.ovh. */
function politeSearch(): SearchTracks {
  let last = 0;
  return async (query) => {
    const wait = last + DELAY_BETWEEN_SEARCHES_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      return await searchTracks(query, { limit: SEARCH_LIMIT });
    } finally {
      last = Date.now();
    }
  };
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--dry-run');
  if (unknown.length > 0) {
    console.error(
      `Unknown argument(s): ${unknown.join(' ')}\nUsage: backfill-album-covers [--dry-run]`
    );
    process.exit(2);
  }
  const dryRun = args.includes('--dry-run');

  console.log(`Album cover backfill${dryRun ? ' (dry run, nothing will be written)' : ''}`);
  console.log(`Database: ${describeTarget(process.env.DATABASE_URL)}\n`);

  const { matched, skipped, written } = await backfillAlbumCovers({
    db: prisma,
    searchTracks: politeSearch(),
    dryRun,
  });

  console.log(`${dryRun ? 'Proposed covers' : 'Matched'} (${matched.length}):`);
  for (const m of matched) {
    console.log(`  ${m.id}  ${m.artist} - ${m.trackTitle}`);
    console.log(`      -> ${m.matchedTrack}  ${m.albumCover.medium ?? m.albumCover.big ?? ''}`);
  }

  console.log(`\nSkipped (${skipped.length}):`);
  for (const s of skipped) {
    console.log(`  ${s.id}  ${s.artist} - ${s.trackTitle}  [${s.reason}]`);
  }

  console.log(
    `\n${matched.length + skipped.length} report(s) without a cover: ${matched.length} matched, ` +
      `${skipped.length} skipped. ${dryRun ? 'Dry run: nothing written.' : `Covers written: ${written}.`}`
  );
  if (!dryRun && written < matched.length) {
    console.log(
      `${matched.length - written} matched report(s) got a cover from elsewhere meanwhile and were left alone.`
    );
  }
}

main()
  .catch((error) => {
    console.error('Album cover backfill failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
