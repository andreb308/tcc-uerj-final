import { describe, expect, it } from 'vitest';
import { searchTracks } from '@/lib/track-search';

/** A stand-in for lyrics.ovh: records the requested URL and answers with `body`. */
function stubFetch(body: unknown, status = 200) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

const ovhTrack = {
  id: 3135556,
  title: 'Harder, Better, Faster, Stronger',
  artist: { name: 'Daft Punk' },
  album: {
    cover_small: 'https://cdn-images.dzcdn.net/images/cover/2e018122/56x56-000000-80-0-0.jpg',
    cover_medium: 'https://cdn-images.dzcdn.net/images/cover/2e018122/250x250-000000-80-0-0.jpg',
    cover_big: 'https://cdn-images.dzcdn.net/images/cover/2e018122/500x500-000000-80-0-0.jpg',
    cover_xl: 'https://cdn-images.dzcdn.net/images/cover/2e018122/1000x1000-000000-80-0-0.jpg',
  },
};

describe('searchTracks', () => {
  it('asks lyrics.ovh for "artist title" and returns Tracks with Deezer album covers', async () => {
    const { fetchImpl, urls } = stubFetch({ data: [ovhTrack], total: 1 });

    const results = await searchTracks(
      { artist: ' Daft Punk ', title: 'Harder Better ' },
      { fetchImpl }
    );

    expect(urls).toEqual(['https://api.lyrics.ovh/suggest/daft%20punk%20Harder%20Better']);
    expect(results).toEqual([
      {
        id: 3135556,
        title: 'Harder, Better, Faster, Stronger',
        artist: 'Daft Punk',
        fullTitle: 'Harder, Better, Faster, Stronger by Daft Punk',
        albumCover: {
          small: 'https://cdn-images.dzcdn.net/images/cover/2e018122/56x56-000000-80-0-0.jpg',
          medium: 'https://cdn-images.dzcdn.net/images/cover/2e018122/250x250-000000-80-0-0.jpg',
          big: 'https://cdn-images.dzcdn.net/images/cover/2e018122/500x500-000000-80-0-0.jpg',
          xl: 'https://cdn-images.dzcdn.net/images/cover/2e018122/1000x1000-000000-80-0-0.jpg',
        },
      },
    ]);
  });

  it('returns at most `limit` Tracks, five by default', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...ovhTrack, id: i, title: `Track ${i}` }));
    const { fetchImpl } = stubFetch({ data: many, total: 8 });

    expect(await searchTracks({ title: 'x' }, { fetchImpl })).toHaveLength(5);
    expect(await searchTracks({ title: 'x' }, { fetchImpl, limit: 7 })).toHaveLength(7);
  });

  it('shows each Track once when the source lists several releases of it', async () => {
    // lyrics.ovh's real answer for "taylor swift cowboy": Deezer lists the deluxe album, the
    // album and a second album copy as three Track IDs for the same song.
    const release = (id: number, title: string, artist: string) => ({
      ...ovhTrack,
      id,
      title,
      artist: { name: artist },
    });
    const { fetchImpl } = stubFetch({
      data: [
        release(1199760562, 'cowboy like me', 'Taylor Swift'),
        release(1173901142, 'cowboy like me', 'Taylor Swift'),
        release(1173900982, 'cowboy like me', 'Taylor Swift'),
        release(95382772, 'Good Ride, Cowboy', 'Nashville Nations'),
        release(3368740951, 'Cowboy Like Me', 'Elisabeth Banks'),
        release(1535003492, 'cowboy like me', 'Sparrow Sleeps'),
        release(
          3950666791,
          'cowboy like me (Originally Performed by Taylor Swift) (Piano Karaoke Version)',
          'Sing2Piano'
        ),
        release(1300480242, 'Cowboy Like Me (8-Bit Taylor Swift Emulation)', '8-Bit Arcade'),
      ],
      total: 8,
    });

    const results = await searchTracks({ artist: 'taylor swift', title: 'cowboy' }, { fetchImpl });

    expect(results.map((r) => r.id)).toEqual([
      1199760562, 95382772, 3368740951, 1535003492, 3950666791,
    ]);
  });

  it('treats artist and title as the same Track regardless of case and spacing', async () => {
    const { fetchImpl } = stubFetch({
      data: [
        { ...ovhTrack, id: 1, title: 'Cowboy  Like Me', artist: { name: 'Taylor Swift ' } },
        { ...ovhTrack, id: 2, title: ' cowboy like me', artist: { name: 'taylor  swift' } },
        {
          ...ovhTrack,
          id: 3,
          title: 'cowboy like me (Remastered)',
          artist: { name: 'Taylor Swift' },
        },
      ],
      total: 3,
    });

    const results = await searchTracks({ title: 'cowboy' }, { fetchImpl });

    expect(results.map((r) => r.id)).toEqual([1, 3]);
  });

  it('does not call lyrics.ovh for an empty query', async () => {
    const { fetchImpl, urls } = stubFetch({ data: [] });

    expect(await searchTracks({ artist: ' ', title: '' }, { fetchImpl })).toEqual([]);
    expect(urls).toEqual([]);
  });

  it('throws when lyrics.ovh answers with an error status', async () => {
    const { fetchImpl } = stubFetch({ error: 'nope' }, 503);

    await expect(searchTracks({ title: 'x' }, { fetchImpl })).rejects.toThrow(/503/);
  });
});
