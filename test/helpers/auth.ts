// Stand-in for Clerk's server-side `auth()`. test/setup.ts mocks `@clerk/nextjs/server` with
// `clerkServerMock`, so app code calling `auth()` sees whoever the test signed in.
// Every test starts signed out (setup.ts calls `signOut()` before each test).

/** Clerk-style user IDs for the usual cast. Any `user_…` string works. */
export const OWNER = 'user_owner_test';
export const OTHER_USER = 'user_other_test';

let currentUserId: string | null = null;

/** Makes the following server calls come from this Clerk user. */
export function signInAs(userId: string): void {
  currentUserId = userId;
}

/** Makes the following server calls anonymous. */
export function signOut(): void {
  currentUserId = null;
}

/** The Clerk user ID the stubbed `auth()` currently returns, or `null` when signed out. */
export function currentCallerId(): string | null {
  return currentUserId;
}

/**
 * Module replacement for `@clerk/nextjs/server`. Add more exports here (e.g. `currentUser`)
 * when app code under test starts using them.
 */
export const clerkServerMock = {
  auth: async () => ({
    userId: currentUserId,
    sessionId: currentUserId ? `sess_${currentUserId}` : null,
    isAuthenticated: currentUserId !== null,
  }),
};
