import { afterAll, beforeEach, vi } from 'vitest';
import { signOut } from './helpers/auth';
import { resetDatabase, testDb } from './helpers/db';

// Clerk's server SDK is replaced by the stub in helpers/auth.ts, so each test picks its caller
// with `signInAs(userId)` / `signOut()`.
vi.mock('@clerk/nextjs/server', async () => (await import('./helpers/auth')).clerkServerMock);

beforeEach(async () => {
  signOut();
  await resetDatabase();
});

afterAll(async () => {
  await testDb.$disconnect();
});
