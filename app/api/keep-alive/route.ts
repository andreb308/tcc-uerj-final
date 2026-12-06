import { createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/prisma';

// ---------------------------------------------------------------------------
// GET /api/keep-alive — daily keep-alive for the Free Supabase project
// ---------------------------------------------------------------------------
// Supabase pauses a Free project after a week without enough user database activity
// (https://supabase.com/docs/guides/platform/free-project-pausing). Vercel Cron calls this once
// a day (see vercel.json) and it runs one cheap read on the reports table through Prisma, the
// same kind of query the app makes. Only Vercel Cron may call it: Vercel sends
// `Authorization: Bearer <CRON_SECRET>` (https://vercel.com/docs/cron-jobs/manage-cron-jobs).
// ---------------------------------------------------------------------------

// Never serve a cached response: every invocation must reach the database.
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!isFromVercelCron(request)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  await prisma.report.findFirst({ select: { id: true } });

  return Response.json({ ok: true });
}

function isFromVercelCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');
  if (!secret || !authorization) return false;

  // Compare digests so the check takes the same time whatever the header holds.
  return timingSafeEqual(sha256(authorization), sha256(`Bearer ${secret}`));
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
