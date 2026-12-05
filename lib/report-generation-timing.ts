// How long a Protocol run can last, and when a `generating` report counts as abandoned.
//
// The run happens inside `startReportGenerationAction`, a Server Action invoked from the report
// page, so it is bounded by that page's `maxDuration` (app/report/[id]/layout.tsx: 300 s, the
// Hobby plan's maximum with fluid compute, https://vercel.com/docs/functions/limitations).
// When Vercel kills the function at that limit, or it crashes, the report stays `generating`.
// Once the claim is older than the threshold below, no run can still be alive, so the Owner may
// start the Protocol again. Shared by the server action and the page, so both agree.

/** 10 minutes: twice the 300 s maxDuration, so a live run is never mistaken for a dead one. */
export const GENERATION_STALE_AFTER_MS = 10 * 60 * 1000;

export interface GenerationClaim {
  status: 'pending' | 'generating' | 'complete' | 'error';
  /** A Date on the server; the ISO string the report endpoint sends on the page. */
  generationStartedAt?: Date | string | null;
}

/** Claims made before this time belong to runs that can no longer be alive. */
export function staleGenerationCutoff(now: number = Date.now()): Date {
  return new Date(now - GENERATION_STALE_AFTER_MS);
}

/**
 * True for a `generating` report whose run was claimed longer ago than any run can last, or
 * that has no claim time at all (it was claimed before claim times were recorded).
 */
export function isGenerationStale(report: GenerationClaim, now: number = Date.now()): boolean {
  if (report.status !== 'generating') return false;
  if (report.generationStartedAt == null) return true;
  return new Date(report.generationStartedAt).getTime() < staleGenerationCutoff(now).getTime();
}
