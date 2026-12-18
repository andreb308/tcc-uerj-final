# Spec: Chain Intake through Apple iTunes and Paxsenix with per-step fallback

Issue: [andreb308/tcc-uerj-final#19](https://github.com/andreb308/tcc-uerj-final/issues/19)

> **Amended 2026-12-18** (see ADR 0008, "Amendment"): iTunes Search only matches whole words, so search-as-you-type found nothing until a title was complete ("jão coinc" → 0 results). Track search now runs on `lyrics.ovh` (Deezer) first with iTunes as the fallback; the lyrics route finds the Apple Track id on iTunes itself when none is given; and a Paxsenix `503` is not retried. The sections below describe the amended behaviour.

## Problem Statement

Intake currently pulls artists, Tracks, and lyrics from three disconnected services: MusicBrainz for artists, a Deezer proxy for Tracks, and a six-provider HTML-scraping race for lyrics. Because none of these steps share a catalog identifier:

- Picking an artist does not tie Track search to that artist's actual catalog; it only prepends text to a free-form query.
- Lyrics retrieval relies on fuzzy artist/title string matching across fragile scraped websites, which frequently mis-match remixes, non-Latin titles, or regional releases, and often return messy formatting without clear verse/chorus section headers.
- HTML scrapers break unpredictably under anti-bot blocks or markup changes, leaving users waiting on timeouts or stuck without lyrics for tracks that have official lyrics on Apple Music.

## Solution

Chain the entire Intake flow through Apple's catalog as the primary path while keeping every existing service as a silent, automatic per-step safety net:

- **Artist selection** queries Apple's public iTunes Search catalog (defaulting to the Brazilian storefront) and passes the chosen artist's Apple identifier into Track selection.
- **Track selection** queries Deezer (through `lyrics.ovh`) first, because it matches partial words while the user types, returning Deezer album covers and each Track's length. When `lyrics.ovh` fails, it falls back to Apple's public iTunes catalog — listing the picked artist's catalog directly when no title is typed yet, prioritizing that artist's Tracks when a title is typed, and supporting title-only search when no artist is picked — returning Apple album covers and the exact Apple Track identifier.
- **Lyrics retrieval** sends the exact Apple Track identifier to the Paxsenix Apple Music lyrics proxy to retrieve clean plain-text lyrics with native `[Intro]`, `[Verse]`, and `[Chorus]` section headers that fit the existing Verse Selection modal without any UI or database changes. For a Deezer Track, which carries no Apple identifier, the lyrics route first finds it with one iTunes Search, matching title, artist and length.
- **Per-step silent fallback** guarantees resilience: if any upstream fails, times out, or goes down, that step retries once quickly (except a Paxsenix `503`, which never recovered on retry) and immediately falls back within the same request — Artist to MusicBrainz, Track to iTunes, and Lyrics to the existing six-provider race augmented with LRCLIB — while a three-strike circuit breaker prevents outages from slowing down subsequent requests.

## User Stories

**Artist selection (iTunes primary)**

1. As a signed-in user, I want typing an artist name at Intake to search Apple's catalog first, so that artist names align with the Tracks and lyrics I will choose next.
2. As a signed-in user in Brazil, I want artist searches to default to the Brazilian storefront, so that Brazilian artists and local spellings rank accurately.
3. As a signed-in user, I want duplicate artist names collapsed case-insensitively to a concise top-five list, so that the dropdown stays easy to scan.
4. As a signed-in user, I want picking an artist from Apple's catalog to carry its catalog identity into Track search, so that Track results match the exact artist I picked rather than a lookalike name.
5. As a signed-in user, I want editing the artist text after picking an artist to clear the old catalog identity, so that my new text is searched freely without stale artist filtering.
6. As a signed-in user, I want artist search to remain completely optional, so that I can still jump straight to typing a Track title when I prefer.

**Track selection (Deezer primary, iTunes fallback & Artist chaining)**

7. As a signed-in user, I want picking an Apple artist while leaving the title blank to list Tracks from that exact artist's catalog, so that I can browse their releases directly.
8. As a signed-in user, I want typing a title after picking an Apple artist to prioritize Tracks by that artist, so that covers and unrelated Tracks with the same title do not drown out the artist I chose.
9. As a signed-in user, I want collaborations or featured Tracks that are credited under another artist identifier to still appear if no exact artist-identifier match exists, so that picking an artist never hides valid collaborations.
10. As a signed-in user, I want searching by title alone (without picking an artist) to work just as smoothly as before.
11. As a signed-in user, I want duplicate releases of the same Track (single, standard album, deluxe edition) collapsed to one entry, so that my Track dropdown is not cluttered with identical songs.
12. As a signed-in user, I want each iTunes Track to display its album cover in the picker and on the resulting Analysis Report, so that I can visually confirm I picked the right Track.
13. As a signed-in user, I want picking an iTunes Track to preserve all existing Intake guarantees (filling in artist and title, clearing any previous Verse Selection, keeping Verse Selection when re-picking the same Track), so that Intake remains predictable and safe.

**Lyrics retrieval (Paxsenix primary & Verse Selection)**

14. As a signed-in user, I want picking an iTunes Track to fetch its official Apple Music lyrics using the exact Apple Track identifier, so that I get the right version of the Track without fuzzy-matching errors.

15. As a signed-in user, I want Apple Music section headers such as `[Intro]`, `[Verse]`, `[PreChorus]`, and `[Chorus]` rendered as non-selectable section annotations in the Verse Selection dialog, so that I can navigate and select stanzas cleanly.
16. As a signed-in user, I want international and non-Latin Tracks (such as Portuguese, English, Japanese, and Korean releases) to return clean, accurately structured lyrics, so that multilingual semantic analysis starts from reliable text.
17. As a signed-in user, I want repeated requests for the same Track to return cached lyrics promptly, so that reopening the Verse Selection dialog feels instant.

**Per-step silent fallback**

18. As a signed-in user, I want artist search to fall back silently to MusicBrainz when iTunes Search fails, so that an iTunes hiccup never blocks me from searching artists.
19. As a signed-in user, I want picking an artist returned by the MusicBrainz fallback to continue smoothly into Track search by artist name without sending an invalid identifier to iTunes, so that cross-provider chaining never errors out.
20. As a signed-in user, I want Track search to fall back silently to iTunes when the Deezer search service fails, so that I can still find Tracks and album covers during a Deezer outage.
21. As a signed-in user, I want picking a Deezer Track that Apple does not list (or while iTunes is down) to go straight to the fallback lyrics providers, so that I do not wait on an inapplicable Apple request, and a "lyrics not found" answer still means the sources found none.
22. As a signed-in user, I want lyrics retrieval to fall back silently to LRCLIB and the existing six-provider lyrics race when Paxsenix is down, times out, or has no lyrics for a Track, so that I still get lyrics whenever any source has them.
23. As a signed-in user, I want fallback transitions to stay invisible in the interface without technical banners or mode switches, so that Intake feels seamless regardless of which backend served my request.
24. As a signed-in user, I want a clear failure message with a retry option only when both primary and fallback services fail to respond, so that I know retrying may help.
25. As a signed-in user, I want a "lyrics not found" state only when both Apple (if applicable) and the fallback lyrics sources definitively confirm no lyrics exist, so that a temporary Paxsenix outage never falsely tells me a Track has no lyrics.

**Resilience, retries, and circuit breaking**

26. As a signed-in user, I want a transient primary failure to retry once quickly before falling back within the same request, so that brief network blips recover automatically without stalling the UI for many seconds.
27. As a signed-in user, I want an ongoing Paxsenix or iTunes outage to trigger a short-lived circuit breaker after three consecutive transient failures, so that subsequent searches skip the broken upstream immediately instead of waiting on timeouts.
28. As a signed-in user, I want a normal "no lyrics on Apple" response for an instrumental or obscure Track not to trip the circuit breaker, so that one missing song never disables Apple lyrics for other Tracks.
29. As a signed-in user, I want the circuit breaker to automatically probe the primary service again after its cooldown period expires, so that Semant_OS returns to the primary Apple chain as soon as the upstream recovers.

**LRCLIB fallback integration**

30. As a signed-in user, I want LRCLIB included in the lyrics fallback race alongside the existing providers, so that fallback lookups benefit from a fast, structured JSON lyrics API rather than relying solely on HTML scrapers.
31. As a signed-in user, I want LRCLIB to try an exact artist-and-title match first and fall back to a verified search query on 404, so that slight title punctuation differences still find the right lyrics.

**Configuration, security, and backwards compatibility**

32. As the project author, I want the Paxsenix lyrics base URL configurable via an environment variable, so that I can point Semant_OS at a mirror or replacement proxy without changing code.
33. As the project author, I want the iTunes storefront country code configurable via an environment variable (defaulting to Brazil), so that catalog priority can be tuned per deployment.
34. As the project author, I want server-side warning logs whenever a primary service retries, falls back, or opens its circuit breaker, so that I can diagnose upstream reliability issues.
35. As the project author, I want all three Intake endpoints to continue refusing signed-out callers with 401 before contacting iTunes, Paxsenix, LRCLIB, or any legacy provider, so that strangers cannot abuse Semant_OS as an open proxy.
36. As the project author, I want the existing album-cover backfill capability to remain compatible with the updated Track search interface, so that historical Analysis Reports can still be backfilled.
37. As a visitor taking the interactive homepage tour, I want the tour preset Track to continue displaying without triggering any network requests or breaking when it uses a legacy cover URL, so that the tour experience is unaffected.
38. As a developer, I want targeted `?providers=` selection on the lyrics endpoint to keep working (including the new Apple and LRCLIB providers), so that individual sources remain easy to test and debug.

**Amendment (2026-12-18): search-as-you-type and Apple ids at lyrics time**

39. As a signed-in user, I want Track results to appear while I am still typing a partial word (for example "jão coinc"), so that I can pick a Track without typing its full title.
40. As a signed-in user, I want picking a Deezer Track to still fetch its Apple Music lyrics when Apple lists the same Track (same title apart from a featured artist, same primary artist, length within 3 s), so that most Tracks get Apple's lyrics even though search runs on Deezer.
41. As a signed-in user, I want a different version of a Track (for example "(Acoustic)" or "(Ao Vivo)") never matched to the original on Apple, so that I never get the lyrics of another version.

## Implementation Decisions

This spec implements ADR 0008 (Apple iTunes + Paxsenix primary Intake chain with per-step fallback) and preserves all Intake invariants from Issue #14.

**Shared resilience & circuit breaker module**

- Introduce a lightweight, server-side in-memory resilience helper managing per-upstream circuit breakers (one for iTunes, one for Paxsenix) and a bounded retry helper.
- **Retry policy:** On a transient upstream failure (network error, timeout, HTTP 429, or 5xx), retry the primary request once, with a timeout per attempt (3 s for iTunes, 6 s for Paxsenix), before immediately falling back within the same HTTP request. **Exception:** a Paxsenix `503` (`{"message":"Lyrics service busy; retry later"}`) is not retried — Paxsenix answers it persistently for some Tracks and a retry never helped — but it still counts as a failed request (one strike).
- **Circuit breaker policy:** Track consecutive transient upstream failures per upstream. After 3 consecutive transient failures, open the circuit for 5 minutes (300,000 ms). While open, skip the primary upstream immediately with zero network latency and invoke the fallback. Once cooldown elapses, permit a probe request (half-open): success resets strikes to 0 and closes the circuit; another transient failure re-opens it for another cooldown window.
- **Non-strikes:** Client request aborts and definitive non-outage responses (such as a Paxsenix 404 or empty `plain` lyrics on an instrumental Track) must **not** trigger retries or increment circuit-breaker failure counts.
- Log concise server-side warnings on primary retry, fallback activation, circuit open, and circuit recovery.
- Expose a reset helper for automated tests so circuit state never leaks between test cases.

**Configuration (environment variables)**

- iTunes storefront country: optional environment variable defaulting to `br`.
- Apple lyrics proxy base URL: optional environment variable defaulting to `https://lyrics.paxsenix.org`, used to construct the Apple Music lyrics request (`?id=<appleTrackId>`).

**Artist search endpoint (`GET /api/artists/search`)**

- Preserves Clerk authentication check (returns `401` before any upstream call) and empty-query shortcut (`results: []`).
- **Primary (iTunes Search):** Query iTunes Search with `entity=musicArtist`, the configured storefront `country`, and a generous result limit so deduplication still yields up to 5 distinct artists.
- **Response shape:** Keep `{ results: Array<{ id: string; name: string; appleArtistId?: number }> }`. When served by iTunes, set `id` to the stringified Apple artist ID and include numeric `appleArtistId`. When served by the MusicBrainz fallback, omit `appleArtistId` so Intake never sends a MusicBrainz UUID to iTunes.
- **Deduplication:** Preserve case-insensitive deduplication by artist name, capped at 5 results.
- **Fallback trigger:** Fall back silently to MusicBrainz on upstream failure or open iTunes circuit breaker. A healthy `200 OK` from iTunes with zero matching artists returns `{ results: [] }` without hitting MusicBrainz. If both iTunes and MusicBrainz fail, return `500`.

**Track search module & endpoint (`GET /api/songs/search`)**

- Preserves Clerk authentication check (`401` before any upstream call) and empty-query shortcut.
- Extend the Track query contract with an optional numeric `artistId` (accepted as query parameter `artistId` on the search endpoint; ignored if non-numeric).
- Extend `TrackSearchResult` with an optional `appleTrackId?: number` (set when served by iTunes; omitted when served by `lyrics.ovh`) and an optional `durationSeconds?: number` (Deezer `duration`; iTunes `trackTimeMillis / 1000`, rounded).
- **Primary (`lyrics.ovh`, Deezer):** query `https://api.lyrics.ovh/suggest/<artist> <title>` (artist lowercased and prepended when given). Deezer matches partial words, so results show while the user types. A query with only an Apple `artistId` (no artist or title text) skips `lyrics.ovh`, which can't search by it, and goes to iTunes.
- **Fallback (iTunes):**
  - If `artistId` is provided and `title` is empty: query iTunes Lookup (`id=<artistId>&entity=song&country=<storefront>&limit=25`), keeping only actual song track records (filtering out the leading artist wrapper object).
  - If `artistId` is provided and `title` is non-empty: query iTunes Search (`term=<artist> <title>&entity=song&country=<storefront>&limit=25`), filtering to records matching `artistId` when at least one matches, and otherwise keeping the unfiltered iTunes song results so collaborations credited to another artist ID are not lost.
  - If `artistId` is absent: query iTunes Search (`term=<artist> <title>` or `<title>`, `entity=song`, `country=<storefront>`, `limit=25`).
- **Album covers:** Deezer covers from `lyrics.ovh`; for iTunes, derive `small`, `medium`, `big`, and `xl` cover URLs from `artworkUrl100` (scaling dimensions to 60, 250, 500, and 1000 px), or `null` when unavailable. The Next.js image remote patterns allow Apple's `*.mzstatic.com` hosts alongside the Deezer CDN hosts.
- **Deduplication:** Preserve existing deduplication across releases sharing normalized artist name and Track title (case- and whitespace-insensitive), keeping the first ranked release and capping at `limit` (default 5).
- **Fallback trigger:** Fall back silently to iTunes when `lyrics.ovh` answers a non-2xx status, fails at the network level, or answers a body that is unreadable or has no Track list. A healthy `200 OK` from `lyrics.ovh` with zero Tracks returns `[]` without calling iTunes. A client abort skips the fallback. If both `lyrics.ovh` and iTunes fail, return `500`.
- **Backfill compatibility:** Keep the shared Track search function signature backwards-compatible (`artistId` optional, `fetchImpl` injectable) so the album-cover backfill script continues working without changes.

**Intake client chaining**

- Keep Intake draft and search state aligned with Issue #14 while tracking an optional `appleArtistId` alongside `artistText`:
  - Selecting an artist suggestion sets `artistText` to the artist's name and sets `appleArtistId` to the suggestion's `appleArtistId` (or `undefined` if it came from the MusicBrainz fallback).
  - Any user edit in the artist input clears `appleArtistId`.
  - Selecting a Track fills in `artistText` and `titleText` from the Track without triggering a new search (unchanged from Issue #14) and keeps the selected Track (including its optional `appleTrackId`) as the single source of truth.
- Pass `artistId` to the Track search endpoint (and include it in the debounced query key) whenever `appleArtistId` is present; omit it otherwise.
- Pass `appleTrackId` to the lyrics endpoint whenever the selected Track has one (iTunes-fallback Tracks), and `duration` whenever it has `durationSeconds`; omit each otherwise, and never request lyrics during the tour.
- No visible fallback indicators, badges, or mode toggles in the UI.

**Lyrics retrieval endpoint (`GET /api/songs/lyrics`) & new providers**

- Preserves Clerk authentication check (`401` before any upstream call or cache lookup) and existing response shape (`{ lyrics, title, artist, fullTitle }`, with numbered lines and `/^\[.*\]$/` section annotations).
- Accept an optional positive numeric `appleTrackId` query parameter, and an optional `duration` (the Track's length in positive integer seconds; anything else is ignored). Include the Apple Track id (given or resolved) in the in-memory LRU cache key when present so ID-based and fallback lookups stay isolated in cache.
- **Apple Track id resolution:** when `appleTrackId` is absent and `'apple'` is enabled, run one iTunes Search through the shared iTunes client (`term` = primary artist + title with its featured part removed, `entity=song`, the storefront) and take the first song that matches on all of:
  - **title** — equal after removing a `(feat. …)`, `(ft. …)`, `(with …)` or `[feat. …]` part and normalizing case, accents and whitespace; other brackets such as `(Acoustic)` or `(Ao Vivo)` must still match exactly;
  - **artist** — the requested artist (normalized) equals Apple's `artistName` or its first credited artist (`artistName` split on `&`, `,`, `feat.`, `x` and the like);
  - **duration** — within 3 s of `duration`, when given.

  Measured examples: Deezer "Lady Gaga" / "Die With A Smile" / 250 s ↔ Apple "Lady Gaga & Bruno Mars" / "Die With A Smile" / 252 s; Deezer "Taylor Swift" / "Fortnight" / 228 s ↔ Apple "Taylor Swift" / "Fortnight (feat. Post Malone)" / 229 s; Deezer "Anitta" / "Envolver" / 193 s ↔ Apple "Anitta" / "Envolver" / 194 s. If iTunes is unavailable or nothing matches, skip Paxsenix and run the fallback race as when no id is given; an unresolved id is not a Paxsenix outage, so `404` semantics stay those of "Paxsenix not asked".

- Register `'apple'` and `'lrclib'` as valid provider names alongside the existing six providers so `?providers=` filtering supports them cleanly.
- **Primary sequential attempt (Apple / Paxsenix):**
  - Runs first (not raced against scrapers) **only when** an Apple Track id was given or resolved, `'apple'` is enabled, and the Paxsenix circuit breaker is closed.
  - Fetches `${APPLE_LYRICS_API_BASE}/apple-music/lyrics?id=${appleTrackId}` using the retry helper (1 retry, 6 s timeout per attempt; no retry on `503`).
  - Extracts only the `plain` field, applies existing lyrics cleaning, and returns it (native `[Intro]`/`[Verse]`/`[PreChorus]`/`[Chorus]` lines map directly into section annotations). Synced LRC/TTML timestamps, songwriters, and translations are ignored.
  - On HTTP 404 or a valid response with missing/blank `plain`, immediately fails with `LyricsNotFoundError` (no retry, no circuit-breaker strike) and proceeds to the fallback layer.
  - On transient upstream failure (timeout, network error, 429, 5xx), retries once (a `503` is not retried), records circuit-breaker strike on final failure, and proceeds to the fallback layer.
- **Fallback parallel race (LRCLIB + legacy 6 providers):**
  - Runs whenever no Apple Track id was given or resolved, Paxsenix's circuit is open, or Paxsenix did not return lyrics (unless the caller explicitly restricted `?providers=` to exclude fallback providers).
  - **LRCLIB source:** Queries `https://lrclib.net/api/get?artist_name=...&track_name=...` with a descriptive `User-Agent` header and standard fetch timeout. Returns cleaned `plainLyrics` when present. On HTTP `404` (or missing `plainLyrics` without an explicit instrumental match), falls back to `https://lrclib.net/api/search`, verifies the candidate artist and title with existing matching helpers, and returns cleaned `plainLyrics` or throws `LyricsNotFoundError`. Non-404 errors (429, 5xx, timeout, network) throw a retryable `Error`.
- **404 vs 500 error semantics:**
  - If Paxsenix failed due to a transient upstream error (or its circuit was open) and the fallback race also fails to return lyrics, answer `500` (retryable) rather than `404`, because the Track may have lyrics on Apple Music once the outage clears.
  - Answer `404` only when every attempted layer that ran definitively indicated no lyrics exist (preserving existing `saysLyricsDoNotExist` majority semantics across fallback providers when Paxsenix was either not applicable or definitively returned not-found).
- **No database schema changes:** `Report` and stored `Verse Selection` formatting remain unchanged.

## Testing Decisions

**What makes a good test here.** Test external behavior through HTTP route responses and user-visible Intake interactions — stubbing only network edges (`fetch`), Clerk auth, router, and timers. Do not assert against internal helper calls, private state variables, or provider-specific internals, so implementation modules can be refactored freely without rewriting tests.

**Seams to test (all existing — zero new seams needed):**

1. **Rendered Intake form** (prior art: existing Intake form tests using the shared render harness with faked Clerk, router, create-report action, and `fetch`):
   - Picking an iTunes artist suggestion sends `artistId` to Track search; typing over the artist clears `artistId` on the next search.
   - Picking a MusicBrainz fallback artist suggestion (no `appleArtistId`) does not send `artistId` to Track search.
   - Picking an iTunes Track passes `appleTrackId` (and `duration`, when it has one) to the lyrics request.
   - Picking a Deezer Track (no `appleTrackId`) requests lyrics without `appleTrackId`, with `duration` when it has `durationSeconds`.
   - All existing Intake form regression tests (Track switching, Verse Selection clearing, debounce, retry UI, tour preset, access lock) remain green.
2. **Artist search HTTP route (`GET /api/artists/search`)** (prior art: existing artist route test using `NextRequest`, `signInAs`, and stubbed global `fetch`):
   - Signed-out requests return `401` without contacting any upstream.
   - Primary iTunes `entity=musicArtist` search respects the default `br` storefront (and env override), deduplicates names case-insensitively, caps at 5 results, and includes `appleArtistId`.
   - Transient iTunes failure retries once, succeeds on retry, or falls back silently to MusicBrainz (omitting `appleArtistId`) when retries exhaust.
   - Three consecutive transient iTunes failures open the circuit breaker so the fourth request skips iTunes entirely and hits MusicBrainz immediately; after the 5-minute cooldown (via fake timers), iTunes is probed again and closes on success.
   - Healthy iTunes `200 OK` with empty results returns `[]` without calling MusicBrainz.
   - Returns `500` when both iTunes and MusicBrainz fail.
3. **Track search HTTP route (`GET /api/songs/search`) and shared Track search unit seam** (prior art: existing songs search route tests and Track search tests):
   - Signed-out requests return `401` without contacting any upstream.
   - `lyrics.ovh` is asked first by `artist title` and its Tracks come back with Deezer covers and `durationSeconds`, without calling iTunes; a healthy empty answer returns `[]` without calling iTunes.
   - Releases of the same Track collapse by normalized artist + title, capped at 5.
   - `lyrics.ovh` failing (error status, network error, unreadable body, body without a Track list) falls back to iTunes, whose Tracks carry `appleTrackId`, scaled `mzstatic.com` covers and `durationSeconds`.
   - In the iTunes fallback: Lookup (`artistId` without title) filters out artist wrappers; Search (`artistId` + title) filters by `artistId` when matches exist and keeps unfiltered matches when none do; a query with only `artistId` goes to iTunes Lookup directly; the retry, the 3-strike circuit breaker and its recovery behave as before.
   - A client abort during `lyrics.ovh` skips the iTunes fallback.
   - Returns `500` when both `lyrics.ovh` and iTunes fail.
   - Existing album-cover backfill tests continue to pass against the updated Track search contract.
4. **Lyrics HTTP route (`GET /api/songs/lyrics`)** (prior art: existing lyrics route tests using `NextRequest`, `signInAs`, and stubbed global `fetch`):
   - Signed-out requests return `401` even for cached Tracks without calling any upstream.
   - When `appleTrackId` is present, fetches Paxsenix directly (respecting custom base URL env var), parses `plain` including `[Intro]`/`[Verse]`/`[Chorus]` section annotations, caches by `appleTrackId`, and does not call fallback providers on success.
   - When Paxsenix returns `404` or empty `plain`, falls back immediately to LRCLIB + legacy race without retrying and without counting a circuit-breaker strike.
   - When Paxsenix fails transiently (5xx other than `503`, timeout), retries once, then falls back silently to LRCLIB + legacy race; a `503` "busy" falls back without a retry; 3 consecutive failed requests open the circuit breaker so subsequent requests skip Paxsenix during cooldown and probe again afterwards.
   - When `appleTrackId` is absent, one iTunes Search resolves it: the measured Deezer ↔ Apple pairs match and Paxsenix is asked with the resolved id; a different version ("(Acoustic)"), a length more than 3 s apart, another artist, or the requested artist credited only as a guest does not match; without a valid `duration` length is not compared; the resolved id keys the cache.
   - When no id is given and none is resolved (iTunes down or no match), or `?providers=` leaves Apple out, skips Paxsenix completely and runs the fallback race (LRCLIB + legacy providers), answering `404` when those sources found none.
   - LRCLIB `/api/get` happy path, `/api/get` 404 → `/api/search` verified match, `/api/search` no match (`LyricsNotFoundError`), and transient error handling.
   - Error status semantics: returns `404` when both Paxsenix (definitive not-found or absent) and fallback providers definitively confirm no lyrics; returns `500` when Paxsenix had a transient error / open circuit and fallback also failed to find lyrics.

## Out of Scope

- Storing, rendering, or syncing timed lyrics (`lrc`, `elrc`, `ttmlContent`), karaoke word timing, songwriter credits, or Apple-provided translations.
- Adding UI indicators, source badges, or manual provider selectors to Intake.
- Self-hosting an unofficial `amp-api.music.apple.com` fetcher or managing Apple Music subscriber `media-user-token` cookies.
- Replacing the official Apple Music API / MusicKit for audio playback or catalog previews.
- Persisting circuit-breaker state or lyrics caches outside process memory (e.g., Redis or Postgres).
- Modifying database schemas, `Report` records, Corpus Inspector, or Protocol AI prompts.
- Removing or rewriting the legacy MusicBrainz, `lyrics.ovh`, or six HTML-scraper lyrics providers.

## Further Notes

- **Reference documents:** Research findings (live API payloads, official Apple Music API limitations, and upstream proof) and ADR 0008 document the full rationale behind every trade-off here.
- **Serverless caveat:** Like the existing lyrics LRU cache, the in-memory circuit breaker is scoped per serverless instance. That is intentional to keep infrastructure zero-dependency.
- **iTunes rate limits:** Apple's public iTunes Search API enforces roughly 20 requests/minute per IP; Intake's existing 300 ms search debounce, 5-minute React Query `staleTime`, and server-side fallback to MusicBrainz/`lyrics.ovh` work together to absorb bursts gracefully.
- **Suggested implementation order:** (1) Shared circuit-breaker & retry helper, (2) Artist search iTunes + MusicBrainz fallback, (3) Track search iTunes + `lyrics.ovh` fallback + image host config, (4) LRCLIB provider + Paxsenix primary lyrics path with fallback & error semantics, (5) Intake client chaining (`appleArtistId` and `appleTrackId`) + end-to-end Intake tests. The 2026-12-18 amendment then reversed the Track search order, added Apple Track id resolution at lyrics time (with `duration`), and stopped retrying Paxsenix `503`s.
