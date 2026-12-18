import { appleLyricsBaseUrl } from '@/lib/upstream-config';
import { fetchUpstream } from '@/lib/upstream-resilience';
import { cleanLyrics, LyricsNotFoundError } from '../helpers';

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
