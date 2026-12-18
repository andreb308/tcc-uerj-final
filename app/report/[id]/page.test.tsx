import { StrictMode, Suspense } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { ReportData, ReportRecord } from '@/lib/schemas/report';
import type { StartReportGenerationResult } from '@/app/actions/report';
import ReportPage from './page';

// The page's outside edges are the only fakes: the route params, the signed-in user, the
// Server Action that runs the Protocol, and the report endpoint. Everything else is real.
type StartReportGeneration = (id: string) => Promise<StartReportGenerationResult>;
const edges = vi.hoisted(() => ({
  signedInUserId: null as string | null,
  startReportGeneration: null as unknown as Mock<StartReportGeneration>,
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'report-1' }),
}));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isLoaded: true, userId: edges.signedInUserId }),
}));
vi.mock('@/app/actions/report', () => ({
  startReportGenerationAction: (id: string) => edges.startReportGeneration(id),
}));

const OWNER = 'user-owner';

const reportData: ReportData = {
  id: 'RPT-0001',
  metadata: { album: 'Test Album', year: 2001, genre: 'Rock', bpm: 120, musicalKey: 'C' },
  thesis: {
    summary: 'A song about leaving home.',
    extendedAnalysis: 'More on leaving home.',
    instructorNote: 'Mind the idioms.',
  },
  dataMetrics: {
    wordCount: 120,
    uniqueStems: 80,
    complexity: 0.5,
    complexityLabel: 'Mid',
    rhymeDensity: 3,
    dialectMap: [
      { label: 'A', value: 50 },
      { label: 'B', value: 60 },
      { label: 'C', value: 70 },
    ],
  },
  idioms: [{ term: 'hit the road', definition: 'to leave' }],
};

function pendingReport(): ReportRecord {
  return {
    id: 'report-1',
    userId: OWNER,
    status: 'pending',
    artist: 'The Testers',
    trackTitle: 'Leaving Home',
    targetLanguage: 'ENGLISH' as ReportRecord['targetLanguage'],
    artifactData: 'hit the road\nnever look back',
    albumCover: { medium: 'https://covers.test/leaving-home.jpg' },
    reportData: null,
    chatHistory: null,
    createdAt: new Date('2026-12-17T10:00:00Z'),
    generationStartedAt: null,
  };
}

function completeReport(): ReportRecord {
  return { ...pendingReport(), status: 'complete', reportData };
}

/** What the report endpoint returns. Tests change it to move the report along. */
let storedReport: ReportRecord;

function renderReportPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <Suspense fallback={<p>Loading report</p>}>
          <ReportPage />
        </Suspense>
      </QueryClientProvider>
    </StrictMode>
  );
}

beforeEach(() => {
  edges.signedInUserId = OWNER;
  storedReport = pendingReport();
  edges.startReportGeneration = vi.fn<StartReportGeneration>();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(storedReport), { status: 200 }))
  );
  // Browser features jsdom doesn't have and the complete report uses.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  window.matchMedia ??= (query: string) =>
    Object.assign(new EventTarget(), {
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
    }) as MediaQueryList;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Report page', () => {
  it("shows the Owner's new report as soon as the Protocol finishes, without a refresh", async () => {
    edges.startReportGeneration.mockImplementation(async (): Promise<StartReportGenerationResult> => {
      storedReport = completeReport();
      return { ok: true, report: completeReport() };
    });

    renderReportPage();

    expect(await screen.findByText('A song about leaving home.')).toBeInTheDocument();
    expect(screen.queryByText('Protocol Running')).not.toBeInTheDocument();
  });

  it('offers the Owner a rerun when the Protocol could not be started, instead of waiting', async () => {
    edges.startReportGeneration.mockRejectedValue(new Error('network down'));

    renderReportPage();

    const failure = await screen.findByRole('alert');
    expect(within(failure).getByText('Protocol Failed')).toBeInTheDocument();
    expect(within(failure).getByRole('button', { name: 'Rerun Protocol' })).toBeInTheDocument();
    expect(screen.queryByText('Protocol Running')).not.toBeInTheDocument();
  });

  it('runs the Protocol again when the Owner reruns it after a failed start', async () => {
    edges.startReportGeneration
      .mockRejectedValueOnce(new Error('network down'))
      .mockImplementationOnce(async (): Promise<StartReportGenerationResult> => {
        storedReport = completeReport();
        return { ok: true, report: completeReport() };
      });

    renderReportPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Rerun Protocol' }));

    expect(await screen.findByText('A song about leaving home.')).toBeInTheDocument();
    expect(edges.startReportGeneration).toHaveBeenCalledTimes(2);
  });

  it('shows the Protocol running while the Owner reruns a failed report', async () => {
    storedReport = { ...pendingReport(), status: 'error' };
    edges.startReportGeneration.mockReturnValue(new Promise(() => {}));

    renderReportPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Rerun Protocol' }));

    const running = await screen.findByRole('status');
    expect(within(running).getByText('Protocol Running')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rerun Protocol' })).not.toBeInTheDocument();
  });

  it('starts the Protocol exactly once for the Owner', async () => {
    edges.startReportGeneration.mockImplementation(async (): Promise<StartReportGenerationResult> => {
      storedReport = completeReport();
      return { ok: true, report: completeReport() };
    });

    renderReportPage();
    await screen.findByText('A song about leaving home.');

    expect(edges.startReportGeneration).toHaveBeenCalledTimes(1);
    expect(edges.startReportGeneration).toHaveBeenCalledWith('report-1');
  });

  it('never starts the Protocol for someone who is not the Owner', async () => {
    edges.signedInUserId = 'user-visitor';

    renderReportPage();

    const waiting = await screen.findByRole('status');
    expect(within(waiting).getByText('Awaiting Protocol')).toBeInTheDocument();
    expect(edges.startReportGeneration).not.toHaveBeenCalled();
  });

  it('shows the report taking shape while the Protocol runs, with no card over it', async () => {
    edges.startReportGeneration.mockReturnValue(new Promise(() => {}));

    renderReportPage();

    const running = await screen.findByRole('status');
    expect(within(running).getByText('Protocol Running')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Leaving Home // The Testers' })
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Album Cover' })).toHaveAttribute(
      'src',
      'https://covers.test/leaving-home.jpg'
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Return to Homepage' })).not.toBeInTheDocument();
  });

  it('shows a waiting report to someone who is not the Owner with no card over it', async () => {
    edges.signedInUserId = 'user-visitor';

    renderReportPage();

    const waiting = await screen.findByRole('status');
    expect(within(waiting).getByText('Awaiting Protocol')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Leaving Home // The Testers' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Return to Homepage' })).not.toBeInTheDocument();
  });

  it('offers the Owner a rerun of an interrupted run in a card over the report', async () => {
    storedReport = { ...pendingReport(), status: 'generating', generationStartedAt: null };

    renderReportPage();

    const interrupted = await screen.findByRole('alert');
    expect(within(interrupted).getByText('Protocol Interrupted')).toBeInTheDocument();
    expect(within(interrupted).getByRole('button', { name: 'Rerun Protocol' })).toBeInTheDocument();
    // The report behind the card is hidden from assistive tech: only the card's title is met.
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(edges.startReportGeneration).not.toHaveBeenCalled();
  });

  it('shows a failed report to someone who is not the Owner without a rerun', async () => {
    edges.signedInUserId = 'user-visitor';
    storedReport = { ...pendingReport(), status: 'error' };

    renderReportPage();

    const failure = await screen.findByRole('alert');
    expect(within(failure).getByText('Protocol Failed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rerun Protocol' })).not.toBeInTheDocument();
  });

  it('keeps a tall failure card scrollable into view instead of clipping its top', async () => {
    edges.startReportGeneration.mockRejectedValue(new Error('network down'));

    renderReportPage();

    const failure = await screen.findByRole('alert');
    expect(failure).toHaveClass('my-auto');
    expect(failure.parentElement).toHaveClass('items-start', 'overflow-y-auto');
    expect(failure.parentElement).not.toHaveClass('items-center');
  });
});
