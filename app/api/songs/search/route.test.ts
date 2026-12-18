import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/songs/search/route';
import { OWNER, signInAs } from '@/test/helpers';

// Stands in for lyrics.ovh, so no test reaches it.
const fetchStub = vi.fn<typeof fetch>();

function searchTracks(query: string) {
  return GET(new NextRequest(`http://localhost/api/songs/search${query}`));
}

describe('GET /api/songs/search', () => {
  beforeEach(() => {
    fetchStub.mockReset();
    fetchStub.mockImplementation(async () =>
      Response.json({
        total: 1,
        data: [
          {
            id: 42,
            title: 'Hello',
            artist: { name: 'Adele' },
            album: {
              cover_small: 'https://covers.test/small.jpg',
              cover_medium: 'https://covers.test/medium.jpg',
              cover_big: 'https://covers.test/big.jpg',
              cover_xl: 'https://covers.test/xl.jpg',
            },
          },
        ],
      })
    );
    vi.stubGlobal('fetch', fetchStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['?q=hello&artist=adele', ''])(
    'refuses a signed-out caller with 401, without calling lyrics.ovh (query "%s")',
    async (query) => {
      const res = await searchTracks(query);

      expect(res.status).toBe(401);
      expect(fetchStub).not.toHaveBeenCalled();
    }
  );

  it('returns matching Tracks to a signed-in user', async () => {
    signInAs(OWNER);

    const res = await searchTracks('?q=hello&artist=adele');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [
        {
          id: 42,
          title: 'Hello',
          artist: 'Adele',
          fullTitle: 'Hello by Adele',
          albumCover: {
            small: 'https://covers.test/small.jpg',
            medium: 'https://covers.test/medium.jpg',
            big: 'https://covers.test/big.jpg',
            xl: 'https://covers.test/xl.jpg',
          },
        },
      ],
    });
  });
});
