import { NextRequest, NextResponse } from 'next/server';
import { searchTracks } from '@/lib/track-search';

export async function GET(request: NextRequest) {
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
