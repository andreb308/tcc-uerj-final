// Stand-ins for the outside edges of the Intake form: the Clerk client, the router, the
// create-report action and `fetch`. test/intake/setup.ts installs them and resets them before
// each test. Tests reach them through `renderIntake()` (see render-intake.tsx).
import { act } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { vi } from 'vitest';
import type { LyricLine } from '@/components/intake/lyrics-modal';
import type { IntakeFormData } from '@/lib/schemas/report';
import type { TrackSearchResult } from '@/lib/track-search';

// ---------------------------------------------------------------------------
// Clerk client
// ---------------------------------------------------------------------------

export type SessionState = 'loading' | 'signed-out' | 'signed-in';

const USERS = {
  loading: { isLoaded: false, isSignedIn: undefined, user: undefined },
  'signed-out': { isLoaded: true, isSignedIn: false, user: null },
  'signed-in': { isLoaded: true, isSignedIn: true, user: { id: 'user_owner_test' } },
} as const;

let sessionState: SessionState = 'signed-in';
const sessionListeners = new Set<() => void>();

function subscribeToSession(listener: () => void) {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

/** Changes who is using the page, as Clerk does when a session loads or someone signs in. */
export function setSession(next: SessionState): void {
  act(() => {
    sessionState = next;
    sessionListeners.forEach((listener) => listener());
  });
}

/** Clerk's sign-in prompt. Assert on how many times it was opened. */
export const openSignIn = vi.fn();
const clerk = { openSignIn };

export const clerkMock = {
  useUser: () => USERS[useSyncExternalStore(subscribeToSession, () => sessionState)],
  useClerk: () => clerk,
};

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const push = vi.fn<(href: string) => void>();
const router = { push };

export const navigationMock = { useRouter: () => router };

/** Pages the form navigated to, in order. */
export function visitedPages(): string[] {
  return push.mock.calls.map(([href]) => href);
}

// ---------------------------------------------------------------------------
// Create-report action
// ---------------------------------------------------------------------------

type CreatedReport = { id: string };

const createReportAction = vi.fn<(data: IntakeFormData) => Promise<CreatedReport>>();

export const reportActionMock = { createReportAction };

/** What the form submitted, one entry for each Analysis Report it asked for. */
export function submissions(): IntakeFormData[] {
  return createReportAction.mock.calls.map(([data]) => data);
}

/**
 * Leaves the next submission in progress until the test settles it. Later submissions go back
 * to succeeding at once.
 */
export function holdNextSubmission() {
  const { promise, resolve, reject } = Promise.withResolvers<CreatedReport>();
  createReportAction.mockReturnValueOnce(promise);
  return {
    succeed: (id = 'report-1') => act(async () => resolve({ id })),
    fail: (error = new Error('Creating the report failed')) => act(async () => reject(error)),
  };
}

// ---------------------------------------------------------------------------
// Search and lyrics endpoints
// ---------------------------------------------------------------------------

interface Results {
  artists: { id: string; name: string; appleArtistId?: number }[];
  tracks: TrackSearchResult[];
  lyrics: LyricLine[];
}

export type Endpoint = keyof Results;

export interface EndpointRequest {
  endpoint: Endpoint;
  /** The query parameters sent, e.g. `{ q, artist }` for a Track search. */
  params: Record<string, string>;
}

const PATHS: Record<string, Endpoint> = {
  '/api/artists/search': 'artists',
  '/api/songs/search': 'tracks',
  '/api/songs/lyrics': 'lyrics',
};

type Reply<E extends Endpoint> = (request: EndpointRequest) => Results[E] | Promise<Results[E]>;
type Replies = { [E in Endpoint]: Reply<E> };

const nothingFound = (): Replies => ({
  artists: () => [],
  tracks: () => [],
  lyrics: () => [],
});

class EndpointFailure extends Error {
  constructor(readonly status: number) {
    super(`Endpoint answered ${status}`);
  }
}

let replies = nothingFound();
let requests: EndpointRequest[] = [];

const fakeFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
  const endpoint = PATHS[url.pathname];
  if (!endpoint) throw new Error(`Intake called an unexpected URL: ${url}`);

  const params = Object.fromEntries(url.searchParams);
  const request = { endpoint, params };
  requests.push(request);

  try {
    const results = await untilAborted(replies[endpoint](request), init?.signal);
    if (endpoint !== 'lyrics') return Response.json({ results });
    const { artist, title } = params;
    return Response.json({ lyrics: results, title, artist, fullTitle: `${artist} - ${title}` });
  } catch (error) {
    if (!(error instanceof EndpointFailure)) throw error;
    const body = endpoint === 'lyrics' ? { error: 'Failed to fetch lyrics' } : { results: [] };
    return Response.json(body, { status: error.status });
  }
};

function untilAborted<T>(reply: T | Promise<T>, signal?: AbortSignal | null): Promise<T> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    Promise.resolve(reply).then(resolve, reject);
  });
}

/**
 * Scripts each endpoint. A reply stays in place until the test sets another one, so a retry can
 * be given a different answer. Endpoints answer with no results until told otherwise.
 */
export const api = {
  /** Answers with these results, or with whatever the function returns for each request. */
  respond<E extends Endpoint>(endpoint: E, results: Results[E] | Reply<E>): void {
    const reply = typeof results === 'function' ? results : () => results;
    replies = { ...replies, [endpoint]: reply };
  },

  /** Answers with an error status. */
  fail(endpoint: Endpoint, status = 500): void {
    const reply = () => {
      throw new EndpointFailure(status);
    };
    replies = { ...replies, [endpoint]: reply };
  },

  /** Leaves every request waiting until the test settles them, all with the same answer. */
  hold<E extends Endpoint>(endpoint: E) {
    const { promise, resolve, reject } = Promise.withResolvers<Results[E]>();
    // A hold that fails before any request arrives must not count as an unhandled rejection.
    promise.catch(() => {});
    replies = { ...replies, [endpoint]: () => promise };
    return {
      respond: (results: Results[E]) => act(async () => resolve(results)),
      fail: (status = 500) => act(async () => reject(new EndpointFailure(status))),
    };
  },

  /** Requests the form made, in order; pass an endpoint to see only its requests. */
  requests(endpoint?: Endpoint): EndpointRequest[] {
    return requests.filter((request) => !endpoint || request.endpoint === endpoint);
  },
};

// ---------------------------------------------------------------------------

/** Back to the defaults: signed in, nothing found, submissions succeed, nothing recorded. */
export function resetEdges(): void {
  sessionState = 'signed-in';
  openSignIn.mockReset();
  push.mockReset();
  createReportAction.mockReset();
  createReportAction.mockResolvedValue({ id: 'report-1' });
  replies = nothingFound();
  requests = [];
  vi.stubGlobal('fetch', fakeFetch);
}
