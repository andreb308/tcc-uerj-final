import { describe, expect, it } from 'vitest';
import { searchTracks } from '@/lib/track-search';

type Answer = Response | (() => Response | Promise<Response>);

/**
 * Stands in for iTunes and lyrics.ovh: records every requested URL and answers by host.
 * `itunes` answers are used in order (the last one repeats).
 */
function stubUpstreams({ itunes = [], ovh }: { itunes?: Answer[]; ovh?: Answer }) {
  const urls: string[] = [];
  let itunesCalls = 0;
  const fetchImpl = (async (input: string | URL) => {
    const url = String(input);
    urls.push(url);
    const answer = url.startsWith('https://itunes.apple.com/')
      ? itunes[Math.min(itunesCalls++, itunes.length - 1)]
      : ovh;
    if (!answer) throw new Error(`unexpected request to ${url}`);
    return typeof answer === 'function' ? answer() : answer.clone();
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

function itunesSong(overrides: Record<string, unknown> = {}) {
  return {
    wrapperType: 'track',
    kind: 'song',
    trackId: 1440818839,
    artistId: 5468295,
    trackName: 'Harder, Better, Faster, Stronger',
    artistName: 'Daft Punk',
    artworkUrl100:
      'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/ab/cd/ef/source/100x100bb.jpg',
    ...overrides,
  };
}

function itunesAnswer(results: unknown[]) {
  return Response.json({ resultCount: results.length, results });
}

const ovhTrack = {
  id: 3135556,
  title: 'Harder, Better, Faster, Stronger',
  artist: { name: 'Daft Punk' },
  duration: 224,
  album: {
    cover_small: 'https://cdn-images.dzcdn.net/images/cover/2e018122/56x56-000000-80-0-0.jpg',
    cover_medium: 'https://cdn-images.dzcdn.net/images/cover/2e018122/250x250-000000-80-0-0.jpg',
    cover_big: 'https://cdn-images.dzcdn.net/images/cover/2e018122/500x500-000000-80-0-0.jpg',
    cover_xl: 'https://cdn-images.dzcdn.net/images/cover/2e018122/1000x1000-000000-80-0-0.jpg',
  },
};

const itunesDown = () => new Response('unavailable', { status: 503 });

const ovhDown = () => new Response('unavailable', { status: 503 });

describe('searchTracks', () => {
  it('searches lyrics.ovh (Deezer) by "artist title" first, with Deezer covers and duration', async () => {
    const { fetchImpl, urls } = stubUpstreams({
      ovh: Response.json({ data: [ovhTrack], total: 1 }),
    });

    const results = await searchTracks(
      { artist: ' Daft Punk ', title: 'Harder Bet' },
      { fetchImpl }
    );

    expect(urls).toEqual(['https://api.lyrics.ovh/suggest/daft%20punk%20Harder%20Bet']);
    expect(results).toEqual([
      {
        id: 3135556,
        title: 'Harder, Better, Faster, Stronger',
        artist: 'Daft Punk',
        fullTitle: 'Harder, Better, Faster, Stronger by Daft Punk',
        durationSeconds: 224,
        albumCover: {
          small: 'https://cdn-images.dzcdn.net/images/cover/2e018122/56x56-000000-80-0-0.jpg',
          medium: 'https://cdn-images.dzcdn.net/images/cover/2e018122/250x250-000000-80-0-0.jpg',
          big: 'https://cdn-images.dzcdn.net/images/cover/2e018122/500x500-000000-80-0-0.jpg',
          xl: 'https://cdn-images.dzcdn.net/images/cover/2e018122/1000x1000-000000-80-0-0.jpg',
        },
      },
    ]);
    expect(results[0]).not.toHaveProperty('appleTrackId');
  });

  it('returns no Tracks when lyrics.ovh answers with none, without asking iTunes', async () => {
    const { fetchImpl, urls } = stubUpstreams({ ovh: Response.json({ data: [], total: 0 }) });

    expect(await searchTracks({ title: 'zzzz' }, { fetchImpl })).toEqual([]);
    expect(urls).toHaveLength(1);
  });

  it('shows each Track once when Deezer lists several releases of it', async () => {
    const release = (id: number, title: string, artist: string) => ({
      ...ovhTrack,
      id,
      title,
      artist: { name: artist },
    });
    const { fetchImpl } = stubUpstreams({
      ovh: Response.json({
        data: [
          release(1, 'cowboy like me', 'Taylor Swift'),
          release(2, ' Cowboy  like me', 'taylor swift'),
          release(3, 'Good Ride, Cowboy', 'Nashville Nations'),
        ],
        total: 3,
      }),
    });

    const results = await searchTracks({ artist: 'taylor swift', title: 'cowboy' }, { fetchImpl });
    expect(results.map((r) => r.id)).toEqual([1, 3]);
  });

  describe('when lyrics.ovh fails, iTunes answers', () => {
    it.each([
      ['an error status', ovhDown],
      [
        'a network error',
        () => {
          throw new TypeError('fetch failed');
        },
      ],
      ['an unreadable body', () => new Response('<html>oops</html>')],
      ['a body without a Track list', () => Response.json({ error: 'busy' })],
    ])('falls back to iTunes on %s, with Apple Track IDs and durations', async (_, ovh) => {
      const { fetchImpl, urls } = stubUpstreams({
        ovh,
        itunes: [itunesAnswer([itunesSong({ trackTimeMillis: 224_493 })])],
      });

      const results = await searchTracks(
        { artist: ' Daft Punk ', title: 'Harder Better ' },
        { fetchImpl }
      );

      expect(urls[0]).toBe('https://api.lyrics.ovh/suggest/daft%20punk%20Harder%20Better');
      const url = new URL(urls[1]);
      expect(urls).toHaveLength(2);
      expect(url.origin + url.pathname).toBe('https://itunes.apple.com/search');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        term: 'Daft Punk Harder Better',
        entity: 'song',
        country: 'br',
        limit: '25',
      });
      expect(results).toEqual([
        {
          id: 1440818839,
          appleTrackId: 1440818839,
          title: 'Harder, Better, Faster, Stronger',
          artist: 'Daft Punk',
          fullTitle: 'Harder, Better, Faster, Stronger by Daft Punk',
          durationSeconds: 224,
          albumCover: {
            small:
              'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/ab/cd/ef/source/60x60bb.jpg',
            medium:
              'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/ab/cd/ef/source/250x250bb.jpg',
            big: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/ab/cd/ef/source/500x500bb.jpg',
            xl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/ab/cd/ef/source/1000x1000bb.jpg',
          },
        },
      ]);
    });

    it("lists the picked artist's catalog through iTunes Lookup when no title is typed", async () => {
      const { fetchImpl, urls } = stubUpstreams({
        ovh: ovhDown,
        itunes: [
          itunesAnswer([
            {
              wrapperType: 'artist',
              artistType: 'Artist',
              artistId: 5468295,
              artistName: 'Daft Punk',
            },
            itunesSong({ trackId: 1, trackName: 'One More Time' }),
            itunesSong({ trackId: 2, trackName: 'Get Lucky' }),
          ]),
        ],
      });

      const results = await searchTracks(
        { artist: 'Daft Punk', appleArtistId: 5468295 },
        { fetchImpl }
      );

      const url = new URL(urls[1]);
      expect(url.origin + url.pathname).toBe('https://itunes.apple.com/lookup');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        id: '5468295',
        entity: 'song',
        country: 'br',
        limit: '25',
      });
      expect(results.map((r) => [r.appleTrackId, r.title])).toEqual([
        [1, 'One More Time'],
        [2, 'Get Lucky'],
      ]);
    });

    it("keeps only the picked artist's songs when a title is typed and some match its ID", async () => {
      const { fetchImpl, urls } = stubUpstreams({
        ovh: ovhDown,
        itunes: [
          itunesAnswer([
            itunesSong({
              trackId: 10,
              artistId: 999,
              artistName: 'Cover Band',
              trackName: 'Get Lucky',
            }),
            itunesSong({ trackId: 11, trackName: 'Get Lucky' }),
            itunesSong({ trackId: 12, trackName: 'Get Lucky (Radio Edit)' }),
          ]),
        ],
      });

      const results = await searchTracks(
        { artist: 'Daft Punk', title: 'get lucky', appleArtistId: 5468295 },
        { fetchImpl }
      );

      expect(new URL(urls[1]).searchParams.get('term')).toBe('Daft Punk get lucky');
      expect(results.map((r) => r.appleTrackId)).toEqual([11, 12]);
    });

    it('keeps every song when none share the picked artist ID, so collaborations still show', async () => {
      const { fetchImpl } = stubUpstreams({
        ovh: ovhDown,
        itunes: [
          itunesAnswer([
            itunesSong({ trackId: 20, artistId: 777, artistName: 'Daft Punk & Pharrell' }),
            itunesSong({ trackId: 21, artistId: 888, artistName: 'The Weeknd feat. Daft Punk' }),
          ]),
        ],
      });

      const results = await searchTracks(
        { artist: 'Daft Punk', title: 'harder', appleArtistId: 5468295 },
        { fetchImpl }
      );

      expect(results.map((r) => r.appleTrackId)).toEqual([20, 21]);
    });

    it('shows each Track once across releases and returns at most `limit`, five by default', async () => {
      // iTunes lists the single, the album and the deluxe edition as separate Track IDs.
      const releases = [
        itunesSong({ trackId: 1, trackName: 'cowboy like me', artistName: 'Taylor Swift' }),
        itunesSong({ trackId: 2, trackName: 'Cowboy  Like Me', artistName: 'taylor swift ' }),
        itunesSong({ trackId: 3, trackName: 'cowboy like me', artistName: 'Taylor  Swift' }),
        ...Array.from({ length: 8 }, (_, i) =>
          itunesSong({ trackId: 100 + i, trackName: `T${i}` })
        ),
      ];
      const { fetchImpl } = stubUpstreams({ ovh: ovhDown, itunes: [itunesAnswer(releases)] });

      const results = await searchTracks({ title: 'cowboy' }, { fetchImpl });
      expect(results.map((r) => r.appleTrackId)).toEqual([1, 100, 101, 102, 103]);
      expect(await searchTracks({ title: 'cowboy' }, { fetchImpl, limit: 7 })).toHaveLength(7);
    });

    it('uses mzstatic covers only when iTunes has artwork', async () => {
      const { fetchImpl } = stubUpstreams({
        ovh: ovhDown,
        itunes: [itunesAnswer([itunesSong({ artworkUrl100: undefined })])],
      });

      const [track] = await searchTracks({ title: 'harder' }, { fetchImpl });
      expect(track.albumCover).toBeNull();
    });

    it('throws when iTunes fails too, after its one retry', async () => {
      const { fetchImpl, urls } = stubUpstreams({ ovh: ovhDown, itunes: [itunesDown] });

      await expect(searchTracks({ title: 'x' }, { fetchImpl })).rejects.toThrow(/itunes/i);
      expect(urls.filter((u) => u.startsWith('https://itunes.apple.com/'))).toHaveLength(2);
    });
  });

  it('does not call any source for an empty query', async () => {
    const { fetchImpl, urls } = stubUpstreams({});

    expect(await searchTracks({ artist: ' ', title: '' }, { fetchImpl })).toEqual([]);
    expect(urls).toEqual([]);
  });

  it('asks iTunes Lookup directly when only an artist ID was given, since lyrics.ovh cannot', async () => {
    const { fetchImpl, urls } = stubUpstreams({ itunes: [itunesAnswer([itunesSong()])] });

    const results = await searchTracks({ appleArtistId: 5468295 }, { fetchImpl });

    expect(urls).toHaveLength(1);
    expect(new URL(urls[0]).pathname).toBe('/lookup');
    expect(results.map((r) => r.appleTrackId)).toEqual([1440818839]);
  });

  it('cancels the lyrics.ovh request when the client aborts, without falling back to iTunes', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
      urls.push(String(input));
      // lyrics.ovh never answers on its own: only the abort settles the request.
      return new Promise<Response>((_, reject) => {
        const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
        if (init?.signal?.aborted) abort();
        init?.signal?.addEventListener('abort', abort);
      });
    }) as unknown as typeof fetch;
    const client = new AbortController();

    const pending = searchTracks({ title: 'harder' }, { fetchImpl, signal: client.signal });
    client.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(urls).toEqual(['https://api.lyrics.ovh/suggest/harder']);
  });
});
