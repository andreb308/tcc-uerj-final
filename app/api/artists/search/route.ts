export interface MBArtistSearchResponse {
  created: string;
  count: number;
  offset: number;
  artists: MBArtist[];
}

export interface MBArtist {
  id: string;
  score: number;
  name: string;
  'sort-name': string;
  'life-span': MBLifeSpan;
  type?: string;
  'type-id'?: string;
  'gender-id'?: string;
  gender?: string;
  country?: string;
  area?: MBArea;
  'begin-area'?: MBArea;
  'end-area'?: MBArea;
  ipis?: string[];
  isnis?: string[];
  aliases?: MBAlias[];
  tags?: MBTag[];
  disambiguation?: string;
}

export interface MBLifeSpan {
  begin?: string;
  end?: string;
  ended: boolean | null;
}

export interface MBArea {
  id: string;
  type: string;
  'type-id': string;
  name: string;
  'sort-name': string;
  'life-span': MBLifeSpan;
}

export interface MBAlias {
  'sort-name': string;
  name: string;
  locale: string | null;
  type: string | null;
  primary: boolean | null;
  'begin-date': string | null;
  'end-date': string | null;
  'type-id'?: string;
}

export interface MBTag {
  count: number;
  name: string;
}

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { itunesStorefront } from '@/lib/upstream-config';
import { fetchUpstream } from '@/lib/upstream-resilience';

const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';
const MB_API_BASE = 'https://musicbrainz.org/ws/2';
const MAX_RESULTS = 5;
// Fetch more than MAX_RESULTS so deduplication by name still leaves up to 5 distinct artists.
const UPSTREAM_LIMIT = '25';

interface ItunesArtist {
  wrapperType?: string;
  artistId: number;
  artistName: string;
}

interface ItunesSearchResponse {
  resultCount: number;
  results: ItunesArtist[];
}

/** One artist suggestion. `appleArtistId` is set only when iTunes served it (ADR 0008). */
interface ArtistResult {
  id: string;
  name: string;
  appleArtistId?: number;
}

/** iTunes artists matching `query`. Throws UpstreamUnavailableError when iTunes is down. */
async function searchItunes(query: string, signal: AbortSignal): Promise<ArtistResult[]> {
  const params = new URLSearchParams({
    term: query,
    entity: 'musicArtist',
    country: itunesStorefront(),
    limit: UPSTREAM_LIMIT,
  });
  const res = await fetchUpstream('itunes', `${ITUNES_SEARCH_URL}?${params}`, {
    init: { signal, cache: 'no-store' },
  });
  if (!res.ok) {
    throw new Error(`iTunes Search responded with ${res.status}`);
  }
  const data: ItunesSearchResponse = await res.json();
  return (data.results ?? [])
    .filter((artist) => artist.wrapperType === 'artist' && artist.artistName)
    .map(({ artistId, artistName }) => ({
      id: String(artistId),
      name: artistName,
      appleArtistId: artistId,
    }));
}

/** MusicBrainz artists matching `query`. Never sets `appleArtistId`: these IDs are UUIDs. */
async function searchMusicBrainz(query: string, signal: AbortSignal): Promise<ArtistResult[]> {
  const params = new URLSearchParams({ query, fmt: 'json', limit: '10' });
  const res = await fetch(`${MB_API_BASE}/artist/?${params}`, {
    headers: {
      'User-Agent': 'User-Agent/1.0 (user@agent.dev)',
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal,
  });
  if (!res.ok) {
    throw new Error(`MusicBrainz API responded with ${res.status}`);
  }
  const data: MBArtistSearchResponse = await res.json();
  return (data.artists ?? []).map(({ id, name }) => ({ id, name }));
}

/** Drops artists whose name repeats an earlier one (case-insensitive) and keeps the first 5. */
function distinctByName(artists: ArtistResult[]): ArtistResult[] {
  const seen = new Set<string>();
  return artists
    .filter((artist) => {
      const key = artist.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_RESULTS);
}

// Signed-in callers only (401 otherwise), so strangers can't use this as a free proxy.
// iTunes is the primary provider; MusicBrainz serves the request when iTunes is unavailable.
export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Sign in to search artists' }, { status: 401 });
  }

  const query = request.nextUrl.searchParams.get('q')?.trim();
  if (!query) {
    return NextResponse.json({ results: [] });
  }

  try {
    let artists: ArtistResult[];
    try {
      artists = await searchItunes(query, request.signal);
    } catch (error) {
      if (request.signal.aborted) throw error;
      // Silent to the user: the fallback serves the same response shape, minus appleArtistId.
      console.warn('iTunes artist search failed, falling back to MusicBrainz:', error);
      artists = await searchMusicBrainz(query, request.signal);
    }
    return NextResponse.json({ results: distinctByName(artists) });
  } catch (error) {
    console.error('Artist search error:', error);
    return NextResponse.json({ results: [] }, { status: 500 });
  }
}
