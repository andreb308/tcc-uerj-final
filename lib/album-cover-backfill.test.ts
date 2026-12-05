import { describe, expect, it } from 'vitest';
import { Prisma } from '@/generated/prisma/client';
import { backfillAlbumCovers } from '@/lib/album-cover-backfill';
import type { SearchTracks, TrackQuery, TrackSearchResult } from '@/lib/track-search';
import { OWNER, seedReport, testDb } from '@/test/helpers';

const deezerCover = (hash: string) => ({
  small: `http://cdn-images.dzcdn.net/images/cover/${hash}/56x56-000000-80-0-0.jpg`,
  medium: `http://cdn-images.dzcdn.net/images/cover/${hash}/250x250-000000-80-0-0.jpg`,
  big: `http://cdn-images.dzcdn.net/images/cover/${hash}/500x500-000000-80-0-0.jpg`,
  xl: `http://cdn-images.dzcdn.net/images/cover/${hash}/1000x1000-000000-80-0-0.jpg`,
});

const track = (artist: string, title: string, hash = 'abc123'): TrackSearchResult => ({
  id: Math.floor(Math.random() * 1e9),
  title,
  artist,
  fullTitle: `${title} by ${artist}`,
  albumCover: deezerCover(hash),
});

/** A stand-in for the Intake search source: answers from a fixed catalogue, no network. */
function stubSearch(catalogue: TrackSearchResult[]): SearchTracks & { calls: TrackQuery[] } {
  const calls: TrackQuery[] = [];
  const search = async (query: TrackQuery) => {
    calls.push(query);
    return catalogue;
  };
  return Object.assign(search, { calls });
}

const albumCoverOf = async (id: string) =>
  (await testDb.report.findUniqueOrThrow({ where: { id } })).albumCover;

describe('backfillAlbumCovers', () => {
  it('in a dry run, proposes a cover for a report that has none and writes nothing', async () => {
    const report = await seedReport({
      userId: OWNER,
      artist: 'Chico Buarque',
      trackTitle: 'Construção',
    });
    const search = stubSearch([track('Chico Buarque', 'Construção', 'c0n57')]);

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: true });

    expect(result.matched).toEqual([
      expect.objectContaining({ id: report.id, albumCover: deezerCover('c0n57') }),
    ]);
    expect(result.written).toBe(0);
    expect(await albumCoverOf(report.id)).toBeNull();
  });

  it('fills in the matched cover, stored as a JSON object in the shape Intake stores', async () => {
    const report = await seedReport({
      userId: OWNER,
      artist: 'Chico Buarque',
      trackTitle: 'Construção',
    });
    const search = stubSearch([track('Chico Buarque', 'Construção', 'c0n57')]);

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result.written).toBe(1);
    expect(await albumCoverOf(report.id)).toEqual(deezerCover('c0n57'));
    const [{ type }] = await testDb.$queryRaw<{ type: string }[]>`
      SELECT jsonb_typeof("albumCover") AS type FROM reports WHERE id = ${report.id}`;
    expect(type).toBe('object');
  });

  it('never changes a report that already has a cover', async () => {
    const existing = deezerCover('0r1g1n4l');
    const report = await seedReport({
      userId: OWNER,
      artist: 'Chico Buarque',
      trackTitle: 'Construção',
      albumCover: existing,
    });
    const search = stubSearch([track('Chico Buarque', 'Construção', 'n3w')]);

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result).toMatchObject({ matched: [], written: 0 });
    expect(search.calls).toEqual([]);
    expect(await albumCoverOf(report.id)).toEqual(existing);
  });

  it('skips and lists a report whose search results are not a confident artist/title match', async () => {
    const report = await seedReport({ userId: OWNER, artist: 'Витас', trackTitle: '7 элемент' });
    const search = stubSearch([
      track('Vitas', 'The 7th Element'),
      track('Витас', 'Опера №2'),
      track('Some Cover Band', '7 элемент'),
    ]);

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result.matched).toEqual([]);
    expect(result.skipped).toEqual([
      expect.objectContaining({ id: report.id, artist: 'Витас', trackTitle: '7 элемент' }),
    ]);
    expect(result.written).toBe(0);
    expect(await albumCoverOf(report.id)).toBeNull();
  });

  it('takes the first candidate that matches both artist and title, not just the top result', async () => {
    const report = await seedReport({
      userId: OWNER,
      artist: 'Nena',
      trackTitle: '99 Luftballons',
    });
    const search = stubSearch([
      track('Goldfinger', '99 Red Balloons', 'g01d'),
      track('Nena', '99 Luftballons', 'n3n4'),
      track('Nena', '99 Luftballons', 'l473r'),
    ]);

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result.skipped).toEqual([]);
    expect(await albumCoverOf(report.id)).toEqual(deezerCover('n3n4'));
  });

  it.each([
    ['letter case', ['LNGSHOT', 'Moonwalkin'], ['Lngshot', 'moonwalkin']],
    ['typographic apostrophes', ['LNGSHOT', 'Moonwalkin’'], ['LNGSHOT', "Moonwalkin'"]],
    ['accents', ['Maneskin', 'SUPERMODEL'], ['Måneskin', 'SUPERMODEL']],
    [
      'punctuation and spacing',
      ['Arctic Monkeys', 'Do I Wanna Know?'],
      ['Arctic  Monkeys', 'Do I Wanna Know'],
    ],
    [
      'non-Latin scripts',
      ['Orange Caramel', '까탈레나 (Catallena)'],
      ['Orange Caramel', '까탈레나 (Catallena)'],
    ],
  ])(
    'treats a difference in %s as a match',
    async (_, [artist, trackTitle], [candArtist, candTitle]) => {
      const report = await seedReport({ userId: OWNER, artist, trackTitle });
      const search = stubSearch([track(candArtist, candTitle, 'm47ch')]);

      await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

      expect(await albumCoverOf(report.id)).toEqual(deezerCover('m47ch'));
    }
  );

  it('changes nothing when run a second time', async () => {
    const matchable = await seedReport({
      userId: OWNER,
      artist: 'Nena',
      trackTitle: '99 Luftballons',
    });
    const unmatchable = await seedReport({
      userId: OWNER,
      artist: 'Витас',
      trackTitle: '7 элемент',
    });
    const search = stubSearch([track('Nena', '99 Luftballons', 'n3n4')]);
    await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });
    const before = await testDb.report.findMany({ orderBy: { id: 'asc' } });

    const second = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(second.matched).toEqual([]);
    expect(second.written).toBe(0);
    expect(second.skipped.map((s) => s.id)).toEqual([unmatchable.id]);
    expect(await testDb.report.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
    expect(await albumCoverOf(matchable.id)).toEqual(deezerCover('n3n4'));
  });

  it('treats a stored JSON null like a missing cover', async () => {
    const report = await seedReport({
      userId: OWNER,
      artist: 'Nena',
      trackTitle: '99 Luftballons',
      albumCover: Prisma.JsonNull,
    });
    const search = stubSearch([track('Nena', '99 Luftballons', 'n3n4')]);

    await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(await albumCoverOf(report.id)).toEqual(deezerCover('n3n4'));
  });

  it('does not overwrite a cover that was saved while the search was running', async () => {
    const report = await seedReport({
      userId: OWNER,
      artist: 'Nena',
      trackTitle: '99 Luftballons',
    });
    const savedMeanwhile = deezerCover('s4v3d');
    const search: SearchTracks = async () => {
      await testDb.report.update({
        where: { id: report.id },
        data: { albumCover: savedMeanwhile },
      });
      return [track('Nena', '99 Luftballons', 'n3n4')];
    };

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result.written).toBe(0);
    expect(await albumCoverOf(report.id)).toEqual(savedMeanwhile);
  });

  it('skips and lists a report whose search fails, and carries on with the rest', async () => {
    const failing = await seedReport({ userId: OWNER, artist: 'Pink Floyd', trackTitle: 'Time' });
    const fine = await seedReport({ userId: OWNER, artist: 'Nena', trackTitle: '99 Luftballons' });
    const search: SearchTracks = async ({ artist }) => {
      if (artist === 'Pink Floyd') throw new Error('lyrics.ovh API responded with 503');
      return [track('Nena', '99 Luftballons', 'n3n4')];
    };

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result.skipped).toEqual([
      expect.objectContaining({ id: failing.id, reason: expect.stringContaining('503') }),
    ]);
    expect(await albumCoverOf(fine.id)).toEqual(deezerCover('n3n4'));
  });

  it('searches once for reports about the same Track', async () => {
    await seedReport({ userId: OWNER, artist: 'Justin Bieber', trackTitle: 'DAISIES' });
    await seedReport({ userId: OWNER, artist: 'Justin Bieber', trackTitle: 'DAISIES' });
    const search = stubSearch([track('Justin Bieber', 'DAISIES', 'd41s')]);

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result.written).toBe(2);
    expect(search.calls).toHaveLength(1);
  });

  it('does not match on titles that are nothing but punctuation or symbols', async () => {
    const report = await seedReport({ userId: OWNER, artist: 'Prince', trackTitle: '♥' });
    const search = stubSearch([track('Prince', '★')]);

    const result = await backfillAlbumCovers({ db: testDb, searchTracks: search, dryRun: false });

    expect(result.skipped).toHaveLength(1);
    expect(await albumCoverOf(report.id)).toBeNull();
  });
});
