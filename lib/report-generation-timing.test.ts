import { describe, expect, it } from 'vitest';
import { GENERATION_STALE_AFTER_MS, isGenerationStale } from '@/lib/report-generation-timing';

const NOW = new Date('2026-12-05T12:00:00Z').getTime();
const ago = (ms: number) => new Date(NOW - ms);

describe('isGenerationStale', () => {
  it('outlasts the longest run Vercel allows (maxDuration 300 s), with margin', () => {
    expect(GENERATION_STALE_AFTER_MS).toBeGreaterThan(300_000);
  });

  it('is false for a run claimed recently', () => {
    expect(isGenerationStale({ status: 'generating', generationStartedAt: ago(60_000) }, NOW)).toBe(
      false
    );
  });

  it('is true for a run claimed longer ago than the threshold', () => {
    expect(
      isGenerationStale(
        { status: 'generating', generationStartedAt: ago(GENERATION_STALE_AFTER_MS + 1) },
        NOW
      )
    ).toBe(true);
  });

  it('accepts the ISO string the report endpoint sends to the page', () => {
    expect(
      isGenerationStale(
        {
          status: 'generating',
          generationStartedAt: ago(GENERATION_STALE_AFTER_MS + 1).toISOString(),
        },
        NOW
      )
    ).toBe(true);
  });

  it('is true for a generating report with no claim time (left over from before it was recorded)', () => {
    expect(isGenerationStale({ status: 'generating', generationStartedAt: null }, NOW)).toBe(true);
  });

  it('is false for any status other than generating', () => {
    for (const status of ['pending', 'complete', 'error'] as const) {
      expect(
        isGenerationStale({ status, generationStartedAt: ago(GENERATION_STALE_AFTER_MS * 2) }, NOW)
      ).toBe(false);
    }
  });
});
