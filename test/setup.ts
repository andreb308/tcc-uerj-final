import { afterAll, beforeEach, vi } from 'vitest';
import { signOut } from './helpers/auth';
import { resetDatabase, testDb } from './helpers/db';
import { resetGenerator } from './helpers/generator';
import { resetResolvedAppleTrackIds } from '@/app/api/songs/lyrics/sources/apple';
import { resetCircuitBreakers } from '@/lib/upstream-resilience';

// Clerk's server SDK is replaced by the stub in helpers/auth.ts, so each test picks its caller
// with `signInAs(userId)` / `signOut()`.
vi.mock('@clerk/nextjs/server', async () => (await import('./helpers/auth')).clerkServerMock);

// The AI report generator is replaced by the stub in helpers/generator.ts, so tests never call
// the AI provider. Each test starts with the stub returning GENERATED_REPORT.
vi.mock(
  '@/lib/report-generator',
  async () => (await import('./helpers/generator')).reportGeneratorMock
);

beforeEach(async () => {
  signOut();
  resetGenerator();
  resetCircuitBreakers();
  resetResolvedAppleTrackIds();
  await resetDatabase();
});

afterAll(async () => {
  await testDb.$disconnect();
});
