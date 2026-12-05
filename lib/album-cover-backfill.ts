import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import type { SearchTracks, TrackSearchResult } from '@/lib/track-search';

export interface BackfillMatch {
  id: string;
  artist: string;
  trackTitle: string;
  matchedTrack: string;
  albumCover: NonNullable<TrackSearchResult['albumCover']>;
}

export interface BackfillSkip {
  id: string;
  artist: string;
  trackTitle: string;
  reason: string;
}

export interface BackfillResult {
  matched: BackfillMatch[];
  skipped: BackfillSkip[];
  written: number;
}

/**
 * Folds away differences that don't change which Track is meant: letter case, accents,
 * typographic quotes, punctuation and spacing. Letters and digits of every script are kept.
 */
function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function sameName(a: string, b: string): boolean {
  const na = normalize(a);
  return na !== '' && na === normalize(b);
}

/**
 * The first candidate whose artist and title both match the report's, and that has a cover.
 * Anything looser could put the wrong cover on a report, so no match means no cover.
 */
function findConfidentMatch(
  report: { artist: string; trackTitle: string },
  candidates: TrackSearchResult[]
): TrackSearchResult | null {
  return (
    candidates.find(
      (c) =>
        c.albumCover && sameName(c.artist, report.artist) && sameName(c.title, report.trackTitle)
    ) ?? null
  );
}

/** A report has no cover when the column is SQL NULL or holds a JSON `null`. */
const noCover = {
  OR: [{ albumCover: { equals: Prisma.DbNull } }, { albumCover: { equals: Prisma.JsonNull } }],
} satisfies Prisma.ReportWhereInput;

/**
 * Looks up a cover for every Analysis Report that has none, through the Intake Track search, and
 * (unless `dryRun`) stores it. Reports with a cover are never read or changed; reports with no
 * confident match, or whose search failed, are returned in `skipped`. Safe to rerun.
 */
export async function backfillAlbumCovers({
  db,
  searchTracks,
  dryRun,
}: {
  db: PrismaClient;
  searchTracks: SearchTracks;
  dryRun: boolean;
}): Promise<BackfillResult> {
  const reports = await db.report.findMany({
    where: noCover,
    orderBy: { createdAt: 'asc' },
    select: { id: true, artist: true, trackTitle: true },
  });

  // Reports about the same Track share one search (failures included).
  const searches = new Map<string, Promise<TrackSearchResult[]>>();
  const search = (artist: string, title: string) => {
    const key = `${normalize(artist)}\u0000${normalize(title)}`;
    if (!searches.has(key)) searches.set(key, searchTracks({ artist, title }));
    return searches.get(key)!;
  };

  const matched: BackfillMatch[] = [];
  const skipped: BackfillSkip[] = [];
  for (const report of reports) {
    let candidates: TrackSearchResult[];
    try {
      candidates = await search(report.artist, report.trackTitle);
    } catch (error) {
      skipped.push({ ...report, reason: `search failed: ${(error as Error).message}` });
      continue;
    }
    const match = findConfidentMatch(report, candidates);
    if (match?.albumCover) {
      matched.push({ ...report, matchedTrack: match.fullTitle, albumCover: match.albumCover });
    } else {
      skipped.push({ ...report, reason: 'no confident artist/title match' });
    }
  }

  let written = 0;
  if (!dryRun) {
    for (const match of matched) {
      // Only if the report still has no cover, so a cover saved meanwhile is never overwritten.
      const { count } = await db.report.updateMany({
        where: { id: match.id, ...noCover },
        data: { albumCover: match.albumCover },
      });
      written += count;
    }
  }

  return { matched, skipped, written };
}
