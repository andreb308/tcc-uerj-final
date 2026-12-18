import { itunesStorefront } from '@/lib/upstream-config';
import { fetchUpstream } from '@/lib/upstream-resilience';

// Apple's public iTunes Search and Lookup APIs, the primary Intake upstream (ADR 0008). Shared by
// artist search and Track search, so both go through the same resilience and storefront.

const ITUNES_API_BASE = 'https://itunes.apple.com';
// Fetch more than callers show, so filtering and deduplication still leave enough results.
const ITUNES_LIMIT = '25';

/** One record of an iTunes Search or Lookup answer: an artist, or a Track (`kind: 'song'`). */
export interface ItunesRecord {
  wrapperType: string;
  kind?: string;
  trackId?: number;
  artistId?: number;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  /** The Track's length in milliseconds. */
  trackTimeMillis?: number;
}

interface ItunesResponse {
  resultCount: number;
  results: ItunesRecord[];
}

export interface ItunesRequestOptions {
  /** The client's abort signal: aborting cancels the upstream request without a strike. */
  signal?: AbortSignal;
  /** Defaults to the global fetch, looked up at call time. */
  fetchImpl?: typeof fetch;
}

/**
 * The records iTunes answers for `endpoint` with `params`, in the configured storefront and with
 * the shared result limit. Rejects with UpstreamUnavailableError when iTunes is down (after the
 * retry, or circuit open), with an Error when it answers anything but a 2xx, and with the abort
 * error when the client aborted.
 */
export async function itunesRecords(
  endpoint: 'search' | 'lookup',
  params: Record<string, string>,
  { signal, fetchImpl = globalThis.fetch }: ItunesRequestOptions = {}
): Promise<ItunesRecord[]> {
  const query = new URLSearchParams({
    ...params,
    country: itunesStorefront(),
    limit: ITUNES_LIMIT,
  });
  const res = await fetchUpstream('itunes', `${ITUNES_API_BASE}/${endpoint}?${query}`, {
    init: { signal, cache: 'no-store' },
    fetchImpl,
  });
  if (!res.ok) throw new Error(`iTunes ${endpoint} responded with ${res.status}`);
  const data: ItunesResponse = await res.json();
  return data.results ?? [];
}
