import type { AlbumCover } from '@/lib/schemas/report';
import { itunesRecords, type ItunesRecord, type ItunesRequestOptions } from '@/lib/itunes';

// Track search used at Intake (ADR 0008). The primary source is Apple's public iTunes catalog,
// which returns Apple Track IDs (for Apple Music lyrics) and mzstatic album art. When iTunes is
// unavailable, it falls back to lyrics.ovh's suggest endpoint, which proxies Deezer search and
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
  appleArtistId?: number;
}

export type SearchTracks = (query: TrackQuery) => Promise<TrackSearchResult[]>;

export interface SearchTracksOptions {
  /** Most Tracks to return (default 5). */
  limit?: number;
  /** Defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** The client's abort signal: aborting cancels the upstream request and skips the fallback. */
  signal?: AbortSignal;
}

const OVH_API_BASE = 'https://api.lyrics.ovh/suggest';

/**
 * Searches for Tracks: iTunes first, lyrics.ovh when iTunes is unavailable. Returns up to `limit`
 * distinct Tracks in the source's relevance order. Throws when lyrics.ovh answers with an error
 * status after iTunes failed, and with the abort error when `signal` aborts.
 *
 * Catalogs list each release of a Track (single, album, deluxe edition) under its own ID. Lyrics
 * are looked up by artist and title, so releases with the same artist and title are one Track:
 * only the first, most relevant one is kept.
 */
export async function searchTracks(
  { artist = '', title = '', appleArtistId }: TrackQuery,
  { limit = 5, fetchImpl = fetch, signal }: SearchTracksOptions = {}
): Promise<TrackSearchResult[]> {
  const a = artist.trim();
  const q = title.trim();
  if (!a && !q && appleArtistId === undefined) return [];

  let records: ItunesRecord[];
  try {
    records = await searchItunes(a, q, appleArtistId, { fetchImpl, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn(`[track-search] iTunes failed, falling back to lyrics.ovh: ${String(error)}`);
    return searchOvh(a, q, limit, { fetchImpl, signal });
  }
  return uniqueTracks(records.map(fromItunes)).slice(0, limit);
}

/**
 * The Track records iTunes answers for the query. Throws when iTunes is unavailable (after the
 * retry, or circuit open) or answers with anything but a readable 2xx.
 *
 * - Artist picked, no title: the artist's catalog, through Lookup.
 * - Otherwise: iTunes Search for "artist title". With an artist picked, only that artist's Tracks
 *   are kept, unless none match its ID: then all are kept, so collaborations credited to
 *   another artist ID still show.
 */
async function searchItunes(
  artist: string,
  title: string,
  appleArtistId: number | undefined,
  options: ItunesRequestOptions
): Promise<ItunesRecord[]> {
  const records =
    appleArtistId !== undefined && !title
      ? await itunesRecords('lookup', { id: String(appleArtistId), entity: 'song' }, options)
      : await itunesRecords(
          'search',
          { term: [artist, title].filter(Boolean).join(' '), entity: 'song' },
          options
        );
  const tracks = records.filter(isSong);
  if (appleArtistId === undefined) return tracks;
  const byPickedArtist = tracks.filter((track) => track.artistId === appleArtistId);
  return byPickedArtist.length > 0 ? byPickedArtist : tracks;
}

/** The legacy Track search: lyrics.ovh (Deezer). */
async function searchOvh(
  artist: string,
  title: string,
  limit: number,
  { fetchImpl, signal }: { fetchImpl: typeof fetch; signal?: AbortSignal }
): Promise<TrackSearchResult[]> {
  // lyrics.ovh can't search by Apple artist ID.
  if (!artist && !title) return [];
  // Prepend the artist when given, for better relevance.
  const a = artist.toLowerCase();
  const query = a ? `${a} ${title}` : title;
  const res = await fetchImpl(`${OVH_API_BASE}/${encodeURIComponent(query)}`, {
    cache: 'no-store',
    signal,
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
