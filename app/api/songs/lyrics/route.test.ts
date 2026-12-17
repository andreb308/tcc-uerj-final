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
});
