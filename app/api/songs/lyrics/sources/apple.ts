import { itunesRecords, type ItunesRecord } from '@/lib/itunes';
import { appleLyricsBaseUrl } from '@/lib/upstream-config';
import { fetchUpstream } from '@/lib/upstream-resilience';
import { cleanLyrics, deburr, LyricsNotFoundError, primaryArtist } from '../helpers';

/**
 * Apple Music lyrics for an exact Apple Track id, through the Paxsenix proxy (ADR 0008). Only the
 * `plain` field is used: it already carries `[Intro]`/`[Verse]`/`[Chorus]` header lines.
 *
 * Rejects with LyricsNotFoundError when Paxsenix answers 404 or has no plain lyrics (an
 * instrumental, say), and with UpstreamUnavailableError when it is down or its circuit is open.
 */
export async function fromApple(appleTrackId: number, signal?: AbortSignal): Promise<string> {
  const url = `${appleLyricsBaseUrl()}/apple-music/lyrics?id=${appleTrackId}`;
  const res = await fetchUpstream('paxsenix', url, {
    init: { signal, headers: { Accept: 'application/json' }, cache: 'no-store' },
  });
  if (res.status === 404) throw new LyricsNotFoundError(`Paxsenix has no Track ${appleTrackId}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} from Paxsenix`);

  const body: unknown = await res.json();
  const plain =
    body && typeof body === 'object' && 'plain' in body && typeof body.plain === 'string'
      ? body.plain
      : '';
  if (plain.trim() === '') {
    throw new LyricsNotFoundError(`Paxsenix has no plain lyrics for Track ${appleTrackId}`);
  }
  return cleanLyrics(plain);
}

// ── Apple Track id resolution ────────────────────────────────

/** Most seconds a Track's length may differ between Deezer and Apple (measured: 1–2 s). */
const DURATION_TOLERANCE_SECONDS = 3;

/** A featured-artist part of a title: "(feat. X)", "(ft. X)", "(with X)", "[feat. X]"... */
const FEATURE_PART = /\s*[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi;

/** Case, accents and whitespace don't tell Tracks apart. */
function normalizeName(text: string): string {
  return deburr(text).toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The title without its featured-artist part, normalized. Other brackets stay: "(Acoustic)". */
function bareTitle(title: string): string {
  return normalizeName(title.replace(FEATURE_PART, ''));
}

/** Apple's first credited artist: "Lady Gaga & Bruno Mars" and "Lady Gaga x Bruno Mars" give
 * "Lady Gaga". */
function firstCreditedArtist(artistName: string): string {
  return primaryArtist(artistName.split(/\s+x\s+/i)[0]);
}

/**
 * Answers iTunes already gave, by artist, title and length: the Apple Track id, or null for "no
 * match". Reopening a Track's lyrics then spends no iTunes request (about 20 a minute per IP are
 * allowed). Outages are not remembered, so the next request asks again. Per server instance, like
 * the lyrics cache.
 */
const resolved = new Map<string, number | null>();
const RESOLVED_MAX = 500;

function remember(key: string, appleTrackId: number | null): void {
  resolved.delete(key);
  resolved.set(key, appleTrackId);
  if (resolved.size > RESOLVED_MAX) resolved.delete(resolved.keys().next().value!);
}

/** Forgets every remembered answer. For tests, so one test's iTunes answer never leaks into another. */
export function resetResolvedAppleTrackIds(): void {
  resolved.clear();
}

export interface ResolveAppleTrackIdOptions {
  /** The Track's length in seconds; when unset, length is not compared. */
  durationSeconds?: number;
  /** The client's abort signal: aborting rejects with the abort error. */
  signal?: AbortSignal;
}

/**
 * The Apple Track id of a Track known only by artist and title (a Deezer Track), from one iTunes
 * Search. The first result counts when all of these hold:
 *
 * - title: equal once a featured-artist part is removed and case, accents and whitespace are
 *   normalized, so "Fortnight" matches "Fortnight (feat. Post Malone)", but "Die With A Smile
 *   (Acoustic)" does not match "Die With A Smile";
 * - artist: the requested artist (or its primary artist) is Apple's artist credit or the first
 *   artist credited in it, so "Lady Gaga" matches "Lady Gaga & Bruno Mars";
 * - duration: within 3 seconds, when `durationSeconds` is given.
 *
 * Resolves `undefined` when nothing matches or iTunes can't answer (down, circuit open, error
 * status): the caller then skips Paxsenix. Rejects only with the abort error.
 */
export async function resolveAppleTrackId(
  title: string,
  artistName: string,
  { durationSeconds, signal }: ResolveAppleTrackIdOptions = {}
): Promise<number | undefined> {
  const memoKey = [normalizeName(artistName), normalizeName(title), durationSeconds ?? ''].join(
    '\n'
  );
  const known = resolved.get(memoKey);
  if (known !== undefined) return known ?? undefined;

  const artist = primaryArtist(artistName) || artistName;
  const term = `${artist} ${title.replace(FEATURE_PART, '')}`.replace(/\s+/g, ' ').trim();
  let records: ItunesRecord[];
  try {
    records = await itunesRecords('search', { term, entity: 'song' }, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn(
      '[/lyrics] Apple Track id lookup failed:',
      error instanceof Error ? error.message : error
    );
    return undefined;
  }

  const wantedTitle = bareTitle(title);
  const wantedArtists = new Set([normalizeName(artistName), normalizeName(artist)]);
  const match = records.find((record) => {
    if (record.wrapperType !== 'track' || record.kind !== 'song') return false;
    if (record.trackId === undefined || !record.trackName || !record.artistName) return false;
    if (bareTitle(record.trackName) !== wantedTitle) return false;
    const credits = [record.artistName, firstCreditedArtist(record.artistName)].map(normalizeName);
    if (!credits.some((credit) => wantedArtists.has(credit))) return false;
    if (durationSeconds === undefined) return true;
    if (record.trackTimeMillis === undefined) return false;
    return Math.abs(record.trackTimeMillis / 1000 - durationSeconds) <= DURATION_TOLERANCE_SECONDS;
  });
  remember(memoKey, match?.trackId ?? null);
  return match?.trackId;
}
