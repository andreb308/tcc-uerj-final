import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/songs/lyrics/route';
import { OWNER, signInAs, signOut } from '@/test/helpers';

// Stands in for the lyrics sources, so no test reaches them. The page is in Paroles.net's markup.
const fetchStub = vi.fn<typeof fetch>();
const LYRICS_PAGE = `
  <div class="song-text">
    [Verse 1]<br>
    The first invented line<br>
    The second invented line
  </div>`;

function getLyrics(query: string) {
  return GET(new NextRequest(`http://localhost/api/songs/lyrics${query}`));
}

describe('GET /api/songs/lyrics', () => {
  beforeEach(() => {
    fetchStub.mockReset();
    fetchStub.mockImplementation(async () => new Response(LYRICS_PAGE));
    vi.stubGlobal('fetch', fetchStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['?artist=Adele&title=Refused&providers=parolesnet', ''])(
    'refuses a signed-out caller with 401, without calling any lyrics source (query "%s")',
    async (query) => {
      const res = await getLyrics(query);

      expect(res.status).toBe(401);
      expect(fetchStub).not.toHaveBeenCalled();
    }
  );

  it('returns numbered lyrics to a signed-in user', async () => {
    signInAs(OWNER);

    const res = await getLyrics('?artist=Adele&title=Hello&providers=parolesnet');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      lyrics: [
        { number: '01', text: '', annotation: '[Verse 1]' },
        { number: '02', text: 'The first invented line' },
        { number: '03', text: 'The second invented line' },
      ],
      title: 'Hello',
      artist: 'Adele',
      fullTitle: 'Adele - Hello',
    });
  });

  it('refuses a signed-out caller even when the lyrics are already cached', async () => {
    const query = '?artist=Adele&title=Cached&providers=parolesnet';
    signInAs(OWNER);
    expect((await getLyrics(query)).status).toBe(200);
    signOut();

    expect((await getLyrics(query)).status).toBe(401);
  });

  describe('when no source returns lyrics', () => {
    const ALL_SCRAPED = '?providers=genius,azlyrics,parolesnet,lyricsmania,letras';
    // A followed redirect arrives as the page it led to.
    const redirectedHome = () =>
      Object.defineProperty(new Response('home'), 'redirected', { value: true });

    it('answers 404 when most sources searched and found no such song', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async (input) => {
        const url = String(input);
        // Searches that answered "no match": Genius's API and Letras's index.
        if (url.includes('genius.com/api')) return Response.json({ response: { sections: [] } });
        if (url.includes('solr.sscdn.co')) return new Response('cb({"response":{"docs":[]}})');
        // A song page that only says it has no lyrics.
        if (url.includes('paroles.net'))
          return new Response('<div class="song-text">Paroles introuvables</div>');
        return new Response('Not Found', { status: 404 });
      });

      const res = await getLyrics(`${ALL_SCRAPED}&artist=Nobody&title=Unknown`);

      expect(res.status).toBe(404);
    });

    // A source that builds the song's address from the artist and title only guessed it: a
    // missing page there says the guess was wrong, not that the song has no lyrics.
    it('answers 500, so the user can retry, when only guessed song pages were missing', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('genius.com')) return new Response('Forbidden', { status: 403 });
        if (url.includes('solr.sscdn.co')) return new Response('Unavailable', { status: 503 });
        if (url.includes('paroles.net')) return redirectedHome();
        if (url.includes('letras.mus.br')) return new Response('Gone', { status: 410 });
        return new Response('Not Found', { status: 404 });
      });

      const res = await getLyrics(`${ALL_SCRAPED}&artist=Beyoncé&title=Halo`);

      expect(res.status).toBe(500);
    });

    it('answers 500 when the sources could not be asked', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async () => {
        throw new TypeError('fetch failed');
      });

      const res = await getLyrics('?artist=Adele&title=Offline&providers=azlyrics,parolesnet');

      expect(res.status).toBe(500);
    });

    it('answers 500 when as many sources failed as said the lyrics do not exist', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('solr.sscdn.co')) return new Response('cb({"response":{"docs":[]}})');
        if (url.includes('letras.mus.br')) return new Response('Not Found', { status: 404 });
        return new Response('Too many requests', { status: 429 });
      });

      const res = await getLyrics('?artist=Adele&title=Throttled&providers=letras,parolesnet');

      expect(res.status).toBe(500);
    });
  });
});
