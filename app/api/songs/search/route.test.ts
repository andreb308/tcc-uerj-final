import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/songs/search/route';
import { OWNER, signInAs } from '@/test/helpers';

// Stands in for lyrics.ovh (primary) and iTunes (fallback), so no test reaches them.
const fetchStub = vi.fn<typeof fetch>();
let itunes: () => Response;
let ovh: () => Response;

const itunesUrls = () =>
  fetchStub.mock.calls
    .map(([u]) => String(u))
    .filter((u) => u.startsWith('https://itunes.apple.com/'));
const ovhUrls = () =>
  fetchStub.mock.calls
    .map(([u]) => String(u))
    .filter((u) => u.startsWith('https://api.lyrics.ovh/'));

function searchTracks(query: string) {
  return GET(new NextRequest(`http://localhost/api/songs/search${query}`));
}

const helloOnItunes = () =>
  Response.json({
    resultCount: 1,
    results: [
      {
        wrapperType: 'track',
        kind: 'song',
        trackId: 1051394215,
        artistId: 262836961,
        trackName: 'Hello',
        artistName: 'Adele',
        trackTimeMillis: 295_502,
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/hello/100x100bb.jpg',
      },
    ],
  });

const helloOnOvh = () =>
  Response.json({
    total: 1,
    data: [
      {
        id: 42,
        title: 'Hello',
        artist: { name: 'Adele' },
        duration: 295,
        album: {
          cover_small: 'https://covers.test/small.jpg',
          cover_medium: 'https://covers.test/medium.jpg',
          cover_big: 'https://covers.test/big.jpg',
          cover_xl: 'https://covers.test/xl.jpg',
        },
      },
    ],
  });

const unavailable = () => new Response('unavailable', { status: 503 });

describe('GET /api/songs/search', () => {
  beforeEach(() => {
    itunes = helloOnItunes;
    ovh = helloOnOvh;
    fetchStub.mockReset();
    fetchStub.mockImplementation(async (input) =>
      String(input).startsWith('https://itunes.apple.com/') ? itunes() : ovh()
    );
    vi.stubGlobal('fetch', fetchStub);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['?q=hello&artist=adele', '?artist=adele&artistId=262836961', ''])(
    'refuses a signed-out caller with 401, without calling any source (query "%s")',
    async (query) => {
      const res = await searchTracks(query);

      expect(res.status).toBe(401);
      expect(fetchStub).not.toHaveBeenCalled();
    }
  );

  it('returns lyrics.ovh (Deezer) Tracks with their covers and duration, without asking iTunes', async () => {
    signInAs(OWNER);

    const res = await searchTracks('?q=hel&artist=adele');

    expect(res.status).toBe(200);
    expect(ovhUrls()).toEqual(['https://api.lyrics.ovh/suggest/adele%20hel']);
    expect(await res.json()).toEqual({
      results: [
        {
          id: 42,
          title: 'Hello',
          artist: 'Adele',
          fullTitle: 'Hello by Adele',
          durationSeconds: 295,
          albumCover: {
            small: 'https://covers.test/small.jpg',
            medium: 'https://covers.test/medium.jpg',
            big: 'https://covers.test/big.jpg',
            xl: 'https://covers.test/xl.jpg',
          },
        },
      ],
    });
    expect(itunesUrls()).toEqual([]);
  });

  it('answers no Tracks when lyrics.ovh found none, without asking iTunes', async () => {
    signInAs(OWNER);
    ovh = () => Response.json({ total: 0, data: [] });

    const res = await searchTracks('?q=zzzz');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [] });
    expect(itunesUrls()).toEqual([]);
  });

  describe('when lyrics.ovh fails', () => {
    beforeEach(() => {
      ovh = unavailable;
    });

    it('answers from iTunes, with Apple Track IDs, mzstatic covers and duration', async () => {
      signInAs(OWNER);

      const res = await searchTracks('?q=hello&artist=adele');

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        results: [
          {
            id: 1051394215,
            appleTrackId: 1051394215,
            title: 'Hello',
            artist: 'Adele',
            fullTitle: 'Hello by Adele',
            durationSeconds: 296,
            albumCover: {
              small: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/hello/60x60bb.jpg',
              medium: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/hello/250x250bb.jpg',
              big: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/hello/500x500bb.jpg',
              xl: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/hello/1000x1000bb.jpg',
            },
          },
        ],
      });
    });

    it("lists the picked artist's catalog when given a numeric artistId and no title", async () => {
      signInAs(OWNER);

      const res = await searchTracks('?artist=adele&artistId=262836961');

      expect(res.status).toBe(200);
      const url = new URL(itunesUrls()[0]);
      expect(url.pathname).toBe('/lookup');
      expect(url.searchParams.get('id')).toBe('262836961');
      expect((await res.json()).results).toHaveLength(1);
    });

    it('ignores a non-numeric artistId and searches by artist name', async () => {
      signInAs(OWNER);

      const res = await searchTracks('?artist=adele&artistId=b9b3-mbid');

      expect(res.status).toBe(200);
      const url = new URL(itunesUrls()[0]);
      expect(url.pathname).toBe('/search');
      expect(url.searchParams.get('term')).toBe('adele');
    });

    it('respects the ITUNES_STOREFRONT override', async () => {
      signInAs(OWNER);
      vi.stubEnv('ITUNES_STOREFRONT', 'US');
      try {
        await searchTracks('?q=hello');
      } finally {
        vi.unstubAllEnvs();
      }

      expect(new URL(itunesUrls()[0]).searchParams.get('country')).toBe('us');
    });

    it('recovers on the retry when iTunes fails only once', async () => {
      signInAs(OWNER);
      let calls = 0;
      itunes = () => (calls++ === 0 ? unavailable() : helloOnItunes());

      const res = await searchTracks('?q=hello');

      expect((await res.json()).results[0].appleTrackId).toBe(1051394215);
      expect(itunesUrls()).toHaveLength(2);
    });

    it('skips iTunes after three failed searches, and probes it again after the cooldown', async () => {
      signInAs(OWNER);
      vi.useFakeTimers({ toFake: ['Date'] });
      itunes = unavailable;

      for (let i = 0; i < 3; i++) await searchTracks('?q=hello');
      expect(itunesUrls()).toHaveLength(6);

      // Circuit open: iTunes is not asked, and with lyrics.ovh down the search fails.
      const during = await searchTracks('?q=hello');
      expect(during.status).toBe(500);
      expect(itunesUrls()).toHaveLength(6);

      // After 5 minutes, iTunes is probed again; its success closes the circuit.
      vi.advanceTimersByTime(300_000);
      itunes = helloOnItunes;
      const probe = await searchTracks('?q=hello');
      expect(itunesUrls()).toHaveLength(7);
      expect((await probe.json()).results[0].appleTrackId).toBe(1051394215);
    });

    it('answers 500 when iTunes fails too', async () => {
      signInAs(OWNER);
      itunes = unavailable;

      const res = await searchTracks('?q=hello');

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ results: [] });
    });
  });

  it('cancels the lyrics.ovh request when the client aborts, without falling back to iTunes', async () => {
    signInAs(OWNER);
    // lyrics.ovh never answers on its own: only the client's abort settles the request.
    fetchStub.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_, reject) => {
          const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
          if (init?.signal?.aborted) abort();
          init?.signal?.addEventListener('abort', abort);
        })
    );
    const client = new AbortController();

    const pending = GET(
      new NextRequest('http://localhost/api/songs/search?q=hello', { signal: client.signal })
    );
    await vi.waitFor(() => expect(ovhUrls()).toHaveLength(1));
    client.abort();
    await pending;

    expect(ovhUrls()).toHaveLength(1);
    expect(itunesUrls()).toEqual([]);
  });
});
