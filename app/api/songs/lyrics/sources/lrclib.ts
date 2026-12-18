import {
  cleanLyrics,
  FETCH_TIMEOUT,
  getAbortSignal,
  LyricsNotFoundError,
  titleMatches,
} from '../helpers';

const LRCLIB_API = 'https://lrclib.net/api';
// LRCLIB asks clients to name themselves in the User-Agent.
const LRCLIB_USER_AGENT = 'Semant_OS lyrics lookup (lrclib provider)';

interface LrclibTrack {
  trackName?: string;
  artistName?: string;
  instrumental?: boolean;
  plainLyrics?: string | null;
}

async function getJson(url: string, signal?: AbortSignal): Promise<Response> {
  return fetch(url, {
    headers: { 'User-Agent': LRCLIB_USER_AGENT, Accept: 'application/json' },
    cache: 'no-store',
    signal: getAbortSignal(FETCH_TIMEOUT, signal),
  });
}

const hasPlainLyrics = (track: LrclibTrack) => (track.plainLyrics ?? '').trim() !== '';

/**
 * Plain lyrics from LRCLIB's open API: `/api/get` by exact artist and title, then `/api/search`
 * when that has no lyrics, keeping only a result whose artist and title match the request.
 *
 * Rejects with LyricsNotFoundError when LRCLIB answered that it has no such lyrics, and with a
 * plain Error when it could not answer (429, 5xx, timeout, network).
 */
export async function fromLrclib(
  title: string,
  artistName: string,
  signal?: AbortSignal
): Promise<string> {
  const params = new URLSearchParams({ artist_name: artistName, track_name: title });
  const res = await getJson(`${LRCLIB_API}/get?${params}`, signal);
  if (res.ok) {
    const track = (await res.json()) as LrclibTrack;
    if (hasPlainLyrics(track)) return cleanLyrics(track.plainLyrics!);
    if (track.instrumental) throw new LyricsNotFoundError('LRCLIB says the Track is instrumental');
  } else if (res.status !== 404) {
    throw new Error(`HTTP ${res.status} from LRCLIB`);
  }

  const found = await getJson(`${LRCLIB_API}/search?${params}`, signal);
  if (!found.ok) throw new Error(`HTTP ${found.status} from LRCLIB search`);
  const results = (await found.json()) as LrclibTrack[];
  const match = (Array.isArray(results) ? results : []).find(
    (track) =>
      hasPlainLyrics(track) &&
      titleMatches(artistName, track.artistName ?? '') &&
      titleMatches(title, track.trackName ?? '')
  );
  if (!match) throw new LyricsNotFoundError('LRCLIB search found no matching Track');
  return cleanLyrics(match.plainLyrics!);
}
