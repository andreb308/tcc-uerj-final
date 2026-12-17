import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { searchTracks } from '@/lib/track-search';

// Signed-in callers only (401 otherwise), so strangers can't use this as a free proxy.
export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Sign in to search Tracks' }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get('q') ?? '';
  const artist = request.nextUrl.searchParams.get('artist') ?? '';

  try {
    const results = await searchTracks({ artist, title: q });
    return NextResponse.json({ results });
  } catch (error) {
    console.error('lyrics.ovh song search error:', error);
    return NextResponse.json({ results: [] }, { status: 500 });
  }
}
