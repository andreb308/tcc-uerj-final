import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchUpstream,
  resetCircuitBreakers,
  UpstreamUnavailableError,
} from '@/lib/upstream-resilience';

type Answer = number | 'network-error' | 'hang';

/**
 * A stand-in upstream: answers each call with the next scripted status, a thrown network error,
 * or a request that never settles until aborted. Records every requested URL.
 */
function scriptedFetch(...answers: Answer[]) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    urls.push(String(url));
    const answer = answers.shift() ?? 200;
    if (answer === 'network-error') throw new TypeError('fetch failed');
    if (answer === 'hang') {
      return new Promise<Response>((_, reject) => {
        const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
        if (init?.signal?.aborted) abort();
        init?.signal?.addEventListener('abort', abort);
      });
    }
    return new Response(JSON.stringify({ answer }), { status: answer });
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
}

const URL_A = 'https://itunes.apple.com/search?term=a';

beforeEach(() => {
  resetCircuitBreakers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('fetchUpstream', () => {
  it('returns a healthy response from the first attempt', async () => {
    const { fetchImpl, urls } = scriptedFetch(200);

    const response = await fetchUpstream('itunes', URL_A, { fetchImpl });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ answer: 200 });
    expect(urls).toEqual([URL_A]);
  });

  it.each([503, 500, 429, 'network-error'] as const)(
    "retries once after a transient failure (%s) and returns the retry's response",
    async (failure) => {
      const { fetchImpl, urls } = scriptedFetch(failure, 200);

      const response = await fetchUpstream('itunes', URL_A, { fetchImpl });

      expect(response.status).toBe(200);
      expect(urls).toEqual([URL_A, URL_A]);
    }
  );

  it('throws UpstreamUnavailableError when the retry fails too', async () => {
    const { fetchImpl, urls } = scriptedFetch(503, 'network-error');

    await expect(fetchUpstream('itunes', URL_A, { fetchImpl })).rejects.toBeInstanceOf(
      UpstreamUnavailableError
    );
    expect(urls).toHaveLength(2);
  });

  it('returns a definitive non-outage response (404) without retrying', async () => {
    const { fetchImpl, urls } = scriptedFetch(404);

    const response = await fetchUpstream('paxsenix', URL_A, { fetchImpl });

    expect(response.status).toBe(404);
    expect(urls).toHaveLength(1);
  });

  // Paxsenix answers 503 "Lyrics service busy" persistently for some Tracks: a retry never helped.
  it('does not retry a Paxsenix 503, but still counts it as a failed request', async () => {
    const PAXSENIX_URL = 'https://lyrics.paxsenix.org/apple-music/lyrics?id=1';
    for (let n = 1; n <= 3; n++) {
      const { fetchImpl, urls } = scriptedFetch(503, 200);
      await expect(fetchUpstream('paxsenix', PAXSENIX_URL, { fetchImpl })).rejects.toBeInstanceOf(
        UpstreamUnavailableError
      );
      expect(urls).toHaveLength(1);
    }

    // Three 503s are three strikes: the circuit is open.
    const { fetchImpl, urls } = scriptedFetch(200);
    await expect(fetchUpstream('paxsenix', PAXSENIX_URL, { fetchImpl })).rejects.toBeInstanceOf(
      UpstreamUnavailableError
    );
    expect(urls).toEqual([]);
  });

  it.each([500, 429, 'network-error'] as const)(
    'still retries Paxsenix once after other transient failures (%s)',
    async (failure) => {
      const { fetchImpl, urls } = scriptedFetch(failure, 200);

      const response = await fetchUpstream('paxsenix', URL_A, { fetchImpl });

      expect(response.status).toBe(200);
      expect(urls).toHaveLength(2);
    }
  );

  it('gives each attempt about 3 seconds before treating it as a transient timeout', async () => {
    vi.useFakeTimers();
    const { fetchImpl, urls } = scriptedFetch('hang', 200);

    const pending = fetchUpstream('itunes', URL_A, { fetchImpl });
    await vi.advanceTimersByTimeAsync(2_999);
    expect(urls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect((await pending).status).toBe(200);
    expect(urls).toHaveLength(2);
  });

  it('gives Paxsenix about 6 seconds per attempt, since an uncached lyrics fetch takes ~4 s', async () => {
    vi.useFakeTimers();
    const { fetchImpl, urls } = scriptedFetch('hang', 200);

    const pending = fetchUpstream('paxsenix', URL_A, { fetchImpl });
    await vi.advanceTimersByTimeAsync(5_999);
    expect(urls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect((await pending).status).toBe(200);
    expect(urls).toHaveLength(2);
  });

  it('passes a client abort through without retrying', async () => {
    const { fetchImpl, urls } = scriptedFetch('hang', 200);
    const client = new AbortController();

    const pending = fetchUpstream('itunes', URL_A, { fetchImpl, init: { signal: client.signal } });
    client.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(urls).toHaveLength(1);
  });
});

/** Makes `count` requests to `upstream` that each fail both attempts. */
async function failRequests(upstream: 'itunes' | 'paxsenix', count: number) {
  for (let i = 0; i < count; i++) {
    const { fetchImpl } = scriptedFetch(503, 503);
    await expect(fetchUpstream(upstream, URL_A, { fetchImpl })).rejects.toBeInstanceOf(
      UpstreamUnavailableError
    );
  }
}

describe('circuit breaker', () => {
  it('opens after 3 consecutive failed requests and then skips the upstream without a fetch', async () => {
    await failRequests('itunes', 3);
    const { fetchImpl, urls } = scriptedFetch(200);

    await expect(fetchUpstream('itunes', URL_A, { fetchImpl })).rejects.toBeInstanceOf(
      UpstreamUnavailableError
    );
    expect(urls).toEqual([]);
  });

  it.each([200, 404])(
    'counts only consecutive failures: a healthy %s response in between resets the strikes',
    async (status) => {
      await failRequests('itunes', 2);
      await fetchUpstream('itunes', URL_A, { fetchImpl: scriptedFetch(status).fetchImpl });
      await failRequests('itunes', 2);
      const { fetchImpl, urls } = scriptedFetch(200);

      expect((await fetchUpstream('itunes', URL_A, { fetchImpl })).status).toBe(200);
      expect(urls).toHaveLength(1);
    }
  );

  it('stays open for 5 minutes, then lets a probe through that closes the circuit on success', async () => {
    vi.useFakeTimers();
    await failRequests('itunes', 3);

    vi.advanceTimersByTime(299_999);
    const early = scriptedFetch(200);
    await expect(fetchUpstream('itunes', URL_A, { fetchImpl: early.fetchImpl })).rejects.toThrow(
      UpstreamUnavailableError
    );
    expect(early.urls).toEqual([]);

    vi.advanceTimersByTime(1);
    const probe = scriptedFetch(200);
    expect((await fetchUpstream('itunes', URL_A, { fetchImpl: probe.fetchImpl })).status).toBe(200);
    expect(probe.urls).toHaveLength(1);

    // Closed again: it takes 3 fresh failures to reopen.
    await failRequests('itunes', 2);
    const after = scriptedFetch(200);
    expect((await fetchUpstream('itunes', URL_A, { fetchImpl: after.fetchImpl })).status).toBe(200);
  });

  it('reopens for another cooldown when the probe fails', async () => {
    vi.useFakeTimers();
    await failRequests('itunes', 3);
    vi.advanceTimersByTime(300_000);

    await failRequests('itunes', 1);

    const skipped = scriptedFetch(200);
    await expect(fetchUpstream('itunes', URL_A, { fetchImpl: skipped.fetchImpl })).rejects.toThrow(
      UpstreamUnavailableError
    );
    expect(skipped.urls).toEqual([]);
    vi.advanceTimersByTime(300_000);
    const probe = scriptedFetch(200);
    expect((await fetchUpstream('itunes', URL_A, { fetchImpl: probe.fetchImpl })).status).toBe(200);
  });

  /** A fetch whose single answer is held until `answer` is called. */
  function heldFetch() {
    const urls: string[] = [];
    let answer: (status: number) => void = () => {};
    const fetchImpl = (async (url: string) => {
      urls.push(String(url));
      const status = await new Promise<number>((resolve) => (answer = resolve));
      return new Response(null, { status });
    }) as unknown as typeof fetch;
    return { fetchImpl, urls, answer: (status: number) => answer(status) };
  }

  it('lets only one probe through after the cooldown: other requests fall back until it settles', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await failRequests('itunes', 3);
    vi.setSystemTime(Date.now() + 300_000);

    const probe = heldFetch();
    const probing = fetchUpstream('itunes', URL_A, { fetchImpl: probe.fetchImpl });

    const concurrent = scriptedFetch(200);
    await expect(
      fetchUpstream('itunes', URL_A, { fetchImpl: concurrent.fetchImpl })
    ).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(concurrent.urls).toEqual([]);
    expect(probe.urls).toHaveLength(1);

    probe.answer(200);
    expect((await probing).status).toBe(200);
    const after = scriptedFetch(200);
    expect((await fetchUpstream('itunes', URL_A, { fetchImpl: after.fetchImpl })).status).toBe(200);
    expect(after.urls).toHaveLength(1);
  });

  it('lets the next request probe when the probe was aborted by its client', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await failRequests('itunes', 3);
    vi.setSystemTime(Date.now() + 300_000);

    const client = new AbortController();
    const probing = fetchUpstream('itunes', URL_A, {
      fetchImpl: scriptedFetch('hang').fetchImpl,
      init: { signal: client.signal },
    });
    client.abort();
    await expect(probing).rejects.toMatchObject({ name: 'AbortError' });

    const next = scriptedFetch(200);
    expect((await fetchUpstream('itunes', URL_A, { fetchImpl: next.fetchImpl })).status).toBe(200);
    expect(next.urls).toHaveLength(1);
  });

  it('does not count a client abort as a strike', async () => {
    await failRequests('itunes', 2);
    const client = new AbortController();
    client.abort();
    await expect(
      fetchUpstream('itunes', URL_A, {
        fetchImpl: scriptedFetch('hang').fetchImpl,
        init: { signal: client.signal },
      })
    ).rejects.toMatchObject({ name: 'AbortError' });

    const { fetchImpl, urls } = scriptedFetch(200);
    expect((await fetchUpstream('itunes', URL_A, { fetchImpl })).status).toBe(200);
    expect(urls).toHaveLength(1);
  });

  it('keeps one breaker per upstream', async () => {
    await failRequests('itunes', 3);
    const { fetchImpl, urls } = scriptedFetch(200);

    expect((await fetchUpstream('paxsenix', URL_A, { fetchImpl })).status).toBe(200);
    expect(urls).toHaveLength(1);
  });

  it('resetCircuitBreakers closes every circuit', async () => {
    await failRequests('itunes', 3);

    resetCircuitBreakers();

    const { fetchImpl, urls } = scriptedFetch(200);
    expect((await fetchUpstream('itunes', URL_A, { fetchImpl })).status).toBe(200);
    expect(urls).toHaveLength(1);
  });
});

describe('warnings', () => {
  function warnings() {
    return vi.mocked(console.warn).mock.calls.map((args) => args.join(' '));
  }

  it('warns on retry, fallback, circuit open and circuit recovery', async () => {
    vi.useFakeTimers();
    await fetchUpstream('itunes', URL_A, { fetchImpl: scriptedFetch(503, 200).fetchImpl });
    expect(warnings()).toEqual([expect.stringMatching(/itunes.*retry/i)]);

    vi.mocked(console.warn).mockClear();
    await failRequests('itunes', 3);
    expect(warnings().filter((w) => /fall(ing)? ?back/i.test(w))).toHaveLength(3);
    expect(warnings().filter((w) => /circuit open/i.test(w))).toHaveLength(1);

    vi.mocked(console.warn).mockClear();
    vi.advanceTimersByTime(300_000);
    await fetchUpstream('itunes', URL_A, { fetchImpl: scriptedFetch(200).fetchImpl });
    expect(warnings()).toEqual([expect.stringMatching(/itunes.*recovered/i)]);
  });
});
