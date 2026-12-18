// Server-side resilience for the primary intake upstreams (ADR 0008): one bounded retry per
// request and an in-memory circuit breaker per upstream. Callers catch UpstreamUnavailableError
// and switch to their fallback provider within the same HTTP request.
//
// - Transient failure: network error, per-attempt timeout, HTTP 429 or 5xx. It is retried once;
//   if the retry fails too, the request counts one strike. Each attempt gets 3 s on iTunes and 6 s
//   on Paxsenix, whose first fetch of an uncached Track was measured at ~3.7 s.
// - Except a Paxsenix 503: Paxsenix answers 503 "Lyrics service busy" persistently for some
//   Tracks and a retry never helped, so it fails the request at once (still one strike).
// - 3 consecutive strikes open the circuit for 5 minutes: requests then fail fast with no fetch.
//   After the cooldown the next request is a probe: success closes the circuit, failure reopens it.
//   Only one probe is in flight at a time: other requests keep falling back until it settles.
// - Any other response (2xx, 404, ...) is returned untouched and resets the strikes; callers
//   decide what a 404 or an empty body means. A client abort is rethrown and never strikes.

export type Upstream = 'itunes' | 'paxsenix';

/** The primary upstream can't serve this request (failed after retry, or circuit open). */
export class UpstreamUnavailableError extends Error {
  override name = 'UpstreamUnavailableError';
}

export interface FetchUpstreamOptions {
  /** Passed to fetch. `init.signal` is the client's abort signal. */
  init?: RequestInit;
  /** Defaults to the global fetch, looked up at call time. */
  fetchImpl?: typeof fetch;
}

const MAX_ATTEMPTS = 2;
const ATTEMPT_TIMEOUT_MS: Record<Upstream, number> = { itunes: 3_000, paxsenix: 6_000 };

/** One fetch, aborted if it has not answered within the upstream's attempt timeout. */
async function attemptFetch(
  upstream: Upstream,
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit | undefined
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS[upstream]);
  try {
    const signal = init?.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    return await fetchImpl(url, { ...init, signal });
  } finally {
    clearTimeout(timer);
  }
}

const FAILURES_TO_OPEN = 3;
const COOLDOWN_MS = 300_000;

interface Breaker {
  /** Consecutive failed requests (each after its retry). */
  strikes: number;
  /** While Date.now() is before this, the circuit is open. */
  openUntil: number;
  /** A probe is in flight after the cooldown; other requests fail fast until it settles. */
  probing: boolean;
}

const breakers = new Map<Upstream, Breaker>();

function breakerFor(upstream: Upstream): Breaker {
  let breaker = breakers.get(upstream);
  if (!breaker) {
    breaker = { strikes: 0, openUntil: 0, probing: false };
    breakers.set(upstream, breaker);
  }
  return breaker;
}

function describe(failure: unknown): string {
  return failure instanceof Error ? `${failure.name}: ${failure.message}` : String(failure);
}

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/** A failed attempt not worth retrying: Paxsenix's persistent "Lyrics service busy" 503. */
function isPersistentFailure(upstream: Upstream, status: number): boolean {
  return upstream === 'paxsenix' && status === 503;
}

/**
 * Fetches `url` from `upstream` with retry and circuit breaking. Resolves with any non-transient
 * response; rejects with UpstreamUnavailableError when the caller should fall back, or with the
 * abort error when the client aborted.
 */
export async function fetchUpstream(
  upstream: Upstream,
  url: string,
  { init, fetchImpl = globalThis.fetch }: FetchUpstreamOptions = {}
): Promise<Response> {
  const breaker = breakerFor(upstream);
  if (Date.now() < breaker.openUntil) {
    console.warn(`[upstream] ${upstream}: circuit is open, falling back`);
    throw new UpstreamUnavailableError(`${upstream} circuit is open`);
  }
  const isProbe = breaker.strikes >= FAILURES_TO_OPEN;
  if (isProbe && breaker.probing) {
    console.warn(`[upstream] ${upstream}: probe in flight, falling back`);
    throw new UpstreamUnavailableError(`${upstream} circuit is half-open, probe in flight`);
  }

  if (isProbe) breaker.probing = true;
  try {
    return await fetchWithRetry(upstream, url, breaker, init, fetchImpl);
  } finally {
    if (isProbe) breaker.probing = false;
  }
}

/** The attempts of one request: updates `breaker` with the outcome. */
async function fetchWithRetry(
  upstream: Upstream,
  url: string,
  breaker: Breaker,
  init: RequestInit | undefined,
  fetchImpl: typeof fetch
): Promise<Response> {
  let lastFailure: unknown;
  let attempts = 0;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    attempts = attempt;
    try {
      const response = await attemptFetch(upstream, fetchImpl, url, init);
      if (!isTransientStatus(response.status)) {
        if (breaker.strikes >= FAILURES_TO_OPEN) {
          console.warn(`[upstream] ${upstream}: recovered, circuit closed`);
        }
        breaker.strikes = 0;
        return response;
      }
      lastFailure = `HTTP ${response.status}`;
      if (isPersistentFailure(upstream, response.status)) break;
    } catch (error) {
      // The client went away: not an upstream failure, so no retry.
      if (init?.signal?.aborted) throw error;
      lastFailure = error;
    }
    if (attempt < MAX_ATTEMPTS) {
      console.warn(`[upstream] ${upstream}: ${describe(lastFailure)}, retrying once`);
    }
  }
  const outcome = attempts > 1 ? 'after retry' : 'not retried';
  console.warn(`[upstream] ${upstream}: ${describe(lastFailure)} ${outcome}, falling back`);
  breaker.strikes++;
  if (breaker.strikes >= FAILURES_TO_OPEN) {
    breaker.openUntil = Date.now() + COOLDOWN_MS;
    console.warn(`[upstream] ${upstream}: circuit open for ${COOLDOWN_MS / 1000}s`);
  }
  throw new UpstreamUnavailableError(`${upstream} unavailable: ${describe(lastFailure)}`);
}

/** Closes every circuit and clears strikes. For tests, so breaker state never leaks between them. */
export function resetCircuitBreakers(): void {
  breakers.clear();
}
