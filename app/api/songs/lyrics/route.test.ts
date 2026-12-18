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

  describe('retrying with the primary artist alone', () => {
    async function artistsAsked(artist: string) {
      signInAs(OWNER);
      fetchStub.mockImplementation(async () => new Response('not found', { status: 404 }));
      await getLyrics(`?artist=${encodeURIComponent(artist)}&title=Split&providers=lrclib`);
      return new Set(
        fetchStub.mock.calls.map(([input]) =>
          new URL(String(input)).searchParams.get('artist_name')
        )
      );
    }

    it('splits a featured credit off at a whole "feat." word', async () => {
      expect(await artistsAsked('Daft Punk feat. Pharrell Williams')).toEqual(
        new Set(['Daft Punk feat. Pharrell Williams', 'Daft Punk'])
      );
    });

    it('does not split a name that only contains "ft", like Taylor Swift', async () => {
      expect(await artistsAsked('Taylor Swift')).toEqual(new Set(['Taylor Swift']));
    });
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

  describe('by Apple Track id (Paxsenix first)', () => {
    const PAXSENIX = 'https://lyrics.paxsenix.org/apple-music/lyrics';
    const APPLE_PLAIN =
      '[Intro]\nAn invented opening line\n\n[Verse]\nAn invented verse line\n\n[Chorus]\nAn invented chorus line';

    it('answers from Paxsenix with its section headers, without asking any other source', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async (input) =>
        String(input).startsWith(PAXSENIX)
          ? Response.json({ plain: APPLE_PLAIN, lrc: '[00:01.00]ignored' })
          : new Response(LYRICS_PAGE)
      );

      const res = await getLyrics('?artist=Adele&title=Easy&appleTrackId=1739080348');

      expect(res.status).toBe(200);
      expect((await res.json()).lyrics).toEqual([
        { number: '01', text: '', annotation: '[Intro]' },
        { number: '02', text: 'An invented opening line' },
        { number: '03', text: '', annotation: '[Verse]' },
        { number: '04', text: 'An invented verse line' },
        { number: '05', text: '', annotation: '[Chorus]' },
        { number: '06', text: 'An invented chorus line' },
      ]);
      expect(fetchStub.mock.calls.map(([url]) => String(url))).toEqual([
        `${PAXSENIX}?id=1739080348`,
      ]);
    });

    const LRCLIB_GET = 'https://lrclib.net/api/get?';
    const LRCLIB_SEARCH = 'https://lrclib.net/api/search?';
    const FALLBACK_LYRICS = Response.json({
      plainLyrics: 'An invented fallback line\nAnother invented fallback line',
    });
    const paxsenixCalls = () =>
      fetchStub.mock.calls.filter(([url]) => String(url).startsWith(PAXSENIX)).length;
    const lrclibCalls = () =>
      fetchStub.mock.calls.filter(([url]) => String(url).startsWith(LRCLIB_GET)).length;

    /** Paxsenix answers with `paxsenix`; LRCLIB has lyrics unless `fallbackFinds` is false. */
    function stubUpstreams(paxsenix: () => Response, { fallbackFinds = true } = {}) {
      fetchStub.mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith(PAXSENIX)) return paxsenix();
        if (url.startsWith(LRCLIB_GET))
          return fallbackFinds ? FALLBACK_LYRICS.clone() : new Response('{}', { status: 404 });
        if (url.startsWith(LRCLIB_SEARCH)) return Response.json([]);
        return new Response('Not Found', { status: 404 });
      });
    }
    const appleLyrics = () => Response.json({ plain: APPLE_PLAIN });
    const notOnApple = () => Response.json({ message: 'Not found' }, { status: 404 });
    const instrumental = () => Response.json({ plain: '   ', lrc: '' });
    const paxsenixDown = () => new Response('Bad Gateway', { status: 502 });
    // What Paxsenix answers, persistently, for some Tracks.
    const paxsenixBusy = () =>
      Response.json({ message: 'Lyrics service busy; retry later' }, { status: 503 });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    });

    it('asks the Apple lyrics proxy set in APPLE_LYRICS_BASE_URL', async () => {
      signInAs(OWNER);
      vi.stubEnv('APPLE_LYRICS_BASE_URL', 'https://proxy.test/');
      stubUpstreams(appleLyrics);

      const res = await getLyrics('?artist=Adele&title=Proxied&appleTrackId=42');

      expect(res.status).toBe(200);
      expect(String(fetchStub.mock.calls[0][0])).toBe(
        'https://proxy.test/apple-music/lyrics?id=42'
      );
    });

    it('caches lyrics per Apple Track id', async () => {
      signInAs(OWNER);
      stubUpstreams(appleLyrics);

      expect((await getLyrics('?artist=Adele&title=Twice&appleTrackId=501')).status).toBe(200);
      expect((await getLyrics('?artist=Adele&title=Twice&appleTrackId=501')).status).toBe(200);
      expect(paxsenixCalls()).toBe(1);

      expect((await getLyrics('?artist=Adele&title=Twice&appleTrackId=502')).status).toBe(200);
      expect(String(fetchStub.mock.calls.at(-1)?.[0])).toBe(`${PAXSENIX}?id=502`);
    });

    it('caches lyrics per Apple Track id even when ?providers= leaves Apple out', async () => {
      signInAs(OWNER);
      stubUpstreams(appleLyrics);
      const query = '?artist=Adele&title=Releases&providers=lrclib&appleTrackId=';

      expect((await getLyrics(`${query}511`)).status).toBe(200);
      expect((await getLyrics(`${query}511`)).status).toBe(200);
      expect(lrclibCalls()).toBe(1);

      expect((await getLyrics(`${query}512`)).status).toBe(200);
      expect(lrclibCalls()).toBe(2);
      expect(paxsenixCalls()).toBe(0);
    });

    it.each([
      ['has no such Track (404)', notOnApple, 61],
      ['has no plain lyrics', instrumental, 62],
    ])(
      'falls back to LRCLIB and the other sources at once when Paxsenix %s, without counting a strike',
      async (_, answer, idPrefix) => {
        signInAs(OWNER);
        stubUpstreams(answer);

        for (const n of [1, 2, 3, 4]) {
          const res = await getLyrics(
            `?artist=Adele&title=Missing ${idPrefix}${n}&appleTrackId=${idPrefix}${n}`
          );
          expect(res.status).toBe(200);
          expect((await res.json()).lyrics[0].text).toBe('An invented fallback line');
        }

        // One Paxsenix call per request (no retry), and the circuit never opened.
        expect(paxsenixCalls()).toBe(4);
        expect(lrclibCalls()).toBe(4);
      }
    );

    it('retries Paxsenix once when it is down, then falls back silently', async () => {
      signInAs(OWNER);
      stubUpstreams(paxsenixDown);

      const res = await getLyrics('?artist=Adele&title=Outage&appleTrackId=701');

      expect(res.status).toBe(200);
      expect((await res.json()).lyrics[0].text).toBe('An invented fallback line');
      expect(paxsenixCalls()).toBe(2);
    });

    it('falls back at once, without a retry, when Paxsenix answers 503 "busy"', async () => {
      signInAs(OWNER);
      stubUpstreams(paxsenixBusy);

      const res = await getLyrics('?artist=Adele&title=Busy&appleTrackId=702');

      expect(res.status).toBe(200);
      expect((await res.json()).lyrics[0].text).toBe('An invented fallback line');
      expect(paxsenixCalls()).toBe(1);
    });

    it('answers 500, so the user can retry, when Paxsenix was busy and the others found none', async () => {
      signInAs(OWNER);
      stubUpstreams(paxsenixBusy, { fallbackFinds: false });

      const res = await getLyrics(
        '?artist=Nobody&title=Nothing&providers=apple,lrclib&appleTrackId=703'
      );

      expect(res.status).toBe(500);
    });

    it('skips Paxsenix for 5 minutes after it fails 3 requests in a row, then tries it again', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      signInAs(OWNER);
      stubUpstreams(paxsenixDown);
      for (const n of [1, 2, 3]) {
        expect((await getLyrics(`?artist=Adele&title=Down ${n}&appleTrackId=80${n}`)).status).toBe(
          200
        );
      }
      expect(paxsenixCalls()).toBe(6);

      const skipped = await getLyrics('?artist=Adele&title=Down 4&appleTrackId=804');
      expect(skipped.status).toBe(200);
      expect(paxsenixCalls()).toBe(6);

      vi.setSystemTime(Date.now() + 5 * 60_000);
      stubUpstreams(appleLyrics);
      const probed = await getLyrics('?artist=Adele&title=Back&appleTrackId=805');
      expect(probed.status).toBe(200);
      expect((await probed.json()).lyrics[0].annotation).toBe('[Intro]');
      expect(paxsenixCalls()).toBe(7);
    });

    it('never asks Paxsenix when no Apple Track id is given or found', async () => {
      signInAs(OWNER);
      stubUpstreams(appleLyrics);

      const res = await getLyrics('?artist=Adele&title=No Id');

      expect(res.status).toBe(200);
      expect((await res.json()).lyrics[0].text).toBe('An invented fallback line');
      expect(paxsenixCalls()).toBe(0);
    });

    it('cancels the Paxsenix request when the client aborts, without retrying or falling back', async () => {
      signInAs(OWNER);
      // Paxsenix never answers on its own: only the client's abort settles the request.
      fetchStub.mockImplementation(
        (_input, init) =>
          new Promise<Response>((_, reject) => {
            const abort = () =>
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            if (init?.signal?.aborted) abort();
            init?.signal?.addEventListener('abort', abort);
          })
      );
      const client = new AbortController();

      const pending = GET(
        new NextRequest(
          'http://localhost/api/songs/lyrics?artist=Adele&title=Gone&appleTrackId=601',
          { signal: client.signal }
        )
      );
      await vi.waitFor(() => expect(paxsenixCalls()).toBe(1));
      client.abort();
      await pending;

      expect(fetchStub.mock.calls.map(([url]) => String(url))).toEqual([`${PAXSENIX}?id=601`]);
    });

    describe('when no source returns lyrics', () => {
      it.each([
        ['Paxsenix has no such Track', '&appleTrackId=901', notOnApple],
        ['Paxsenix has no plain lyrics', '&appleTrackId=902', instrumental],
        ['there is no Apple Track id', '', appleLyrics],
      ])('answers 404 when %s and the other sources found none', async (_, idParam, answer) => {
        signInAs(OWNER);
        stubUpstreams(answer, { fallbackFinds: false });

        const res = await getLyrics(
          `?artist=Nobody&title=Nothing&providers=apple,lrclib${idParam}`
        );

        expect(res.status).toBe(404);
      });

      it('answers 500, so the user can retry, when Paxsenix was down and the others found none', async () => {
        signInAs(OWNER);
        stubUpstreams(paxsenixDown, { fallbackFinds: false });

        const res = await getLyrics(
          '?artist=Nobody&title=Nothing&providers=apple,lrclib&appleTrackId=903'
        );

        expect(res.status).toBe(500);
      });

      it('answers 500 while the Paxsenix circuit is open and the others found none', async () => {
        signInAs(OWNER);
        stubUpstreams(paxsenixDown);
        for (const n of [1, 2, 3]) {
          await getLyrics(`?artist=Adele&title=Open ${n}&appleTrackId=91${n}`);
        }
        stubUpstreams(appleLyrics, { fallbackFinds: false });

        const res = await getLyrics(
          '?artist=Nobody&title=Nothing&providers=apple,lrclib&appleTrackId=914'
        );

        expect(res.status).toBe(500);
        expect(paxsenixCalls()).toBe(6);
      });
    });
  });

  // Track search answers from Deezer first, whose Tracks carry no Apple id: the route finds it with
  // one iTunes Search, matching title, artist and (when given) duration (ADR 0008 amendment).
  describe('resolving the Apple Track id when none is given', () => {
    const PAXSENIX = 'https://lyrics.paxsenix.org/apple-music/lyrics';
    const ITUNES_SEARCH = 'https://itunes.apple.com/search?';
    const LRCLIB_GET = 'https://lrclib.net/api/get?';
    const APPLE_PLAIN = '[Verse]\nAn invented Apple line\nAnother invented Apple line';

    const appleSong = (
      trackId: number,
      artistName: string,
      trackName: string,
      seconds: number
    ) => ({
      wrapperType: 'track',
      kind: 'song',
      trackId,
      artistName,
      trackName,
      trackTimeMillis: seconds * 1000 + 300,
    });
    const urls = () => fetchStub.mock.calls.map(([url]) => String(url));
    const paxsenixUrls = () => urls().filter((url) => url.startsWith(PAXSENIX));
    const itunesUrls = () => urls().filter((url) => url.startsWith(ITUNES_SEARCH));

    /** iTunes answers `songs` (or fails); Paxsenix has lyrics; LRCLIB has them unless told not to. */
    function stubUpstreams(
      songs: ReturnType<typeof appleSong>[] | 'down',
      { fallbackFinds = true } = {}
    ) {
      fetchStub.mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith(ITUNES_SEARCH)) {
          if (songs === 'down') return new Response('Unavailable', { status: 503 });
          return Response.json({ resultCount: songs.length, results: songs });
        }
        if (url.startsWith(PAXSENIX)) return Response.json({ plain: APPLE_PLAIN });
        if (url.startsWith(LRCLIB_GET) && fallbackFinds) {
          return Response.json({ plainLyrics: 'An invented fallback line\nAnother one' });
        }
        if (url.includes('lrclib.net/api/search')) return Response.json([]);
        return new Response('Not Found', { status: 404 });
      });
    }

    async function firstLine(query: string) {
      const res = await getLyrics(query);
      expect(res.status).toBe(200);
      return (await res.json()).lyrics.find((l: { text: string }) => l.text).text;
    }

    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    // Real pairs: what Deezer lists, and what Apple lists for the same Track.
    it.each([
      [
        'Lady Gaga',
        'Die With A Smile',
        250,
        appleSong(1, 'Lady Gaga & Bruno Mars', 'Die With A Smile', 252),
      ],
      [
        'Taylor Swift',
        'Fortnight',
        228,
        appleSong(2, 'Taylor Swift', 'Fortnight (feat. Post Malone)', 229),
      ],
      ['Anitta', 'Envolver', 193, appleSong(3, 'Anitta', 'Envolver', 194)],
    ])(
      'finds %s - %s (%i s) on iTunes and answers from Paxsenix',
      async (artist, title, duration, song) => {
        signInAs(OWNER);
        stubUpstreams([song]);

        const query = `?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}&duration=${duration}`;
        expect(await firstLine(query)).toBe('An invented Apple line');

        const search = new URL(itunesUrls()[0]);
        expect(Object.fromEntries(search.searchParams)).toEqual({
          term: `${artist} ${title}`,
          entity: 'song',
          country: 'br',
          limit: '25',
        });
        expect(paxsenixUrls()).toEqual([`${PAXSENIX}?id=${song.trackId}`]);
      }
    );

    it.each([
      [
        'another version of the title',
        'Die With A Smile (Acoustic)',
        appleSong(1, 'Lady Gaga & Bruno Mars', 'Die With A Smile', 252),
      ],
      [
        'a length more than 3 s apart',
        'Die With A Smile',
        appleSong(1, 'Lady Gaga & Bruno Mars', 'Die With A Smile', 254),
      ],
      ['another artist', 'Die With A Smile', appleSong(1, 'Cover Band', 'Die With A Smile', 250)],
      [
        'the requested artist only as a guest',
        'Die With A Smile',
        appleSong(1, 'Bruno Mars & Lady Gaga', 'Die With A Smile', 250),
      ],
    ])(
      'skips Paxsenix and answers from the other sources when iTunes only has %s',
      async (_, title, song) => {
        signInAs(OWNER);
        stubUpstreams([song]);

        const query = `?artist=Lady%20Gaga&title=${encodeURIComponent(title)}&duration=250`;
        expect(await firstLine(query)).toBe('An invented fallback line');
        expect(itunesUrls()).toHaveLength(1);
        expect(paxsenixUrls()).toEqual([]);
      }
    );

    it('takes the first iTunes result that matches, ignoring case, accents and spacing', async () => {
      signInAs(OWNER);
      stubUpstreams([
        appleSong(10, 'Jão', 'Coincidências (Ao Vivo)', 200),
        appleSong(11, 'JAO', 'coincidencias', 200),
        appleSong(12, 'Jão', 'Coincidências', 199),
      ]);

      await firstLine(
        `?artist=J%C3%A3o&title=${encodeURIComponent('Coincidências ')}&duration=201`
      );

      expect(paxsenixUrls()).toEqual([`${PAXSENIX}?id=11`]);
    });

    it('removes a featured part from the requested title too, and searches without it', async () => {
      signInAs(OWNER);
      stubUpstreams([appleSong(2, 'Taylor Swift', 'Fortnight (feat. Post Malone)', 229)]);

      await firstLine('?artist=Taylor%20Swift&title=Fortnight%20%5Bfeat.%20Post%20Malone%5D');

      expect(new URL(itunesUrls()[0]).searchParams.get('term')).toBe('Taylor Swift Fortnight');
      expect(paxsenixUrls()).toEqual([`${PAXSENIX}?id=2`]);
    });

    it.each([
      ['', 31],
      ['&duration=abc', 32],
      ['&duration=0', 33],
      ['&duration=-250', 34],
      ['&duration=250.5', 35],
    ])('does not compare lengths without a valid duration ("%s")', async (durationParam, id) => {
      signInAs(OWNER);
      stubUpstreams([appleSong(id, 'Anitta', `Long ${id}`, 500)]);

      expect(await firstLine(`?artist=Anitta&title=Long%20${id}${durationParam}`)).toBe(
        'An invented Apple line'
      );
      expect(paxsenixUrls()).toEqual([`${PAXSENIX}?id=${id}`]);
    });

    it('does not search iTunes when an Apple Track id is given', async () => {
      signInAs(OWNER);
      stubUpstreams([appleSong(3, 'Anitta', 'Envolver', 194)]);

      await firstLine('?artist=Anitta&title=Envolver&duration=193&appleTrackId=77');

      expect(itunesUrls()).toEqual([]);
      expect(paxsenixUrls()).toEqual([`${PAXSENIX}?id=77`]);
    });

    it('does not search iTunes when ?providers= leaves Apple out', async () => {
      signInAs(OWNER);
      stubUpstreams([appleSong(3, 'Anitta', 'Envolver', 194)]);

      await firstLine('?artist=Anitta&title=Envolver&duration=193&providers=lrclib');

      expect(itunesUrls()).toEqual([]);
      expect(paxsenixUrls()).toEqual([]);
    });

    it('caches lyrics by the resolved Apple Track id', async () => {
      signInAs(OWNER);
      stubUpstreams([appleSong(4, 'Anitta', 'Vai Malandra', 180)]);

      await firstLine('?artist=Anitta&title=Vai%20Malandra&duration=180');
      await firstLine('?artist=Anitta&title=Vai%20Malandra&duration=180');
      // The same Track picked from iTunes search, with its id: the same cache entry.
      await firstLine('?artist=Anitta&title=Vai%20Malandra&appleTrackId=4');

      expect(paxsenixUrls()).toHaveLength(1);
    });

    it('searches iTunes once per Track, so reopening the lyrics spends no iTunes request', async () => {
      signInAs(OWNER);
      stubUpstreams([appleSong(5, 'Jão', 'Idiota', 200)]);

      await firstLine('?artist=J%C3%A3o&title=Idiota&duration=200');
      await firstLine('?artist=J%C3%A3o&title=Idiota&duration=200');

      expect(itunesUrls()).toHaveLength(1);
    });

    it('remembers that iTunes has no match, without searching again', async () => {
      signInAs(OWNER);
      stubUpstreams([appleSong(6, 'Someone Else', 'Unmatched Song', 200)]);

      await firstLine('?artist=J%C3%A3o&title=Unmatched%20Song&duration=200');
      await firstLine('?artist=J%C3%A3o&title=Unmatched%20Song&duration=200');

      expect(itunesUrls()).toHaveLength(1);
      expect(paxsenixUrls()).toEqual([]);
    });

    it('searches iTunes again after it was down, instead of remembering the outage', async () => {
      signInAs(OWNER);
      stubUpstreams('down');
      await firstLine('?artist=Anitta&title=Downtime&duration=150');
      const searchesWhileDown = itunesUrls().length;

      stubUpstreams([appleSong(7, 'Anitta', 'Downtime', 150)]);
      await firstLine('?artist=Anitta&title=Downtime&duration=150&providers=apple,lrclib');

      expect(itunesUrls().length).toBe(searchesWhileDown + 1);
      expect(paxsenixUrls()).toHaveLength(1);
    });

    it('answers from the other sources when iTunes is down, without asking Paxsenix', async () => {
      signInAs(OWNER);
      stubUpstreams('down');

      expect(await firstLine('?artist=Anitta&title=Down&duration=193')).toBe(
        'An invented fallback line'
      );
      expect(paxsenixUrls()).toEqual([]);
    });

    it.each([
      ['iTunes is down', 'down' as const],
      ['nothing on iTunes matches', [appleSong(5, 'Someone Else', 'Nothing', 100)]],
    ])('answers 404, not 500, when %s and the other sources found none', async (_, songs) => {
      signInAs(OWNER);
      stubUpstreams(songs, { fallbackFinds: false });

      const res = await getLyrics('?artist=Nobody&title=Nothing&providers=apple,lrclib');

      expect(res.status).toBe(404);
      expect(paxsenixUrls()).toEqual([]);
    });

    it('cancels the iTunes search when the client aborts, without asking any other source', async () => {
      signInAs(OWNER);
      // iTunes never answers on its own: only the client's abort settles the request.
      fetchStub.mockImplementation(
        (_input, init) =>
          new Promise<Response>((_, reject) => {
            const abort = () =>
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            if (init?.signal?.aborted) abort();
            init?.signal?.addEventListener('abort', abort);
          })
      );
      const client = new AbortController();

      const pending = GET(
        new NextRequest('http://localhost/api/songs/lyrics?artist=Anitta&title=Gone', {
          signal: client.signal,
        })
      );
      await vi.waitFor(() => expect(itunesUrls()).toHaveLength(1));
      client.abort();
      await pending;

      expect(urls()).toHaveLength(1);
    });
  });

  describe('from LRCLIB', () => {
    const LRCLIB_PLAIN = 'An invented LRCLIB line\nAnother invented LRCLIB line';
    const lrclibTrack = (artistName: string, trackName: string, plainLyrics: string | null) => ({
      id: 1,
      trackName,
      artistName,
      albumName: 'Invented Album',
      duration: 200,
      instrumental: plainLyrics === null,
      plainLyrics,
      syncedLyrics: null,
    });

    it('answers with the plain lyrics LRCLIB has for the artist and title', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async (input) =>
        String(input).startsWith('https://lrclib.net/api/get?')
          ? Response.json(lrclibTrack('Adele', 'Skyfall', LRCLIB_PLAIN))
          : new Response('Not Found', { status: 404 })
      );

      const res = await getLyrics('?artist=Adele&title=Skyfall&providers=lrclib');

      expect(res.status).toBe(200);
      expect((await res.json()).lyrics).toEqual([
        { number: '01', text: 'An invented LRCLIB line' },
        { number: '02', text: 'Another invented LRCLIB line' },
      ]);
      const [url, init] = fetchStub.mock.calls[0];
      const params = new URL(String(url)).searchParams;
      expect(params.get('artist_name')).toBe('Adele');
      expect(params.get('track_name')).toBe('Skyfall');
      expect(new Headers(init?.headers).get('User-Agent')).toMatch(/semant/i);
    });

    const TRACK_NOT_FOUND = () =>
      Response.json(
        { code: 404, name: 'TrackNotFound', message: 'Failed to find specified track' },
        { status: 404 }
      );

    it('searches LRCLIB when it has no exact match, and keeps only a result by that artist and title', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith('https://lrclib.net/api/get?')) return TRACK_NOT_FOUND();
        if (url.startsWith('https://lrclib.net/api/search?'))
          return Response.json([
            lrclibTrack(
              'Someone Else',
              'Rolling in the Deep',
              'An invented cover line\nMore cover'
            ),
            lrclibTrack('Adele', 'Set Fire to the Rain', 'An invented wrong song\nMore wrong'),
            lrclibTrack('ADELE', 'Rolling In The Deep (Live)', LRCLIB_PLAIN),
          ]);
        return new Response('Not Found', { status: 404 });
      });

      const res = await getLyrics('?artist=Adele&title=Rolling in the Deep&providers=lrclib');

      expect(res.status).toBe(200);
      expect((await res.json()).lyrics.map((l: { text: string }) => l.text)).toEqual([
        'An invented LRCLIB line',
        'Another invented LRCLIB line',
      ]);
    });

    it('answers 404 when LRCLIB has neither an exact match nor a matching search result', async () => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith('https://lrclib.net/api/get?')) return TRACK_NOT_FOUND();
        if (url.startsWith('https://lrclib.net/api/search?'))
          return Response.json([lrclibTrack('Someone Else', 'Other Song', 'Invented\nlines here')]);
        return new Response('Not Found', { status: 404 });
      });

      const res = await getLyrics('?artist=Adele&title=Nowhere&providers=lrclib');

      expect(res.status).toBe(404);
    });

    it.each([
      ['throttled', () => new Response('Too many requests', { status: 429 })],
      ['down', () => new Response('Unavailable', { status: 503 })],
    ])('answers 500, so the user can retry, when LRCLIB is %s', async (_, failure) => {
      signInAs(OWNER);
      fetchStub.mockImplementation(async () => failure());

      const res = await getLyrics('?artist=Adele&title=Busy&providers=lrclib');

      expect(res.status).toBe(500);
    });
  });
});
