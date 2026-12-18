import type { AlbumCover } from '@/lib/schemas/report';
import { itunesStorefront } from '@/lib/upstream-config';
import { fetchUpstream } from '@/lib/upstream-resilience';

// Track search used at Intake (ADR 0008). The primary source is Apple's public iTunes catalog,
// which returns Apple Track IDs (for Apple Music lyrics) and mzstatic album art. When iTunes is
// unavailable, it falls back to lyrics.ovh's suggest endpoint, which proxies Deezer search and
// returns Deezer album art. The album-cover backfill script uses the same search.

/** One record of an iTunes Search or Lookup answer. Lookup also lists the artist itself. */
export interface ItunesRecord {
  wrapperType: string;
  kind?: string;
  trackId?: number;
  artistId?: number;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
}

export interface ItunesResponse {
  resultCount: number;
  results: ItunesRecord[];
}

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
  /** Apple's Track ID, for Apple Music lyrics. Only set on Tracks served by iTunes. */
  appleTrackId?: number;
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
  /** Apple artist ID of the artist picked at Intake, to search that artist's catalog. */
  artistId?: number;
}

export type SearchTracks = (query: TrackQuery) => Promise<TrackSearchResult[]>;

const OVH_API_BASE = 'https://api.lyrics.ovh/suggest';
const ITUNES_API_BASE = 'https://itunes.apple.com';
const ITUNES_LIMIT = '25';

/**
 * Searches for Tracks: iTunes first, lyrics.ovh when iTunes is unavailable. Returns up to `limit`
 * distinct Tracks in the source's relevance order. Throws when lyrics.ovh answers with an error
 * status after iTunes failed.
 *
 * Catalogs list each release of a song (single, album, deluxe edition) under its own ID. Lyrics
 * are looked up by artist and title, so releases with the same artist and title are one Track:
 * only the first, most relevant one is kept.
 */
export async function searchTracks(
  { artist = '', title = '', artistId }: TrackQuery,
  { limit = 5, fetchImpl = fetch }: { limit?: number; fetchImpl?: typeof fetch } = {}
): Promise<TrackSearchResult[]> {
  const a = artist.trim();
  const q = title.trim();
  if (!a && !q && artistId === undefined) return [];

  let songs: ItunesRecord[];
  try {
    songs = await searchItunes(a, q, artistId, fetchImpl);
  } catch (error) {
    console.warn(`[track-search] iTunes failed, falling back to lyrics.ovh: ${String(error)}`);
    return searchOvh(a, q, limit, fetchImpl);
  }
  return uniqueTracks(songs.map(fromItunes)).slice(0, limit);
}

/**
 * The song records iTunes answers for the query. Throws when iTunes is unavailable (after the
 * retry, or circuit open) or answers with anything but a readable 2xx.
 *
 * - Artist picked, no title: the artist's catalog, through Lookup.
 * - Otherwise: song Search for "artist title". With an artist picked, only that artist's songs
 *   are kept, unless none match its ID: then all are kept, so collaborations credited to
 *   another artist ID still show.
 */
async function searchItunes(
  artist: string,
  title: string,
  artistId: number | undefined,
  fetchImpl: typeof fetch
): Promise<ItunesRecord[]> {
  const params = { entity: 'song', country: itunesStorefront(), limit: ITUNES_LIMIT };
  const url =
    artistId !== undefined && !title
      ? `${ITUNES_API_BASE}/lookup?${new URLSearchParams({ id: String(artistId), ...params })}`
      : `${ITUNES_API_BASE}/search?${new URLSearchParams({
          term: [artist, title].filter(Boolean).join(' '),
          ...params,
        })}`;
  const res = await fetchUpstream('itunes', url, { init: { cache: 'no-store' }, fetchImpl });
  if (!res.ok) throw new Error(`iTunes responded with ${res.status}`);
  const data: ItunesResponse = await res.json();
  const songs = (data.results ?? []).filter(isSong);
  if (artistId === undefined) return songs;
  const byArtist = songs.filter((song) => song.artistId === artistId);
  return byArtist.length > 0 ? byArtist : songs;
}

/** The legacy Track search: lyrics.ovh (Deezer). */
async function searchOvh(
  artist: string,
  title: string,
  limit: number,
  fetchImpl: typeof fetch
): Promise<TrackSearchResult[]> {
  // lyrics.ovh can't search by Apple artist ID.
  if (!artist && !title) return [];
  // Prepend the artist when given, for better relevance.
  const a = artist.toLowerCase();
  const query = a ? `${a} ${title}` : title;
  const res = await fetchImpl(`${OVH_API_BASE}/${encodeURIComponent(query)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`lyrics.ovh API responded with ${res.status}`);
  }

  const data: OvhSearchResponse = await res.json();
  return uniqueTracks((data.data ?? []).map(fromOvh)).slice(0, limit);
}

function isSong(record: ItunesRecord): boolean {
  return record.wrapperType === 'track' && record.kind === 'song' && record.trackId !== undefined;
}

const COVER_SIZES = { small: 60, medium: 250, big: 500, xl: 1000 } as const;

/** iTunes artwork URLs end in `<w>x<h>bb.<ext>`; any size can be requested by rewriting it. */
function scaledArtwork(url: string | undefined): NonNullable<AlbumCover> | null {
  if (!url) return null;
  const at = (px: number) => url.replace(/\/\d+x\d+(bb)?\.(\w+)$/, `/${px}x${px}bb.$2`);
  return {
    small: at(COVER_SIZES.small),
    medium: at(COVER_SIZES.medium),
    big: at(COVER_SIZES.big),
    xl: at(COVER_SIZES.xl),
  };
}

function fromItunes(record: ItunesRecord): TrackSearchResult {
  const title = record.trackName ?? '';
  const artist = record.artistName ?? '';
  return {
    id: record.trackId!,
    appleTrackId: record.trackId,
    title,
    artist,
    fullTitle: `${title} by ${artist}`,
    albumCover: scaledArtwork(record.artworkUrl100),
  };
}

function uniqueTracks(tracks: TrackSearchResult[]): TrackSearchResult[] {
  const seen = new Set<string>();
  return tracks.filter((track) => {
    const key = `${normalize(track.artist)}\n${normalize(track.title)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function fromOvh(track: OvhTrack): TrackSearchResult {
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
