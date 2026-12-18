import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/artists/search/route';
import { OWNER, signInAs } from '@/test/helpers';

// Stands in for both upstreams (iTunes Search and MusicBrainz), so no test reaches either.
const fetchStub = vi.fn<typeof fetch>();

type Handler = (url: URL) => Response | Promise<Response>;
let itunes: Handler;
let musicBrainz: Handler;

function itunesArtists(...artists: Array<{ artistId: number; artistName: string }>) {
  return Response.json({
    resultCount: artists.length,
    results: artists.map((a) => ({ wrapperType: 'artist', artistType: 'Artist', ...a })),
  });
}

const MUSICBRAINZ_ADELE = () =>
  Response.json({
    artists: [
      { id: 'mb-1', name: 'Adele', score: 100 },
      { id: 'mb-2', name: 'ADELE', score: 80 },
      { id: 'mb-3', name: 'Adele Givens', score: 60 },
    ],
  });

const serverError = () => new Response('boom', { status: 503 });

function upstreamCalls(host: string) {
  return fetchStub.mock.calls
    .map(([input]) => new URL(String(input)))
    .filter((url) => url.host === host);
}
const itunesCalls = () => upstreamCalls('itunes.apple.com');
const musicBrainzCalls = () => upstreamCalls('musicbrainz.org');

function searchArtists(query: string) {
  return GET(new NextRequest(`http://localhost/api/artists/search${query}`));
}

describe('GET /api/artists/search', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    itunes = () => itunesArtists({ artistId: 262836961, artistName: 'Adele' });
    musicBrainz = MUSICBRAINZ_ADELE;
    fetchStub.mockReset();
    fetchStub.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.host === 'itunes.apple.com') return itunes(url);
      if (url.host === 'musicbrainz.org') return musicBrainz(url);
      throw new Error(`Unexpected fetch to ${url}`);
    });
    vi.stubGlobal('fetch', fetchStub);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(['?q=adele', ''])(
    'refuses a signed-out caller with 401, without calling any upstream (query "%s")',
    async (query) => {
      const res = await searchArtists(query);

      expect(res.status).toBe(401);
      expect(fetchStub).not.toHaveBeenCalled();
    }
  );

  it('returns no results for an empty query, without calling any upstream', async () => {
    signInAs(OWNER);

    const res = await searchArtists('?q=%20%20');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [] });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('searches iTunes artists in the br storefront and returns them with appleArtistId', async () => {
    signInAs(OWNER);

    const res = await searchArtists('?q=adele');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [{ id: '262836961', name: 'Adele', appleArtistId: 262836961 }],
    });
    const [call] = itunesCalls();
    expect(call.pathname).toBe('/search');
    expect(call.searchParams.get('term')).toBe('adele');
    expect(call.searchParams.get('entity')).toBe('musicArtist');
    expect(call.searchParams.get('country')).toBe('br');
    expect(musicBrainzCalls()).toHaveLength(0);
  });

  it('uses the ITUNES_STOREFRONT override as the iTunes country', async () => {
    vi.stubEnv('ITUNES_STOREFRONT', 'US');
    signInAs(OWNER);

    await searchArtists('?q=adele');

    expect(itunesCalls()[0].searchParams.get('country')).toBe('us');
  });

  it('drops repeated names (case-insensitive) and returns at most 5 artists', async () => {
    itunes = () =>
      itunesArtists(
        { artistId: 1, artistName: 'Adele' },
        { artistId: 2, artistName: 'ADELE' },
        { artistId: 3, artistName: 'Adele Givens' },
        { artistId: 4, artistName: 'Adele & Friends' },
        { artistId: 5, artistName: 'Adele Harley' },
        { artistId: 6, artistName: 'Adele Anderson' },
        { artistId: 7, artistName: 'Adele Silva' }
      );
    signInAs(OWNER);

    const res = await searchArtists('?q=adele');

    expect(await res.json()).toEqual({
      results: [
        { id: '1', name: 'Adele', appleArtistId: 1 },
        { id: '3', name: 'Adele Givens', appleArtistId: 3 },
        { id: '4', name: 'Adele & Friends', appleArtistId: 4 },
        { id: '5', name: 'Adele Harley', appleArtistId: 5 },
        { id: '6', name: 'Adele Anderson', appleArtistId: 6 },
      ],
    });
  });

  it('returns no results when iTunes answers with no artists, without calling MusicBrainz', async () => {
    itunes = () => itunesArtists();
    signInAs(OWNER);

    const res = await searchArtists('?q=zzzzzz');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [] });
    expect(musicBrainzCalls()).toHaveLength(0);
  });

  it('retries a transient iTunes failure once and serves the retry', async () => {
    let attempts = 0;
    itunes = () =>
      ++attempts === 1 ? serverError() : itunesArtists({ artistId: 262836961, artistName: 'Adele' });
    signInAs(OWNER);

    const res = await searchArtists('?q=adele');

    expect(await res.json()).toEqual({
      results: [{ id: '262836961', name: 'Adele', appleArtistId: 262836961 }],
    });
    expect(itunesCalls()).toHaveLength(2);
    expect(musicBrainzCalls()).toHaveLength(0);
  });

  it('falls back to MusicBrainz, without appleArtistId, when iTunes fails after its retry', async () => {
    itunes = serverError;
    signInAs(OWNER);

    const res = await searchArtists('?q=adele');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [
        { id: 'mb-1', name: 'Adele' },
        { id: 'mb-3', name: 'Adele Givens' },
      ],
    });
    expect(itunesCalls()).toHaveLength(2);
    expect(musicBrainzCalls()[0].searchParams.get('query')).toBe('adele');
  });

  it('skips iTunes after three failed requests, then probes it again after the 5-minute cooldown', async () => {
    // Only the clock is faked: the per-attempt timeout timers stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    itunes = serverError;
    signInAs(OWNER);

    for (let request = 0; request < 3; request++) {
      await searchArtists('?q=adele');
    }
    expect(itunesCalls()).toHaveLength(6);

    const whileOpen = await searchArtists('?q=adele');
    expect(itunesCalls()).toHaveLength(6);
    expect(musicBrainzCalls()).toHaveLength(4);
    expect(await whileOpen.json()).toEqual({
      results: [
        { id: 'mb-1', name: 'Adele' },
        { id: 'mb-3', name: 'Adele Givens' },
      ],
    });

    vi.advanceTimersByTime(5 * 60_000);
    itunes = () => itunesArtists({ artistId: 262836961, artistName: 'Adele' });

    const probe = await searchArtists('?q=adele');
    expect(await probe.json()).toEqual({
      results: [{ id: '262836961', name: 'Adele', appleArtistId: 262836961 }],
    });
    expect(itunesCalls()).toHaveLength(7);

    // The probe closed the circuit: iTunes keeps serving.
    await searchArtists('?q=adele');
    expect(itunesCalls()).toHaveLength(8);
    expect(musicBrainzCalls()).toHaveLength(4);
  });

  it('returns 500 when both iTunes and MusicBrainz fail', async () => {
    itunes = serverError;
    musicBrainz = serverError;
    signInAs(OWNER);

    const res = await searchArtists('?q=adele');

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ results: [] });
  });
});
