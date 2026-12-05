import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const SECRET = 'test-cron-secret-0123456789';

// Vercel Cron calls the endpoint with GET and `Authorization: Bearer <CRON_SECRET>`.
function cronRequest(authorization?: string) {
  const headers = new Headers();
  if (authorization !== undefined) headers.set('authorization', authorization);
  return new Request('http://localhost/api/keep-alive', { headers });
}

// Every statement Prisma sends goes through a pg Client, so this sees whether the endpoint
// reached the database at all, whichever query it uses.
function watchDatabaseQueries() {
  return vi.spyOn(pg.Client.prototype, 'query');
}

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('GET /api/keep-alive', () => {
  it('runs a query and reports success when called with the cron secret', async () => {
    const queries = watchDatabaseQueries();

    const response = await GET(cronRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(queries).toHaveBeenCalled();
  });

  it('rejects a request without the secret and runs no query', async () => {
    const queries = watchDatabaseQueries();

    const response = await GET(cronRequest());

    expect(response.status).toBe(401);
    expect(queries).not.toHaveBeenCalled();
  });

  it.each([
    ['a wrong secret', 'Bearer not-the-secret'],
    ['the secret without the Bearer scheme', SECRET],
    ['the secret with extra characters', `Bearer ${SECRET}x`],
    ['a prefix of the secret', `Bearer ${SECRET.slice(0, -1)}`],
    ['an empty bearer token', 'Bearer '],
  ])('rejects %s and runs no query', async (_case, authorization) => {
    const queries = watchDatabaseQueries();

    const response = await GET(cronRequest(authorization));

    expect(response.status).toBe(401);
    expect(queries).not.toHaveBeenCalled();
  });

  it('rejects every request when CRON_SECRET is not configured', async () => {
    vi.stubEnv('CRON_SECRET', '');
    const queries = watchDatabaseQueries();

    const responses = await Promise.all([
      GET(cronRequest('Bearer ')),
      GET(cronRequest('Bearer undefined')),
    ]);

    expect(responses.map((r) => r.status)).toEqual([401, 401]);
    expect(queries).not.toHaveBeenCalled();
  });
});

describe('Vercel Cron schedule', () => {
  it('calls the keep-alive endpoint once a day', async () => {
    const { crons } = (await import('@/vercel.json')).default as {
      crons: { path: string; schedule: string }[];
    };

    const keepAlive = crons.filter((cron) => cron.path === '/api/keep-alive');

    // Hobby allows at most one run a day per job: a fixed minute and hour, every day.
    expect(keepAlive).toHaveLength(1);
    expect(keepAlive[0].schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });
});
