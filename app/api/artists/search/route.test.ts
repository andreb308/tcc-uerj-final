import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/artists/search/route';
import { OWNER, signInAs } from '@/test/helpers';

// Stands in for MusicBrainz, so no test reaches it.
const fetchStub = vi.fn<typeof fetch>();

function searchArtists(query: string) {
  return GET(new NextRequest(`http://localhost/api/artists/search${query}`));
}

describe('GET /api/artists/search', () => {
  beforeEach(() => {
    fetchStub.mockReset();
    fetchStub.mockImplementation(async () =>
      Response.json({
        artists: [
          { id: 'mb-1', name: 'Adele', score: 100 },
          { id: 'mb-2', name: 'ADELE', score: 80 },
          { id: 'mb-3', name: 'Adele Givens', score: 60 },
        ],
      })
    );
    vi.stubGlobal('fetch', fetchStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['?q=adele', ''])(
    'refuses a signed-out caller with 401, without calling MusicBrainz (query "%s")',
    async (query) => {
      const res = await searchArtists(query);

      expect(res.status).toBe(401);
      expect(fetchStub).not.toHaveBeenCalled();
    }
  );

  it('returns matching artists, without repeated names, to a signed-in user', async () => {
    signInAs(OWNER);

    const res = await searchArtists('?q=adele');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [
        { id: 'mb-1', name: 'Adele' },
        { id: 'mb-3', name: 'Adele Givens' },
      ],
    });
  });
});
