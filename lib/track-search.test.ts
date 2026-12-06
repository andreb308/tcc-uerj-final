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
    const many = Array.from({ length: 8 }, (_, i) => ({ ...ovhTrack, id: i }));
    const { fetchImpl } = stubFetch({ data: many, total: 8 });

    expect(await searchTracks({ title: 'x' }, { fetchImpl })).toHaveLength(5);
    expect(await searchTracks({ title: 'x' }, { fetchImpl, limit: 7 })).toHaveLength(7);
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
