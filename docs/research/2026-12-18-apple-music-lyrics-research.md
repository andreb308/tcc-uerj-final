# Research: Apple Music Lyrics & `apple-lrc-downloader.vercel.app` for Semant_OS

Date: 2026-12-18. Scope: `https://apple-lrc-downloader.vercel.app/` (live API inspection and upstream architecture), official Apple Music API & MusicKit lyrics capabilities, Apple's internal `amp-api.music.apple.com` TTML lyrics mechanism, practical/legal/reliability trade-offs, and integration paths into Semant_OS.
Sources are primary only: live HTTP responses captured via `curl`, first-party Apple Developer Documentation JSON/pages, and open-source repository source code. Anything not confirmed in a primary source is marked **unverified**.

## Summary

Current state of Semant_OS:
- **Track search at Intake** (`lib/track-search.ts`, `app/api/songs/search/route.ts`) queries `https://api.lyrics.ovh/suggest/{query}` (a Deezer search proxy), deduplicates releases by normalized artist + title, and returns Deezer track IDs and album covers.
- **Lyrics retrieval** (`app/api/songs/lyrics/route.ts`) requires a signed-in Clerk user (`auth()`), maintains an in-memory LRU cache (`CACHE_MAX = 10000`), and races 6 providers in parallel via `Promise.any` + `AbortController`: `genius`, `ovh` (delayed 2 s), `azlyrics`, `parolesnet`, `lyricsmania`, and `letras` (`lyricscom` is commented out).
- **Lyrics parsing and storage** (`app/api/songs/lyrics/route.ts`, `components/intake/lyrics-modal.tsx`, `prisma/schema.prisma`): every provider returns a single plain-text `Promise<string>` cleaned by `cleanLyrics()`. Lines matching `/^\[.*\]$/` become section-header annotations (`{ number, text: '', annotation: '[Verse 1]' }`). The user's Verse Selection is saved as plain text in `Report.artifactData` (`@db.Text`). Timestamps, syllable timing, and TTML are not currently stored or rendered.

Key findings and decisions this research informs:
1. **Official Apple Music API has no public lyrics endpoint.** Apple's first-party documentation for `api.music.apple.com` exposes only a `hasLyrics: boolean` attribute on `Songs.Attributes`; `Songs.Relationships` and the entire public Apple Music API index contain zero lyrics endpoints. You cannot fetch lyrics through official Apple Music API or MusicKit JS.
2. **What `apple-lrc-downloader.vercel.app` actually is.** It is a Next.js wrapper on Vercel (by `ianz56` / Ian Perd) with a single endpoint `GET /api/apple-lyrics?q=<query|trackId|appleMusicUrl>`. For text queries, it returns Apple/iTunes catalog search results; for track IDs or Apple Music song URLs, it proxies **`https://lyrics.paxsenix.org/apple-music/lyrics?id=<id>`** (confirmed verbatim by identical `cached_at` timestamps and an upstream error body `"Paxsenix API returned status: 503"`). It returns rich Apple Music TTML, `plain` (already containing `[Verse]`/`[PreChorus]`/`[Chorus]` headers), `lrc`, `elrc`, `elrcMultiPerson`, and `metadata` (songwriters, language, translations, background vocals).
3. **Reliability and legal posture of unofficial Apple Music lyrics.** Calling `apple-lrc-downloader.vercel.app` or `lyrics.paxsenix.org` directly introduces a fragile, undocumented third-party dependency with no SLA (a live test returned `500` / upstream `503`, and `lyrics.paxsenix.org/apple-music/search` is behind Cloudflare WAF `403`). Self-hosting an `amp-api.music.apple.com` fetcher requires scraping the web player JWT and supplying a personal `media-user-token` cookie tied to an active paid Apple Music subscription, which expires periodically and violates Apple's Terms of Service if shared across users in a multi-user web app.
4. **Practical options for Semant_OS:**
   - **Lowest-friction, highest-legitimacy open upgrade (recommended first):** Add **LRCLIB** (`https://lrclib.net/api/get` / `search`) as a new provider in `app/api/songs/lyrics/sources/` — free, open JSON API, no auth, returns clean `plainLyrics` and `syncedLyrics` without scraping.
   - **If Apple Music's structured `[Verse]`/`[Chorus]` + high-coverage CJK/pop lyrics are specifically wanted (academic/prototype use):** Add a server-side provider (e.g., `app/api/songs/lyrics/sources/apple.ts`) inside the existing `Promise.any` race (or as a fallback) that resolves the Apple Track ID via Apple's public iTunes Search API (`https://itunes.apple.com/search`) and fetches lyrics from `lyrics.paxsenix.org/apple-music/lyrics?id=<id>` (one fewer hop than `apple-lrc-downloader.vercel.app`) — **never** as the sole provider, with strict timeouts and `LyricsNotFoundError` discipline.
   - **For commercial/production licensing:** Use Musixmatch or LyricFind commercial APIs (Musixmatch's free tier truncates lyrics to ~30% and forbids commercial use).

---

## 1. Live Investigation of `apple-lrc-downloader.vercel.app`

### Architecture & Origin

Direct inspection of `https://apple-lrc-downloader.vercel.app/` and its client bundle (`/_next/static/chunks/45c1vf_deq0g1.js`) on 2026-12-18 reveals:
- **Stack & Hosting:** Next.js App Router deployed on Vercel (`server: Vercel`, `x-powered-by: Next.js`, `x-matched-path: /api/apple-lyrics`).
- **Author / Operator:** Associated with developer Ian Perd (`ianz56` on GitHub, [github.com/ianz56](https://github.com/ianz56)). The client bundle renders an Indonesia-specific banner (`"ID" === country`) pointing to `https://am.journey.web.id`, part of the same operator's infrastructure. The source repository for `apple-lrc-downloader.vercel.app` itself is not public under `github.com/ianz56` (**unverified** whether it lives in a private repo).
- **Single API Route:** The frontend only calls `GET /api/apple-lyrics?q=${encodeURIComponent(input)}`. There are no other `/api/*` routes referenced in the client bundle.

### Live Endpoint Behavior (`GET /api/apple-lyrics`)

All requests below were tested live via `curl -sS -i` on 2026-12-18:

| Test Case | Request | HTTP Status | Observed Response Shape |
|---|---|---|---|
| Text search | `/api/apple-lyrics?q=talk%20talk%20troye` | `200 OK` | `{"data":{"is_search":true,"results":[...]}}` (10 Apple catalog tracks with `track.id`, `track.name`, `track.artists`, `track.album`, `image`, `isrc: ""`) |
| Numeric Apple Track ID | `/api/apple-lyrics?q=1739080348` | `200 OK` | `{"data":{"content":[...],"elrc":"...","elrcMultiPerson":"...","lrc":"...","plain":"...","ttmlContent":"<tt ...>","metadata":{...},"source":"...","type":"Syllable","image":"...","trackName":"...","artistName":"...","albumName":"..."}}` |
| Apple Music Song URL | `/api/apple-lyrics?q=https%3A%2F%2Fmusic.apple.com%2Fus%2Fsong%2Ftalk-talk%2F1739080348` | `200 OK` | Identical lyrics payload to numeric ID `1739080348` |
| Apple Music Album URL | `/api/apple-lyrics?q=https%3A%2F%2Fmusic.apple.com%2Fus%2Falbum%2Fbrat%2F1739079974` | `200 OK` | `{"data":{"is_album":true,"tracks":[...]}}` |
| Non-Latin / K-pop Track ID (NewJeans – Ditto) | `/api/apple-lyrics?q=1657231962` | `200 OK` | Full Hangul + English `plain`, `ttmlContent`, `background: true` / `backgroundText`, and `metadata.translations` (`en-US` line-by-line translations) |
| Missing `q` parameter (e.g., `?id=1739080348`) | `/api/apple-lyrics?id=1739080348` | `400 Bad Request` | `{"error":"MISSING_QUERY","message":"Query parameter 'q' is required."}` |
| Nonexistent text query | `/api/apple-lyrics?q=xyzzy_no_such_song_999999` | `404 Not Found` | `{"error":"RESOLVE_FAILED","message":"Could not find a matching Apple Music track."}` |
| Instrumental Track ID (Moonlight Sonata) | `/api/apple-lyrics?q=14068843` | `404 Not Found` | `{"error":"RESOLVE_FAILED","message":"Could not find a matching Apple Music track."}` |
| Upstream failure during live test | `/api/apple-lyrics?q=1440857786` | `500 Internal Server Error` | `{"error":"SERVER_ERROR","message":"Paxsenix API returned status: 503"}` |

Observed response headers on `200 OK`:
```http
cache-control: public, max-age=0, must-revalidate
content-type: application/json
server: Vercel
x-matched-path: /api/apple-lyrics
x-vercel-cache: MISS
```

### Proof of Upstream Backend (Paxsenix / Lyrically API + iTunes Search)

Three independent primary observations confirm what `apple-lrc-downloader.vercel.app` does under the hood:
1. **Leaked error message:** Querying `?q=1440857786` returned HTTP `500` with `{"error":"SERVER_ERROR","message":"Paxsenix API returned status: 503"}`.
2. **Byte-identical upstream payload:** Calling `https://lyrics.paxsenix.org/apple-music/lyrics?id=1739080348` directly returned HTTP `200` (via Cloudflare, `cache-control: public, max-age=3600, s-maxage=604800`) with the **exact same** `cached_at: "2026-12-18T01:25:42.059392510Z"`, `content`, `elrc`, `elrcMultiPerson`, `lrc`, `plain`, `metadata`, and `ttmlContent` fields, including the watermark `[by:Generated using Lyrically API]`. `apple-lrc-downloader.vercel.app` simply wraps Paxsenix's JSON in `{"data": ...}` and appends `image`, `trackName`, `artistName`, and `albumName`.
3. **Catalog search resolution:** Calling Apple's public iTunes Search API (`https://itunes.apple.com/search?term=talk+talk+troye&entity=song&limit=3`) returned the exact same top track IDs (`1739080348`, `1773518374`, `1525019210`) in the same order, matching the `600x600bb.jpg` `mzstatic.com` artwork URLs and empty `isrc: ""` returned by `/api/apple-lyrics?q=talk%20talk%20troye`. By contrast, calling `https://lyrics.paxsenix.org/apple-music/search?q=talk%20talk%20troye` directly returned HTTP `403` (Cloudflare WAF `"Attention Required!"`).

### Payload Details Useful to Semant_OS

For `q=1739080348` (Charli xcx – *Talk talk*) and `q=1657231962` (NewJeans – *Ditto*), the response `data` object contains:
- `plain` (`string`): Clean plain-text lyrics **with `[Intro]`, `[Verse]`, `[PreChorus]`, `[Chorus]` section headers** derived from Apple's `itunes:songPart` TTML attributes. This matches Semant_OS's existing `/^\[.*\]$/` section-header parser in `app/api/songs/lyrics/route.ts:284` out of the box.
- `lrc` / `elrc` / `elrcMultiPerson` (`string`): Line-synced and word/syllable-synced LRC strings (prefixed with `[by:Generated using Lyrically API]`).
- `ttmlContent` (`string`): Raw Apple Music TTML XML (`<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="Word" xml:lang="...">`).
- `content` (`array`): Pre-parsed structured lines with `structure` (`Verse`, `PreChorus`, etc.), `agent` (`v1`, `v2`), `background` / `backgroundText`, and word-level `timestamp`/`endtime`/`duration` in milliseconds.
- `metadata` (`object`): `language`, `duration`, `songwriters`, `agents`, `translations` (e.g., `en-US` line-keyed translations when Apple provides them), and `transliterations`.

Note on search quirks: querying `q=talk talk troye` did **not** surface the Troye Sivan remix as the first result — result #1 was the original solo *Talk talk* (`1739080348`) on *BRAT*, and results #2/#3 were *Talk talk* from the remix album (*Brat and it's completely different...*). Because `apple-lrc-downloader.vercel.app` is a two-step API (text search returns `is_search: true` with track IDs; a second call with the numeric ID fetches lyrics), any automated caller must match artist + title carefully before issuing the second request.

---

## 2. Official Apple Music API & MusicKit Lyrics Capabilities

### Findings from First-Party Apple Documentation

Checked directly against Apple's official documentation data endpoints under `developer.apple.com`:
- **No public lyrics endpoint exists.** Inspecting the complete Apple Music API documentation index (`https://developer.apple.com/tutorials/data/documentation/applemusicapi.json`) returns **0** references containing `lyric`.
- **`Songs.Attributes` only exposes a boolean flag.** Official attributes list ([Apple Music API: `Songs.Attributes`](https://developer.apple.com/documentation/applemusicapi/songs/attributes), verified via `attributes-data.dictionary.json`):
  `albumName`, `artistName`, `artistUrl`, `artwork`, `attribution`, `audioVariants`, `composerName`, `contentRating`, `discNumber`, `durationInMillis`, `editorialNotes`, `genreNames`, **`hasLyrics`**, `inFavorites`, `isAppleDigitalMaster`, `isrc`, `movementCount`, `movementName`, `movementNumber`, `name`, `playParams`, `previews`, `releaseDate`, `trackNumber`, `url`, `workName`.
  `hasLyrics` only tells you whether lyrics exist in Apple Music — it does not return text, timestamps, or a URL to fetch them.
- **`Songs.Relationships` has no lyrics relationship.** Official relationships list ([Apple Music API: `Songs.Relationships`](https://developer.apple.com/documentation/applemusicapi/songs/relationships), verified via `relationships-data.dictionary.json`):
  `albums`, `artists`, `composers`, `genres`, `library`, `music-videos`, `station`.
- **MusicKit JS & MusicKit for Swift:** Neither exposes lyrics text or TTML payloads for third-party apps.
- **Official Authentication Model** (relevant if using Apple Music API for catalog search/metadata, though it still won't give lyrics):
  - **Developer Token** ([Generating Developer Tokens](https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens)): ES256-signed JWT created using an Apple Developer Program membership (\$99/year), Team ID (`iss`), MusicKit Key ID (`kid`), and `.p8` private key; max expiration 6 months (`exp`). Required in `Authorization: Bearer <token>` for catalog requests.
  - **Music User Token** ([User Authentication for MusicKit](https://developer.apple.com/documentation/applemusicapi/user-authentication-for-musickit)): Per-subscriber token obtained via MusicKit authorization and sent in the `Music-User-Token` header for `/v1/me/...` library endpoints.

**Bottom line:** There is **no official, sanctioned API path** to obtain Apple Music lyrics text or TTML for Semant_OS.

---

## 3. Unofficial Apple Music Internal API (`amp-api.music.apple.com`)

### How Open-Source Fetchers Work

Verified from primary open-source implementation `glomatico/gamdl` ([`gamdl/api/apple_music.py`](https://github.com/glomatico/gamdl/blob/main/gamdl/api/apple_music.py)):
1. **Web Player Developer JWT (`Authorization: Bearer <jwt>`):** Dynamically scraped from `music.apple.com`'s frontend `index.js` bundle via regex `r'"(eyJ[A-Za-z0-9\-_]+\.eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)"'` (`AppleMusicApi.get_token()`, line 120).
2. **Subscriber Session Cookie (`media-user-token`):** Exported from a browser logged into `music.apple.com` with an **active paid Apple Music subscription** (`create_from_netscape_cookies()`, lines 236–242). Sent as `cookie: media-user-token=<token>` (or `media-user-token` header) along with `origin: https://music.apple.com`.
3. **Endpoints:**
   - Song with embedded lyrics: `GET https://amp-api.music.apple.com/v1/catalog/{storefront}/songs/{songId}?include=lyrics` (`get_song()`, lines 301–306).
   - Direct lyrics / syllable-lyrics endpoints used by web player & community fetchers:
     - `GET https://amp-api.music.apple.com/v1/catalog/{storefront}/songs/{songId}/lyrics`
     - `GET https://amp-api.music.apple.com/v1/catalog/{storefront}/songs/{songId}/syllable-lyrics` (optionally with `?extend=ttmlLocalizations` for translations/transliterations).
4. **Payload:** Returns JSON containing `data[0].attributes.ttml` (or `ttmlLocalizations`), which is the exact Apple Music TTML XML (`xmlns:itunes="http://music.apple.com/lyric-ttml-internal"`) seen in Section 1.

### Constraints & Risks of Self-Hosting `amp-api.music.apple.com`

- **Active subscription & token expiry:** Requires a real Apple Music subscriber's `media-user-token`. If the subscription lapses, the user logs out, or Apple rotates/revokes the session token, lyrics fetching silently breaks until a human manually re-exports cookies from a browser and updates the server env var.
- **Account ban & ToS risk:** Sharing one personal `media-user-token` across a multi-user web app violates Apple Media Services Terms and Conditions and risks account suspension or IP throttling.
- **Undocumented schema:** `amp-api.music.apple.com` is an internal first-party web client API; Apple can change headers, paths, or TTML attributes without notice.
- **Storefront catalog differences:** Track IDs and lyrics availability vary by `{storefront}` (e.g., `us`, `br`, `jp`, `kr`), determined by the subscriber account's storefront (`account_info["meta"]["subscription"]["storefront"]`).

---

## 4. Comparison of Viable Implementation Paths for Semant_OS

| Option | Official / Legal Posture | Lyrics Quality & Coverage | Reliability / Maintenance | Effort to Integrate |
|---|---|---|---|---|
| **A. Official Apple Music API / MusicKit** | Official, Apple Developer Program (\$99/yr) | **Not possible** — `hasLyrics` boolean only, no lyrics text or TTML | High (for metadata only) | N/A for lyrics |
| **B. Call `apple-lrc-downloader.vercel.app` directly** | Unofficial third-party wrapper over unofficial Paxsenix proxy | Very high (Apple TTML, `[Verse]`/`[Chorus]` headers, strong K-pop/CJK/pop coverage) | **Low** — double hop (Vercel → Paxsenix → Apple), no SLA, observed `500`/`503` live, requires 2 calls (search + fetch) | Small (1 new source file in `sources/`) |
| **C. Call `lyrics.paxsenix.org/apple-music/lyrics` + iTunes Search API** | Unofficial third-party proxy (skips Vercel middleman) | Identical to Option B (same upstream JSON & TTML) | **Low–Medium** — Cloudflare-cached (`s-maxage=604800`), but `/search` is WAF-blocked (`403`) and `/lyrics` can `503` or vanish anytime | Small (1 new source file: iTunes Search API → Paxsenix `/lyrics?id=`) |
| **D. Self-host `amp-api.music.apple.com` fetcher** | Unofficial, violates Apple ToS if multi-user | Identical to Option B/C + direct control over caching & `ttmlLocalizations` | **Medium–Low** — requires paid Apple Music subscription + manual `media-user-token` cookie rotation | Medium (JWT scraper + TTML XML parser + cookie management) |
| **E. Add LRCLIB (`lrclib.net/api`)** | Open, community-contributed API, no auth, documented | High for popular tracks (clean `plainLyrics` + `syncedLyrics`), lacks `[Verse]` headers | **High** — single HTTP GET, fast JSON, no HTML scraping or Cloudflare blocks (verified live `200 OK`) | Very small (~40 lines in `sources/lrclib.ts`) |
| **F. Licensed commercial API (Musixmatch / LyricFind)** | Fully licensed for commercial apps | Very high (official publisher catalog) | **High** (SLA) | High cost (Musixmatch free tier is non-commercial and truncates lyrics to ~30%) |

---

## 5. Concrete Mapping to Semant_OS Codebase

Because Semant_OS's lyrics subsystem is already modularized behind `Promise.any` in `app/api/songs/lyrics/route.ts`, any new lyrics source plugs cleanly into the existing architecture without changing Intake UI (`components/intake/lyrics-modal.tsx`), `Report` persistence (`prisma/schema.prisma`), or the Protocol (`app/actions/report.ts`).

### Exact Integration Seams

1. **New source module:** `app/api/songs/lyrics/sources/<provider>.ts`
   - Must match the existing provider contract used by `fromOvh` (`app/api/songs/lyrics/sources/ovh.ts`) and `fromGenius` (`app/api/songs/lyrics/sources/genius.ts`):
     ```ts
     export async function fromAppleMusic(
       title: string,
       artistName: string,
       signal?: AbortSignal
     ): Promise<string>
     ```
   - Must use `getAbortSignal(FETCH_TIMEOUT, signal)` (currently `5000` ms in `app/api/songs/lyrics/helpers.ts:21`), `cache: 'no-store'`, `titleMatches()` / `levenshtein()` for candidate verification, and `cleanLyrics()` before returning.
   - **Important `LyricsNotFoundError` rule** (`app/api/songs/lyrics/helpers.ts:28-41`):
     - Throw `new LyricsNotFoundError(...)` **only** when the API definitively answered that the Track does not exist or has no lyrics (e.g., iTunes Search returned 0 matching tracks, or `plain` is empty on a valid response).
     - Throw a plain `Error` on HTTP `403`, `429`, `500`, `503`, or timeout — so `saysLyricsDoNotExist()` returns `500` (retryable) rather than falsely telling the user `404` ("Não encontramos a letra desta faixa").
2. **Route registration:** `app/api/songs/lyrics/route.ts`
   - Add the provider key (e.g., `'lrclib'` and/or `'apple'`) to `VALID_PROVIDERS` (`route.ts:50-58`).
   - Add an `if (isEnabled('...'))` branch inside `findLyrics()` (`route.ts:108-183`).
   - **Section headers compatibility:** Because `apple-lrc-downloader.vercel.app` / `lyrics.paxsenix.org` returns `plain` with `[Intro]`, `[Verse]`, `[PreChorus]`, `[Chorus]` on their own lines, `route.ts:284` (`const isSectionHeader = /^\[.*\]$/.test(trimmed)`) will automatically render them as section headers in `LyricsModal` (`components/intake/lyrics-modal.tsx:185-193`) with zero UI changes.
   - **Ordering / race consideration:** `findLyrics()` uses `Promise.any` — whichever provider resolves first wins (with `ovh` delayed by `2000` ms at `route.ts:145`). If an Apple Music provider is added and wins fast, its `[Verse]`/`[Chorus]` formatting is cleaner than scraped HTML; however, its two-step lookup (iTunes Search + Paxsenix `/lyrics`) may take 1–3 s, so keeping it in parallel with existing providers (and/or `lrclib`) gives both speed and resilience.
3. **Optional Track Search & Metadata seam** (`lib/track-search.ts`):
   - Currently `searchTracks()` queries `https://api.lyrics.ovh/suggest/{query}` (Deezer) and produces `TrackSearchResult` with a Deezer numeric `id` (`lib/track-search.ts:60-66`).
   - Do **not** couple `TrackSearchResult.id` to Apple Track IDs unless you also migrate `lib/album-cover-backfill.ts` and `lib/track-search.test.ts` off Deezer/lyrics.ovh. Resolving the Apple Track ID inside the lyrics provider via `https://itunes.apple.com/search?term=...&entity=song&limit=5` keeps the Deezer Track Search untouched.
4. **Tests:** `app/api/songs/lyrics/route.test.ts`
   - All tests stub `globalThis.fetch` (`vi.stubGlobal('fetch', fetchStub)`). Adding a new provider requires ensuring the `"when no source returns lyrics"` tests either keep using `?providers=genius,azlyrics,parolesnet,lyricsmania,letras` (already scoped via `ALL_SCRAPED` at line 68) and adding unit tests for the new provider's happy path, `404` (`LyricsNotFoundError`), and `503` (plain `Error`).

### Recommended Next Steps

1. **For reliable, clean, zero-credential lyrics today:** Implement `app/api/songs/lyrics/sources/lrclib.ts` (single GET to `https://lrclib.net/api/get?artist_name=...&track_name=...`, falling back to `/api/search`) and register `'lrclib'` in `app/api/songs/lyrics/route.ts`.
2. **If you specifically want Apple Music lyrics in this academic/TCC project:** Implement `app/api/songs/lyrics/sources/apple.ts` using Apple's public iTunes Search API (`https://itunes.apple.com/search`) + `https://lyrics.paxsenix.org/apple-music/lyrics?id=<trackId>` (configurable via an optional env var so you can swap in `apple-lrc-downloader.vercel.app` or a self-hosted proxy without code changes), participating in the `Promise.any` race alongside existing providers so upstream `503`s never break Intake.
3. **Do not** build around the official Apple Music API expecting lyrics, and **do not** commit or deploy a personal `media-user-token` for a public multi-user deployment.
