# 8. Apple iTunes + Paxsenix primary Intake chain with per-step fallback

Date: 2026-12-18

## Status

Accepted

## Context

Semant_OS currently runs Intake across three disconnected sources: MusicBrainz for artists (`app/api/artists/search/route.ts`), `lyrics.ovh` (Deezer proxy) for Tracks (`lib/track-search.ts`), and a 6-provider HTML-scraping `Promise.any` race for lyrics (`app/api/songs/lyrics/route.ts`). Because the three steps share no catalog identifiers, lyrics lookups rely on fuzzy string matching and brittle scrapers.

Research (`docs/research/2026-12-18-apple-music-lyrics-research.md`) established that Apple's official Apple Music API exposes no public lyrics endpoint (only `hasLyrics: boolean`), whereas chaining Apple's public iTunes Search API (`artistId` → `trackId`) with the Paxsenix Apple Music lyrics proxy (`https://lyrics.paxsenix.org/apple-music/lyrics?id=<trackId>`) provides exact ID-based lookups and clean plain-text lyrics with `[Intro]`/`[Verse]`/`[Chorus]` section headers. However, Paxsenix is an unofficial third-party proxy with no SLA and can return `503` or go down independently of iTunes.

## Decision

1. **Make iTunes + Paxsenix the primary Intake chain.**
   - **Artist search (`/api/artists/search`):** Query iTunes Search (`entity=musicArtist`, returning `artistId` and `artistName`).
   - **Track search (`/api/songs/search`):** Query iTunes Search (`entity=song`, returning `trackId`, `artistId`, and `mzstatic.com` album art). Artist selection remains optional; when an iTunes Artist is picked and Title is blank, query iTunes `/lookup?id=<artistId>&entity=song` for that artist's catalog; when a Title is also typed, search iTunes songs and prioritize/filter by `artistId`.
   - **Lyrics retrieval (`/api/songs/lyrics`):** Accept an optional `appleTrackId` parameter from Intake. When present, fetch lyrics directly from Paxsenix (`?id=<appleTrackId>`, base URL configurable via env var).
   - **Default iTunes storefront:** Default to `country=br` (prioritizing the Brazilian catalog, configurable via env var).
2. **Fall back independently per step, silently.**
   - Artist search falls back to MusicBrainz.
   - Track search falls back to `lyrics.ovh` (Deezer).
   - Lyrics retrieval falls back to the existing 6-provider `Promise.any` race **plus LRCLIB** (`lrclib.net/api/get` and `/search`) as a fast, no-scrape fallback provider. If `appleTrackId` is absent (for example, because Track search fell back to Deezer), skip Paxsenix and go straight to the fallback layer.
   - Fallbacks happen silently on the server (logged server-side only, with no UI badge or mode switch).
3. **Resilience policy before fallback.**
   - Use a fast server-side retry (1 retry with ~3 s timeout) before immediately falling back within the same request.
   - Protect Paxsenix (and iTunes) with an in-memory 3-strike circuit breaker (~5 min cooldown after 3 consecutive upstream failures) so outages do not add retry latency to every request.
4. **Keep the plain-text Verse Selection contract.**
   - Extract only the `plain` field from Paxsenix (which already includes `[Verse]`/`[Chorus]` headers compatible with the existing `/^\[.*\]$/` parser). Do not store or surface synced timestamps (`lrc`/`ttml`), `songwriters`, or Apple `translations`, keeping `LyricsModal` and `prisma/schema.prisma` unchanged.

## Considered Options

- **Official Apple Music API / MusicKit.** Not possible for lyrics — `Songs.Attributes` only exposes `hasLyrics: boolean` and has no lyrics endpoint or relationship.
- **Self-hosted `amp-api.music.apple.com` fetcher.** Rejected. Requires a paid Apple Music subscriber's `media-user-token` cookie, which expires periodically and violates Apple's Terms of Service if shared across users.
- **Calling `apple-lrc-downloader.vercel.app` directly.** Rejected as primary because it is a double-hop Vercel wrapper over Paxsenix with no added benefit once iTunes Search is called directly; the configurable base URL env var still allows swapping in a compatible proxy if needed.
- **All-or-nothing chain switch on failure.** Rejected. If Paxsenix is down while iTunes is healthy, keeping the iTunes Artist/Track and falling back only the Lyrics step preserves a smoother UX.
- **Strict 3x per-request retry without a circuit breaker.** Rejected. Three serial retries on a hanging `503` would stall Intake for 10–15 s on every request during an outage.

## Consequences

- `next.config.ts` must whitelist Apple's `*.mzstatic.com` image host alongside the existing Deezer CDN hosts (`cdn-images.dzcdn.net`, `api.deezer.com`) so both primary and fallback album covers render via `next/image`.
- `TrackSearchResult` needs an optional `appleTrackId` (or source tag) so Intake knows when to pass `appleTrackId` to `/api/songs/lyrics` and when to skip Paxsenix (e.g., Deezer fallback results or `TOUR_PRESET_TRACK`).
- The in-memory circuit breaker is per serverless instance (matching the existing in-memory lyrics LRU cache in `app/api/songs/lyrics/route.ts`).
- `country=br` prioritizes Brazilian releases; if a niche US/JP/KR-only track is missing in the BR storefront, fallback providers still cover it (and the storefront can be tuned via env var).
- Existing legacy providers (MusicBrainz, `lyrics.ovh`, and the 6 lyrics scrapers) remain maintained as the fallback layer, augmented with LRCLIB.

## Amendment (2026-12-18)

Live testing after the first rollout changed three parts of the decision.

**Context.** iTunes Search only matches whole words, so search-as-you-type failed: "jão coinc" found 0 Tracks, "Coinc" found unrelated ones, and "Coincidências" only appeared once fully typed. Deezer, through `lyrics.ovh`, matches partial words. Separately, Paxsenix answered `503 {"message":"Lyrics service busy; retry later"}` persistently for some Tracks ("The Fate of Ophelia", "Coincidências"); the retry never helped and only delayed the fallback by several seconds.

**Changes.**

1. **Track search order is reversed.** `lyrics.ovh` (Deezer) is the primary Track search again and iTunes is the fallback, used when `lyrics.ovh` fails (non-2xx, network error, unreadable body or one without a Track list). A healthy `lyrics.ovh` answer with no Tracks is final. The iTunes path is unchanged (artist Lookup, `artistId` filtering, `appleTrackId`, mzstatic covers) and also serves a query with only an Apple artist ID, which `lyrics.ovh` can't search. Both sources now give each Track an optional `durationSeconds` (Deezer `duration`; iTunes `trackTimeMillis / 1000`, rounded). Artist search stays on iTunes first.
2. **The Apple Track id is resolved at lyrics time.** `/api/songs/lyrics` accepts an optional `duration` (positive integer seconds; anything else is ignored). When `appleTrackId` is absent and `'apple'` is enabled, the route runs one iTunes Search (`term` = primary artist + title without its featured part, `entity=song`, the storefront) and takes the first song that matches on all of:
   - **title:** equal after removing a `(feat. …)`, `(ft. …)`, `(with …)` or `[feat. …]` part and normalizing case, accents and whitespace. Other brackets still have to match exactly, so "Die With A Smile (Acoustic)" does not match "Die With A Smile";
   - **artist:** the requested artist is Apple's artist credit or the first artist credited in it (split on `&`, `,`, `feat.`, `x` and the like), since Apple credits collaborations in the artist field;
   - **duration:** within 3 s, when `duration` was given.

   Measured pairs: Deezer "Lady Gaga" / "Die With A Smile" / 250 s matches Apple "Lady Gaga & Bruno Mars" / "Die With A Smile" / 252 s; Deezer "Taylor Swift" / "Fortnight" / 228 s matches Apple "Taylor Swift" / "Fortnight (feat. Post Malone)" / 229 s; Deezer "Anitta" / "Envolver" / 193 s matches Apple "Anitta" / "Envolver" / 194 s. If iTunes is unavailable or nothing matches, Paxsenix is skipped and the fallback race runs as when no id is given. That is not a Paxsenix outage: a failed race still answers `404` when the sources say the lyrics don't exist. A resolved id keys the lyrics cache like an explicit one. Intake sends `duration` whenever the picked Track has one.

3. **A Paxsenix 503 is not retried.** It still fails the request and counts as a circuit-breaker strike. Other transient failures (timeout, network error, 429, other 5xx) keep their single retry, and iTunes behaviour is unchanged.

**Considered.** Keeping iTunes first and adding prefix matching on our side was rejected: iTunes returns nothing to filter for a partial word. Matching on title alone was rejected because Apple puts featured artists in the title ("Fortnight (feat. Post Malone)") or the artist credit ("Lady Gaga & Bruno Mars") where Deezer does not, and version brackets ("(Acoustic)", "(Ao Vivo)") are different Tracks with different lyrics.

**Consequences.** Every lyrics request without an `appleTrackId` costs one extra iTunes Search (3 s per attempt, behind the iTunes circuit breaker). Most Intake Tracks now come from Deezer, so Apple lyrics depend on that match: a Track Apple lists under another title or artist falls back to the race.
