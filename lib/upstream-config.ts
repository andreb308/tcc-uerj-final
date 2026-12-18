// Optional environment settings for the iTunes / Paxsenix intake chain (ADR 0008). Read at call
// time, so tests and deployments can override them through the environment.

type Env = Record<string, string | undefined>;

const DEFAULT_ITUNES_STOREFRONT = 'br';
const DEFAULT_APPLE_LYRICS_BASE_URL = 'https://lyrics.paxsenix.org';

/** iTunes Search/Lookup `country` parameter (`ITUNES_STOREFRONT`, default `br`). */
export function itunesStorefront(env: Env = process.env): string {
  return env.ITUNES_STOREFRONT?.trim().toLowerCase() || DEFAULT_ITUNES_STOREFRONT;
}

/**
 * Base URL of the Apple Music lyrics proxy (`APPLE_LYRICS_BASE_URL`, default Paxsenix), without a
 * trailing slash. Lyrics are requested as `<base>/apple-music/lyrics?id=<appleTrackId>`.
 */
export function appleLyricsBaseUrl(env: Env = process.env): string {
  return env.APPLE_LYRICS_BASE_URL?.trim().replace(/\/+$/, '') || DEFAULT_APPLE_LYRICS_BASE_URL;
}
