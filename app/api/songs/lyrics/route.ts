import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { parseAppleId } from '@/lib/apple-ids';
import { fromGenius } from './sources/genius';
import { fromOvh } from './sources/ovh';
import { fromAZLyrics } from './sources/azlyrics';
import { fromParolesNet } from './sources/parolesnet';
import { fromLyricsMania } from './sources/lyricsmania';
import { fromLetras } from './sources/letras';
import { fromLyricsCom } from './sources/lyricscom';
import { fromApple, resolveAppleTrackId } from './sources/apple';
import { fromLrclib } from './sources/lrclib';
import { LyricsNotFoundError, primaryArtist, saysLyricsDoNotExist } from './helpers';

// ── LRU Cache ────────────────────────────────────────────────

const CACHE_MAX = 10000;
const cache = new Map<string, string>();

/**
 * Retrieves a value from the LRU cache and updates its recency.
 *
 * @param {string} key - The cache key.
 * @returns {string | undefined} The cached lyrics, or undefined if not found.
 */
function cacheGet(key: string): string | undefined {
  const val = cache.get(key);
  if (val === undefined) return undefined;
  // Move to end (most recently used)
  cache.delete(key);
  cache.set(key, val);
  return val;
}

/**
 * Stores a value in the LRU cache, evicting the oldest entry if size exceeds cache limit.
 *
 * @param {string} key - The cache key.
 * @param {string} val - The lyrics string to cache.
 */
function cacheSet(key: string, val: string): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, val);
  // Evict oldest entries if over limit
  while (cache.size > CACHE_MAX) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
}

/**
 * The cache key of one lookup. Restricted searches (e.g. only letras) are cached apart from
 * unrestricted ones, and lookups for a Track's Apple id apart from those without it, even when
 * `allowedProviders` leaves Apple out.
 */
function lyricsCacheKey(
  title: string,
  artistName: string,
  allowedProviders: string[] | undefined,
  appleTrackId: number | undefined
): string {
  return (
    (appleTrackId !== undefined ? `apple:${appleTrackId}\n` : '') +
    artistName.toLowerCase() +
    '\n' +
    title.toLowerCase() +
    (allowedProviders ? `\nproviders:${allowedProviders.join(',')}` : '')
  );
}

// ── Valid Providers List ─────────────────────────────────────

/** Providers raced in parallel; Apple (Paxsenix) runs on its own before them. */
const RACE_PROVIDERS = [
  'genius',
  'ovh',
  'azlyrics',
  'parolesnet',
  'lyricsmania',
  'letras',
  'lrclib',
  // 'lyricscom',
];

const VALID_PROVIDERS = ['apple', ...RACE_PROVIDERS];

// ── Coordination Logic ───────────────────────────────────────

export interface FindLyricsOptions {
  /** Provider identifiers to query; all providers when unset. */
  allowedProviders?: string[];
  /** The Track's Apple id, when Track search came from iTunes. */
  appleTrackId?: number;
  /** The Track's length in seconds, to match it on iTunes when there is no Apple id. */
  durationSeconds?: number;
  /** The client's abort signal: aborting cancels the Paxsenix request and skips the fallback. */
  signal?: AbortSignal;
}

/**
 * Find lyrics for a Track. With an Apple Track id (and 'apple' allowed), Paxsenix is asked first;
 * when it has no lyrics, is down or its circuit is open, the parallel race of the other sources
 * runs as the fallback. Without an id, one iTunes Search looks for the Track first (by title,
 * artist and duration); when iTunes is down or nothing matches, only the race runs, as if
 * Paxsenix had not been asked.
 *
 * A failed fallback only means "not found" when Paxsenix said so too (or was not asked): after a
 * Paxsenix outage the Track may still have lyrics there, so the failure must stay retryable.
 *
 * @param {string} title - The Track title.
 * @param {string} artistName - The artist name.
 * @param {FindLyricsOptions} [options] - Allowed providers and the Track's Apple id.
 * @returns {Promise<string>} A promise resolving to the Track's lyrics.
 */
export async function findLyrics(
  title: string,
  artistName: string,
  {
    allowedProviders,
    appleTrackId: givenAppleTrackId,
    durationSeconds,
    signal,
  }: FindLyricsOptions = {}
): Promise<string> {
  const isEnabled = (provider: string) => !allowedProviders || allowedProviders.includes(provider);
  const appleTrackId =
    givenAppleTrackId ??
    (isEnabled('apple')
      ? await resolveAppleTrackId(title, artistName, { durationSeconds, signal })
      : undefined);
  if (appleTrackId === undefined || !isEnabled('apple')) {
    return raceLyrics(title, artistName, allowedProviders, appleTrackId);
  }

  const key = lyricsCacheKey(title, artistName, allowedProviders, appleTrackId);
  const cached = cacheGet(key);
  if (cached) return cached;

  let appleFailure: unknown;
  try {
    const lyrics = await fromApple(appleTrackId, signal);
    console.log(`[SUCCESS] Selected lyrics from source: Apple Music for Track ${appleTrackId}`);
    cacheSet(key, lyrics);
    return lyrics;
  } catch (error) {
    if (signal?.aborted) throw error;
    appleFailure = error;
    if (!(error instanceof LyricsNotFoundError)) {
      console.warn('[/lyrics] Apple Music failed:', error instanceof Error ? error.message : error);
    }
  }

  if (!RACE_PROVIDERS.some(isEnabled)) throw appleFailure;
  try {
    return await raceLyrics(title, artistName, allowedProviders, appleTrackId);
  } catch (raceFailure) {
    if (appleFailure instanceof LyricsNotFoundError) throw raceFailure;
    throw new Error('Apple Music was unavailable and no other source found the lyrics', {
      cause: raceFailure,
    });
  }
}

/**
 * Find lyrics for a song by querying multiple sources in parallel.
 * Returns the first successful result.
 *
 * @param {string} title - The song title.
 * @param {string} artistName - The artist name.
 * @param {string[]} [allowedProviders] - Optional list of allowed provider identifiers.
 * @param {number} [appleTrackId] - The Track's Apple id, which only keys the cache here.
 * @returns {Promise<string>} A promise resolving to the song lyrics.
 */
function raceLyrics(
  title: string,
  artistName: string,
  allowedProviders?: string[],
  appleTrackId?: number
): Promise<string> {
  const key = lyricsCacheKey(title, artistName, allowedProviders, appleTrackId);
  const cached = cacheGet(key);
  if (cached) return Promise.resolve(cached);

  const controller = new AbortController();
  const { signal } = controller;

  const logError = (source: string, err: unknown) => {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (!signal?.aborted && errMsg !== 'Aborted' && errMsg !== 'Aborted before start') {
      console.warn(`[/lyrics] ${source} failed:`, errMsg);
    }
    throw err;
  };

  /**
   * Helper to check if a specific provider is enabled under the allowedProviders list.
   * If allowedProviders is undefined, all providers are enabled by default.
   */
  const isEnabled = (provider: string): boolean => {
    if (!allowedProviders) return true;
    return allowedProviders.includes(provider.toLowerCase());
  };

  const promises = [];

  if (isEnabled('genius')) {
    promises.push(
      fromGenius(title, artistName, signal).then((l) => ({ source: 'Genius', lyrics: l }))
      // .catch((err) => logError('Genius', err))
    );
  }

  if (isEnabled('ovh')) {
    promises.push(
      new Promise<{ source: string; lyrics: string }>((resolve, reject) => {
        if (signal?.aborted) {
          return reject(new Error('Aborted before start'));
        }

        let timeoutId: NodeJS.Timeout | undefined = undefined;

        const onAbort = () => {
          if (timeoutId) clearTimeout(timeoutId);
          reject(new Error('Aborted'));
        };

        signal?.addEventListener('abort', onAbort);

        timeoutId = setTimeout(() => {
          if (signal?.aborted) {
            signal.removeEventListener('abort', onAbort);
            return reject(new Error('Aborted before start'));
          }
          fromOvh(title, artistName, signal)
            .then((l) => {
              signal.removeEventListener('abort', onAbort);
              resolve({ source: 'lyrics.ovh', lyrics: l });
            })
            .catch((err) => {
              signal.removeEventListener('abort', onAbort);
              reject(err);
            });
        }, 2000);
      })
      // .catch((err) => logError('lyrics.ovh', err))
    );
  }

  if (isEnabled('azlyrics')) {
    promises.push(
      fromAZLyrics(title, artistName, signal).then((l) => ({ source: 'AZLyrics', lyrics: l }))
      // .catch((err) => logError('AZLyrics', err))
    );
  }

  if (isEnabled('parolesnet')) {
    promises.push(
      fromParolesNet(title, artistName, signal).then((l) => ({ source: 'Paroles.net', lyrics: l }))
      // .catch((err) => logError('Paroles.net', err))
    );
  }

  if (isEnabled('lyricsmania')) {
    promises.push(
      fromLyricsMania(title, artistName, signal).then((l) => ({ source: 'LyricsMania', lyrics: l }))
      // .catch((err) => logError('LyricsMania', err))
    );
  }

  if (isEnabled('letras')) {
    promises.push(
      fromLetras(title, artistName, signal).then((l) => ({ source: 'Letras', lyrics: l }))
      // .catch((err) => logError('Letras', err))
    );
  }

  if (isEnabled('lrclib')) {
    promises.push(
      fromLrclib(title, artistName, signal).then((l) => ({ source: 'LRCLIB', lyrics: l }))
    );
  }

  // if (isEnabled('lyricscom')) {
  //   promises.push(
  //     fromLyricsCom(title, artistName, signal).then((l) => ({ source: 'Lyrics.com', lyrics: l }))
  //   );
  // }

  // If no providers are matched / enabled, reject immediately
  if (promises.length === 0) {
    return Promise.reject(new Error('No valid providers enabled'));
  }

  // If title has parentheses/brackets, also try without them
  if (/\(.*\)/.test(title) || /\[.*\]/.test(title)) {
    const cleanTitle = title
      .replace(/\(.*\)/g, '')
      .replace(/\[.*\]/g, '')
      .trim();
    promises.push(
      raceLyrics(cleanTitle, artistName, allowedProviders, appleTrackId).then((l) => ({
        source: 'Fallback (Clean Title)',
        lyrics: l,
      }))
    );
  }

  // If artist contains separators (feat., &, /), try with just the primary artist
  const primary = primaryArtist(artistName);
  if (primary && primary.length > 1 && primary !== artistName) {
    promises.push(
      raceLyrics(title, primary, allowedProviders, appleTrackId).then((l) => ({
        source: 'Fallback (Primary Artist)',
        lyrics: l,
      }))
    );
  }

  return Promise.any(promises)
    .then(({ source, lyrics }) => {
      controller.abort();
      console.log(
        `[SUCCESS] Selected lyrics from source: ${source} for "${title}" - "${artistName}"`
      );
      cacheSet(key, lyrics);
      return lyrics;
    })
    .catch((err) => {
      controller.abort(); // Clean up on overall failure too
      throw err;
    });
}

// ── GET Route Handler ────────────────────────────────────────

/**
 * GET route handler to retrieve structured lyrics for a given song.
 * Signed-in callers only (401 otherwise), so strangers can't use this as a free proxy.
 *
 * @param {NextRequest} request - The incoming Next.js request containing the artist and title query parameters.
 * @returns {Promise<NextResponse>} JSON response containing the parsed and annotated lyrics, or an error response.
 */
export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Sign in to get lyrics' }, { status: 401 });
  }

  const artist = request.nextUrl.searchParams.get('artist');
  const title = request.nextUrl.searchParams.get('title');

  if (!artist || !title) {
    return NextResponse.json({ error: 'Missing artist or title parameters' }, { status: 400 });
  }

  // Parse the "?providers=" query parameter to selectively query specific sources
  const providersParam = request.nextUrl.searchParams.get('providers');
  let allowedProviders: string[] | undefined = undefined;
  if (providersParam) {
    // Split input values, normalize to lowercase and trim spaces
    allowedProviders = providersParam.split(',').map((p) => p.trim().toLowerCase());

    // Check if the user specified any completely invalid provider names
    const invalidProviders = allowedProviders.filter((p) => !VALID_PROVIDERS.includes(p));

    // If ALL requested providers are invalid, return a 400 Bad Request to help developers fix typos
    if (invalidProviders.length > 0 && invalidProviders.length === allowedProviders.length) {
      return NextResponse.json(
        {
          error: `Invalid provider(s): ${invalidProviders.join(', ')}. Supported providers are: ${VALID_PROVIDERS.join(', ')}`,
        },
        { status: 400 }
      );
    }

    // Filter out unrecognized providers, keeping only the valid ones for query execution
    allowedProviders = allowedProviders.filter((p) => VALID_PROVIDERS.includes(p));
  }

  // Only a positive integer is an Apple Track id; anything else is ignored.
  const appleTrackId = parseAppleId(request.nextUrl.searchParams.get('appleTrackId'));
  // The Track's length in whole seconds; anything but a positive integer is ignored.
  const durationText = request.nextUrl.searchParams.get('duration')?.trim() ?? '';
  const durationSeconds = /^[1-9]\d{0,5}$/.test(durationText) ? Number(durationText) : undefined;

  try {
    const rawLyrics: string = await findLyrics(title, artist, {
      allowedProviders,
      appleTrackId,
      durationSeconds,
      signal: request.signal,
    });

    // Parse raw lyrics into structured lines
    const lines = rawLyrics.split('\n').filter((line: string) => line.trim() !== '');

    const lyricsData = lines.map((line: string, index: number) => {
      const trimmed = line.trim();
      const isSectionHeader = /^\[.*\]$/.test(trimmed);

      return {
        number: String(index + 1).padStart(2, '0'),
        text: isSectionHeader ? '' : trimmed,
        ...(isSectionHeader ? { annotation: trimmed } : {}),
      };
    });

    // Filter out empty text lines (section headers become annotation-only)
    const lyrics = lyricsData.filter(
      (l: { text: string; annotation?: string }) => l.text !== '' || l.annotation
    );

    return NextResponse.json({
      lyrics,
      title,
      artist,
      fullTitle: `${artist} - ${title}`,
    });
  } catch (error) {
    // 404 tells the user to choose another Track, 500 that retrying may help.
    if (saysLyricsDoNotExist(error)) {
      return NextResponse.json({ error: 'Lyrics not found' }, { status: 404 });
    }
    console.error('Failed to fetch lyrics:', error);
    return NextResponse.json({ error: 'Failed to fetch lyrics' }, { status: 500 });
  }
}
