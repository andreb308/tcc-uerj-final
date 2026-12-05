import pg from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/report/[id]/route';
import { OTHER_USER, OWNER, generatorCalls, seedReport, signInAs, testDb } from '@/test/helpers';

function getReport(id: string) {
  return GET(new Request(`http://localhost/api/report/${id}`), {
    params: Promise.resolve({ id }),
  });
}

/** Every SQL statement Prisma sends goes through a pg Client, so this sees all of them. */
function spyOnSql() {
  const query = vi.spyOn(pg.Client.prototype, 'query');
  return () =>
    query.mock.calls.map(([sql]) => (typeof sql === 'string' ? sql : (sql as { text: string }).text));
}

describe('GET /api/report/[id]', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['an anonymous visitor', () => {}],
    ['a signed-in user who is not the Owner', () => signInAs(OTHER_USER)],
    ['the Owner', () => signInAs(OWNER)],
  ])(
    'returns a pending report to %s without writing or starting the Protocol',
    async (_viewer, actAs) => {
      const { id } = await seedReport({ userId: OWNER, status: 'pending' });
      actAs();
      const statements = spyOnSql();

      const res = await getReport(id);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id, status: 'pending', reportData: null });
      expect(generatorCalls()).toEqual([]);
      expect(statements().filter((sql) => /\b(insert|update|delete)\b/i.test(sql))).toEqual([]);
    }
  );

  it('returns 404 for an unknown ID', async () => {
    const res = await getReport('does-not-exist');

    expect(res.status).toBe(404);
  });

  it('returns 500, not 404, when the database fails', async () => {
    const { id } = await seedReport({ userId: OWNER, status: 'complete' });
    vi.spyOn(testDb.report, 'findUnique').mockRejectedValue(new Error('connection terminated'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await getReport(id);

    expect(res.status).toBe(500);
  });
});
