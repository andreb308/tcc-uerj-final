// Stand-in for the AI report generator (`@/lib/report-generator`). test/setup.ts mocks that
// module with `reportGeneratorMock`, so no test ever reaches the AI provider.
// Before each test the stub is reset to return `GENERATED_REPORT`.
import { vi } from 'vitest';
import type { ReportGenerationInput, ReportGenerator } from '@/lib/report-generator';
import type { ReportData } from '@/lib/schemas/report';

/** What the stubbed generator returns unless a test says otherwise. */
export const GENERATED_REPORT: ReportData = {
  id: 'generated-1',
  metadata: { album: 'Construção', year: 1971, genre: 'MPB', bpm: 100, musicalKey: 'A minor' },
  thesis: { summary: 'Summary', extendedAnalysis: 'Extended', instructorNote: 'Note' },
  dataMetrics: {
    wordCount: 300,
    uniqueStems: 150,
    complexity: 0.8,
    complexityLabel: 'High',
    rhymeDensity: 4,
    dialectMap: [{ label: 'Carioca', value: 60 }],
  },
  idioms: [{ term: 'Construção', definition: 'Construction' }],
};

const generate = vi.fn<ReportGenerator['generate']>();

/** Makes the next generator calls resolve with `data`. */
export function stubGeneratorResult(data: ReportData): void {
  generate.mockResolvedValue(data);
}

/** Makes the next generator calls fail with `error`. */
export function stubGeneratorFailure(error: Error = new Error('AI provider failed')): void {
  generate.mockRejectedValue(error);
}

/** The inputs the generator was called with during this test, in order. */
export function generatorCalls(): ReportGenerationInput[] {
  return generate.mock.calls.map(([input]) => input);
}

/** Back to the default: every call resolves with `GENERATED_REPORT`. */
export function resetGenerator(): void {
  generate.mockReset();
  generate.mockResolvedValue(GENERATED_REPORT);
}

/** Module replacement for `@/lib/report-generator`. */
export const reportGeneratorMock = {
  reportGenerator: { generate } satisfies ReportGenerator,
};
