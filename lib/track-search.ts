import type { AlbumCover } from '@/lib/schemas/report';

// Track search used at Intake: lyrics.ovh's suggest endpoint, which proxies Deezer search and
// returns Deezer album art. The album-cover backfill script uses the same search.

export interface OvhSearchResponse {
  data: OvhTrack[];
  total: number;
  next?: string;
  prev?: string;
}

export interface OvhTrack {
  id: number;
  readable: boolean;
  title: string;
  title_short: string;
  title_version: string;
  isrc: string;
  link: string;
  duration: number;
  rank: number;
  explicit_lyrics: boolean;
  explicit_content_lyrics: number;
  explicit_content_cover: number;
  preview: string;
  md5_image: string;
  artist: OvhArtist;
  album: OvhAlbum;
  type: string;
}

export interface OvhArtist {
  id: number;
  name: string;
  link: string;
  picture: string;
  picture_small: string;
  picture_medium: string;
  picture_big: string;
  picture_xl: string;
  tracklist: string;
  type: string;
}

export interface OvhAlbum {
  id: number;
  title: string;
  cover: string;
  cover_small: string;
  cover_medium: string;
  cover_big: string;
  cover_xl: string;
  md5_image: string;
  tracklist: string;
  type: string;
}

/** One Track candidate, in the shape Intake shows and stores (`albumCover`). */
export interface TrackSearchResult {
  id: number;
  title: string;
  artist: string;
  fullTitle: string;
  albumCover: NonNullable<AlbumCover> | null;
}

export interface TrackQuery {
  /** Artist name; optional at Intake while the user is still typing. */
  artist?: string;
  /** Free text, usually the track title. */
  title?: string;
}

export type SearchTracks = (query: TrackQuery) => Promise<TrackSearchResult[]>;

const OVH_API_BASE = 'https://api.lyrics.ovh/suggest';

/**
 * Searches lyrics.ovh for Tracks. Returns up to `limit` distinct Tracks in the source's
 * relevance order. Throws when the source answers with an error status.
 *
 * Deezer lists each release of a song (single, album, deluxe edition) under its own ID. Lyrics
 * are looked up by artist and title, so releases with the same artist and title are one Track:
 * only the first, most relevant one is kept.
 */
export async function searchTracks(
  { artist = '', title = '' }: TrackQuery,
  { limit = 5, fetchImpl = fetch }: { limit?: number; fetchImpl?: typeof fetch } = {}
): Promise<TrackSearchResult[]> {
  const a = artist.trim().toLowerCase();
  const q = title.trim();
  if (!a && !q) return [];

  // Prepend the artist when given, for better relevance.
  const query = a ? `${a} ${q}` : q;
  const res = await fetchImpl(`${OVH_API_BASE}/${encodeURIComponent(query)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`lyrics.ovh API responded with ${res.status}`);
  }

  const data: OvhSearchResponse = await res.json();
  return uniqueTracks(data.data ?? [])
    .slice(0, limit)
    .map(toTrackSearchResult);
}

function uniqueTracks(tracks: OvhTrack[]): OvhTrack[] {
  const seen = new Set<string>();
  return tracks.filter((track) => {
    const key = `${normalize(track.artist.name)}\n${normalize(track.title)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function toTrackSearchResult(track: OvhTrack): TrackSearchResult {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist.name,
    fullTitle: `${track.title} by ${track.artist.name}`,
    albumCover: track.album
      ? {
          small: track.album.cover_small,
          medium: track.album.cover_medium,
          big: track.album.cover_big,
          xl: track.album.cover_xl,
        }
      : null,
  };
}
