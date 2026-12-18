import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { searchTracks } from '@/lib/track-search';

// Track search for Intake: iTunes first, lyrics.ovh as the silent fallback (lib/track-search.ts).
// `artistId` is the Apple artist ID picked at Intake; anything but a positive integer is ignored.
// Signed-in callers only (401 otherwise), so strangers can't use this as a free proxy.
export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Sign in to search Tracks' }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get('q') ?? '';
  const artist = request.nextUrl.searchParams.get('artist') ?? '';
  const artistId = parseArtistId(request.nextUrl.searchParams.get('artistId'));

  try {
    const results = await searchTracks({ artist, title: q, artistId });
    return NextResponse.json({ results });
  } catch (error) {
    console.error('Track search error (iTunes and lyrics.ovh both failed):', error);
    return NextResponse.json({ results: [] }, { status: 500 });
  }
}

function parseArtistId(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}
