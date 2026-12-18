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
import type { ArtistResult } from '@/lib/artist-search';
import { itunesRecords } from '@/lib/itunes';

const MB_API_BASE = 'https://musicbrainz.org/ws/2';
const MAX_RESULTS = 5;

/** iTunes artists matching `query`. Throws UpstreamUnavailableError when iTunes is down. */
async function searchItunes(query: string, signal: AbortSignal): Promise<ArtistResult[]> {
  const records = await itunesRecords('search', { term: query, entity: 'musicArtist' }, { signal });
  return records.flatMap(({ wrapperType, artistId, artistName }) =>
    wrapperType === 'artist' && artistId !== undefined && artistName
      ? [{ id: String(artistId), name: artistName, appleArtistId: artistId }]
      : []
  );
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
      console.warn(`[artist-search] iTunes failed, falling back to MusicBrainz: ${String(error)}`);
      artists = await searchMusicBrainz(query, request.signal);
    }
    return NextResponse.json({ results: distinctByName(artists) });
  } catch (error) {
    console.error('[artist-search] search failed:', error);
    return NextResponse.json({ results: [] }, { status: 500 });
  }
}
