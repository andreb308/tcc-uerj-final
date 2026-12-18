import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { parseAppleId } from '@/lib/apple-ids';
import { searchTracks } from '@/lib/track-search';

// Track search for Intake: lyrics.ovh (Deezer) first, iTunes as the silent fallback
// (lib/track-search.ts).
// `artistId` is the Apple artist ID picked at Intake; anything but a positive integer is ignored.
// Signed-in callers only (401 otherwise), so strangers can't use this as a free proxy.
export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Sign in to search Tracks' }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get('q') ?? '';
  const artist = request.nextUrl.searchParams.get('artist') ?? '';
  const appleArtistId = parseAppleId(request.nextUrl.searchParams.get('artistId'));

  try {
    const results = await searchTracks(
      { artist, title: q, appleArtistId },
      { signal: request.signal }
    );
    return NextResponse.json({ results });
  } catch (error) {
    console.error('[track-search] search failed:', error);
    return NextResponse.json({ results: [] }, { status: 500 });
  }
}
