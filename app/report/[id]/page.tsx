'use client';

import * as React from 'react';
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ChatCircleDotsIcon,
  CircleNotchIcon,
  FingerprintIcon,
  ScrollIcon,
  SidebarSimpleIcon,
  SparkleIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  useMutation,
  useMutationState,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';

import type { ReportData, ReportRecord } from '@/lib/schemas/report';
import { startReportGenerationAction } from '@/app/actions/report';
import { isGenerationStale } from '@/lib/report-generation-timing';
import { Modal, ModalBody, ModalContent, ModalTrigger } from '@/components/ui/animated-modal';
import {
  LyricsInspectorSheet,
  parseLyrics,
} from '@/components/report/lyrics-inspector-sheet';
import { ReportSkeleton } from '@/components/report/report-skeleton';
import { cn } from '@/lib/utils';

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const { isLoaded, userId: clientUserId } = useAuth();
  const queryClient = useQueryClient();

  // Read-only shared view. Opening a report never starts the Protocol by itself.
  const { data: report, dataUpdatedAt } = useSuspenseQuery<ReportRecord>({
    queryKey: ['report', id],
    queryFn: async () => {
      const res = await fetch(`/api/report/${id}`);
      if (!res.ok) {
        throw new Error((await res.json()).error);
      }
      return res.json();
    },
    refetchOnWindowFocus: false,
    // Poll only while a newer state is on its way: a run is in progress, or the Owner's own
    // pending report is about to start. Nothing starts a pending report for anyone else, so
    // other viewers don't poll it.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data || isGenerationStale(data)) return false;
      const viewerIsOwner = isLoaded && !!clientUserId && clientUserId === data.userId;
      const awaitingNewState =
        data.status === 'generating' || (data.status === 'pending' && viewerIsOwner);
      return awaitingNewState ? 5000 : false;
    },
  });

  // A run killed mid-way (timeout or crash) leaves the report `generating`; once its claim is
  // older than any run can last, the Owner may rerun it. Judged at the last fetch, which polling
  // keeps current while the report is generating.
  const isStalled = isGenerationStale(report, dataUpdatedAt);

  const isOwner = isLoaded && !!clientUserId && clientUserId === report.userId;

  // Owner only: the server refuses everyone else, and reports that are complete or generating.
  // Keyed so its progress can be read from the mutation cache below.
  const generationKey = ['report-generation', id];
  const generation = useMutation({
    mutationKey: generationKey,
    mutationFn: () => startReportGenerationAction(id),
    onSuccess: (result) => {
      if ('report' in result) {
        queryClient.setQueryData(['report', id], result.report);
      } else {
        void queryClient.invalidateQueries({ queryKey: ['report', id] });
      }
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ['report', id] });
    },
  });

  // The Owner's newly created report runs the Protocol as soon as they open it.
  const shouldAutoStart = isOwner && report.status === 'pending' && !report.reportData;
  const autoStarted = React.useRef(false);
  const { mutate: startGeneration } = generation;
  React.useEffect(() => {
    if (shouldAutoStart && !autoStarted.current) {
      autoStarted.current = true;
      startGeneration();
    }
  }, [shouldAutoStart, startGeneration]);

  // Progress of the latest run, read from the mutation cache rather than from `generation`:
  // in development, React Strict Mode remounts the page and the mutation's own observer never
  // reattaches, so `generation.isPending` would stay true after the run finished.
  const generationRuns = useMutationState({
    filters: { mutationKey: generationKey },
    select: (run) => run.state.status,
  });
  const latestRun = generationRuns.at(-1);

  if (report.status === 'complete' && report.reportData) {
    return (
      <CompleteReport
        report={report}
        reportData={report.reportData}
        canChat={isOwner}
      />
    );
  }

  // The start request itself failed (network, server error) before the report was claimed: it
  // is still pending, so offer the Owner a retry instead of waiting on it forever.
  const startFailed = isOwner && report.status === 'pending' && latestRun === 'error';

  // A rerun in flight wins over the error it is replacing: the report stays `error` (or stalled)
  // until the server claims it, and it isn't polled meanwhile.
  const runInFlight = latestRun === 'pending';

  if (!runInFlight && (report.status === 'error' || isStalled || startFailed)) {
    return (
      <ReportProtocolState
        report={report}
        state={isStalled ? 'stalled' : 'error'}
        onRerun={isOwner ? () => generation.mutate() : undefined}
      />
    );
  }

  if (runInFlight || report.status === 'generating') {
    return <ReportProtocolState report={report} state="generating" />;
  }

  return <ReportProtocolState report={report} state="pending" />;
}

/**
 * Shown while an Analysis Report has no contents to display: waiting for the Protocol, running
 * it, after it failed, or after a run was cut off without finishing. Only the Owner is offered a
 * rerun from `error` or `stalled`. The card sits like a modal over a dimmed skeleton of the
 * report; the site header stays above both and usable. Print keeps only the card.
 */
function ReportProtocolState({
  report,
  state,
  onRerun,
}: {
  report: ReportRecord;
  state: 'pending' | 'generating' | 'error' | 'stalled';
  onRerun?: () => void;
}) {
  const copy = {
    pending: {
      title: 'Awaiting Protocol',
      body: 'This Analysis Report has not been generated yet. Check back later.',
    },
    generating: {
      title: 'Protocol Running',
      body: 'The analysis is being generated. This can take a few minutes.',
    },
    stalled: {
      title: 'Protocol Interrupted',
      body: onRerun
        ? 'The last run stopped before finishing. You can run the Protocol again.'
        : 'The last run stopped before finishing.',
    },
    error: {
      title: 'Protocol Failed',
      body: onRerun
        ? 'The analysis could not be generated. You can run the Protocol again.'
        : 'The analysis could not be generated.',
    },
  }[state];

  return (
    <main className="grow flex flex-col">
      <div aria-hidden="true" inert className="grow flex flex-col print:hidden">
        <ReportSkeleton />
      </div>
      {/* Below the sticky site header (z-50), so the header stays visible and usable. */}
      <div aria-hidden="true" className="fixed inset-0 z-40 bg-ink/65 print:hidden" />
      <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto px-4 pt-16 pb-4 sm:px-8 print:static print:p-8">
        <div
          className="w-full max-w-xl border border-ink bg-background shadow-panel p-8 font-mono text-center flex flex-col items-center gap-4"
          role={state === 'error' || state === 'stalled' ? 'alert' : 'status'}
          aria-live="polite"
        >
          <span className="text-xs uppercase tracking-widest text-muted-foreground">
            Analysis_Report // {report.id}
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase leading-tight">
            {report.trackTitle} {'//'} {report.artist}
          </h1>
          <div className="flex items-center gap-2">
            {state === 'error' || state === 'stalled' ? (
              <WarningIcon className="size-5 text-alert" weight="bold" aria-hidden="true" />
            ) : (
              <CircleNotchIcon
                className={cn('size-5', state === 'generating' && 'animate-spin')}
                weight="bold"
                aria-hidden="true"
              />
            )}
            <h2
              className={cn(
                'text-lg font-bold uppercase',
                state === 'error' || state === 'stalled' ? 'text-alert' : 'text-foreground'
              )}
            >
              {copy.title}
            </h2>
          </div>
          <p className="text-sm text-muted-foreground">{copy.body}</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
            {onRerun && (
              <button
                type="button"
                onClick={onRerun}
                className="cursor-pointer inline-flex items-center gap-2 border-2 border-ink bg-primary text-primary-foreground px-4 py-2 text-xs font-bold uppercase tracking-wider transition-colors hover:bg-background hover:text-foreground"
              >
                <ArrowClockwiseIcon className="h-4 w-4" weight="bold" aria-hidden="true" />
                Rerun Protocol
              </button>
            )}
            <Link
              href="/"
              className="cursor-pointer inline-flex items-center gap-2 border border-ink bg-paper px-4 py-2 text-xs font-bold uppercase tracking-wider transition-colors hover:bg-ink hover:text-paper"
            >
              <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
              Return to Homepage
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}

function CompleteReport({
  report,
  reportData,
  canChat,
}: {
  report: ReportRecord;
  reportData: ReportData;
  canChat: boolean;
}) {
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false);
  const [activeIdiomTerm, setActiveIdiomTerm] = React.useState<string>('');

  const lyricLines = React.useMemo(() => parseLyrics(report.artifactData), [report.artifactData]);

  const mapPoints = reportData.dataMetrics.dialectMap;
  const angleStep = (2 * Math.PI) / mapPoints.length;
  // Offset by -π/2 so the first axis points up
  const toXY = (value: number, index: number) => {
    const angle = angleStep * index - Math.PI / 2;
    const r = (value / 100) * 40; // max radius 40 in a 100x100 viewBox
    return { x: 50 + r * Math.cos(angle), y: 50 + r * Math.sin(angle) };
  };
  const polygonPoints = mapPoints
    .map((p, i) => {
      const { x, y } = toXY(p.value, i);
      return `${x},${y}`;
    })
    .join(' ');

  const maxPolygonPoints = mapPoints
    .map((_, i) => {
      const { x, y } = toXY(100, i);
      return `${x},${y}`;
    })
    .join(' ');

  const getPointsAtPercent = (percent: number) => {
    return mapPoints
      .map((_, i) => {
        const { x, y } = toXY(percent, i);
        return `${x},${y}`;
      })
      .join(' ');
  };

  // Handle clicking an idiom row in Section 03: opens left drawer and highlights term
  const handleIdiomRowClick = (term: string) => {
    setActiveIdiomTerm(term);
    setIsDrawerOpen(true);
  };

  return (
    <main className="grow flex flex-col w-full max-w-[1400px] mx-auto p-0 sm:p-4 md:p-8 lg:p-12 print:p-0 print:max-w-none">
      {/* ── Left-Sided Corpus Inspector Sheet (ADR 0006) ── */}
      <LyricsInspectorSheet
        report={report}
        open={isDrawerOpen}
        onOpenChange={(open) => {
          setIsDrawerOpen(open);
          if (!open) setActiveIdiomTerm('');
        }}
        activeIdiomTerm={activeIdiomTerm}
        className="hidden" // Controlled by header button and Section 03 table rows
      />

      <div className="flex flex-col border border-ink bg-background shadow-panel print:shadow-none print:border-2">
        {/* ── Header ── */}
        <div className="border-b border-ink p-4 sm:p-8 md:p-12 relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
            <FingerprintIcon className="h-20 w-20 sm:h-24 sm:w-24 md:h-32 md:w-32" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-4 sm:gap-6 relative z-10">
            <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-ink/30 pb-4">
              <span className="font-mono text-xs sm:text-sm uppercase tracking-widest text-muted-foreground">
                Analysis_Report // {report.id}
              </span>
              <div className="flex items-center gap-2">
                <div className="size-2 bg-alert rounded-full animate-pulse"></div>
                <span className="font-mono text-xs font-bold uppercase text-alert">
                  Confidential
                </span>
              </div>
            </div>
            <div className="flex flex-col md:flex-row items-center gap-4 sm:gap-6 mb-4">
              <Modal>
                <ModalTrigger className="p-1 border border-ink rounded-none bg-white text-left block overflow-visible cursor-pointer transition-all duration-150 hover:shadow-[4px_4px_0px_0px_black] shrink-0">
                  <img
                    alt="Album Cover"
                    className="size-28 sm:size-36 md:size-48 object-cover pointer-events-none"
                    src={
                      report.albumCover?.medium ||
                      report.albumCover?.big ||
                      report.albumCover?.small ||
                      'https://placehold.co/600x600?text=Album+Cover'
                    }
                  />
                </ModalTrigger>
                <ModalBody className="bg-white border-2 border-ink p-2 rounded-none shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] flex flex-col justify-center items-center">
                  <ModalContent className="p-2 flex items-center justify-center w-full h-full grow overflow-hidden">
                    <img
                      alt="Album Cover Fullscreen"
                      className="max-w-full max-h-full object-contain border border-ink"
                      src={
                        report.albumCover?.xl ||
                        report.albumCover?.big ||
                        report.albumCover?.medium ||
                        'https://placehold.co/1024x1024?text=Album+Cover'
                      }
                    />
                  </ModalContent>
                </ModalBody>
              </Modal>
              <div className="flex-grow text-center md:text-left">
                <h1 className="font-display text-3xl sm:text-5xl md:text-7xl font-bold uppercase leading-[0.9] tracking-tighter">
                  {report.trackTitle} {'//'} <br className="hidden md:inline" />
                  {report.artist}
                </h1>
              </div>
            </div>
            {/* Metadata & Actions Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-4 border-t border-ink/20">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-xs md:text-sm text-ink">
                <div className="max-w-xs sm:max-w-sm md:max-w-md truncate" title={reportData.metadata.album}>
                  <span className="text-muted-foreground">ALBUM:</span>{' '}
                  <span className="font-semibold">{reportData.metadata.album}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">GENRE:</span>{' '}
                  <span className="font-semibold">{reportData.metadata.genre}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">YEAR:</span>{' '}
                  <span className="font-semibold">{reportData.metadata.year}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">KEY:</span>{' '}
                  <span className="font-semibold">{reportData.metadata.musicalKey}</span>
                </div>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
                {/* Left-Sided Drawer Trigger */}
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(true)}
                  className="print:hidden group inline-flex h-10 sm:h-11 items-center gap-2 border-2 border-ink bg-paper px-3 sm:px-4 font-mono text-xs font-bold uppercase tracking-wider transition-all duration-150 hover:bg-ink hover:text-paper hover:shadow-[4px_4px_0px_0px_black] active:translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SidebarSimpleIcon className="size-4 text-alert group-hover:text-paper" weight="bold" />
                  <span>Inspect Lyrics</span>
                  <span className="bg-alert/15 text-alert group-hover:bg-paper group-hover:text-ink px-1.5 py-0.5 text-[10px] font-bold">
                    {lyricLines.length}L
                  </span>
                </button>

                {canChat && (
                  <Link
                    href={`/chat/${report.id}`}
                    className="print:hidden group inline-flex h-10 sm:h-11 shrink-0 items-center justify-center gap-2.5 border-2 border-foreground bg-primary px-4 sm:px-5 font-display text-xs font-bold uppercase tracking-[1.5px] text-primary-foreground transition-all duration-150 hover:bg-background hover:text-foreground hover:shadow-[4px_4px_0px_0px_black] whitespace-nowrap"
                  >
                    <ChatCircleDotsIcon
                      className="size-4 transition-transform duration-150 group-hover:scale-110"
                      weight="bold"
                      aria-hidden="true"
                    />
                    <span>{report.chatHistory ? 'Continue' : 'Start'} Conversation</span>
                    <ArrowRightIcon
                      className="size-4 transition-transform duration-150 group-hover:translate-x-1"
                      weight="bold"
                      aria-hidden="true"
                    />
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── Content Grid ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-ink print:grid-cols-12 print:divide-y-0 print:divide-x">
          {/* Section 01 — Thesis */}
          <div className="lg:col-span-5 print:col-span-5 p-4 sm:p-8 flex flex-col gap-6">
            <h3 className="font-display text-2xl font-bold uppercase border-b border-ink pb-2">
              01 // Thesis Statement
            </h3>
            <div className="prose prose-sm prose-p:font-mono prose-p:text-justify max-w-none">
              <p className="mb-4 text-base leading-relaxed">
                <span className="text-foreground px-1 font-bold mr-1">SUMMARY:</span>
                {reportData.thesis.summary}
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {reportData.thesis.extendedAnalysis}
              </p>
            </div>
            <div className="mt-auto pt-8">
              <div className="border border-ink p-4 bg-paper-dim">
                <p className="font-mono text-xs font-bold uppercase mb-2 text-muted-foreground">
                  AI_INSTRUCTOR_NOTE:
                </p>
                <p className="font-display text-lg italic leading-tight">
                  {reportData.thesis.instructorNote}
                </p>
              </div>
            </div>
          </div>

          {/* Section 02 — Data */}
          <div className="lg:col-span-3 print:col-span-3 bg-paper-dim/30 flex flex-col">
            <div className="p-4 border-b border-ink">
              <h3 className="font-display text-lg font-bold uppercase">02 // Data</h3>
            </div>
            <div className="flex flex-col divide-y divide-ink/20">
              <div className="p-4 flex justify-between items-center hover:bg-white transition-colors group">
                <span className="text-xs uppercase font-bold text-muted-foreground group-hover:text-ink">
                  Word_Count
                </span>
                <span className="font-mono font-bold">{reportData.dataMetrics.wordCount}</span>
              </div>
              <div className="p-4 flex justify-between items-center hover:bg-white transition-colors group">
                <span className="text-xs uppercase font-bold text-muted-foreground group-hover:text-ink">
                  Unique_Stems
                </span>
                <span className="font-mono font-bold">{reportData.dataMetrics.uniqueStems}</span>
              </div>
              <div className="p-4 flex justify-between items-center hover:bg-white transition-colors group">
                <span className="text-xs uppercase font-bold text-muted-foreground group-hover:text-ink">
                  Complexity
                </span>
                <span className="font-mono font-bold text-alert">
                  {reportData.dataMetrics.complexity} ({reportData.dataMetrics.complexityLabel})
                </span>
              </div>
              <div className="p-4 flex justify-between items-center hover:bg-white transition-colors group">
                <span className="text-xs uppercase font-bold text-muted-foreground group-hover:text-ink">
                  Rhyme_Density
                </span>
                <div className="flex gap-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div
                      key={i}
                      className={`w-1 h-3 ${i < reportData.dataMetrics.rhymeDensity ? 'bg-ink' : 'bg-ink/30'}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Dynamic Dialect Map */}
            <div className="p-4 border-t border-ink mt-auto">
              <div className="aspect-square border border-ink relative bg-white p-4">
                <div className="absolute inset-0 bg-[linear-gradient(45deg,#000000_1px,transparent_1px)] bg-size-[10px_10px] opacity-5"></div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-full h-px bg-ink/20"></div>
                  <div className="h-full w-px bg-ink/20 absolute"></div>
                </div>
                <svg className="w-full h-full overflow-visible" viewBox="0 0 100 100">
                  {/* Faded background polygon representing absolute maximum bounds (100) */}
                  <polygon
                    fill="rgba(0,0,0,0.02)"
                    points={maxPolygonPoints}
                    stroke="rgba(0,0,0,0.2)"
                    strokeWidth="1"
                    strokeDasharray="2,2"
                  />
                  {/* Concentric Grid polygons at 25%, 50%, 75% */}
                  {[25, 50, 75].map((percent) => (
                    <polygon
                      key={percent}
                      fill="none"
                      points={getPointsAtPercent(percent)}
                      stroke="rgba(0,0,0,0.15)"
                      strokeWidth="0.75"
                      strokeDasharray="1,3"
                    />
                  ))}
                  {/* Axis Grid Lines from Center to outer maximum bounds */}
                  {mapPoints.map((_, i) => {
                    const { x, y } = toXY(100, i);
                    return (
                      <line
                        key={i}
                        x1="50"
                        y1="50"
                        x2={x}
                        y2={y}
                        stroke="rgba(0,0,0,0.1)"
                        strokeWidth="1"
                        strokeDasharray="1,2"
                      />
                    );
                  })}
                  <polygon
                    fill="rgba(0,0,0,0.1)"
                    points={polygonPoints}
                    stroke="black"
                    strokeWidth="1.5"
                  />
                  {mapPoints.map((point, i) => {
                    const { x, y } = toXY(point.value, i);
                    return (
                      <circle
                        key={point.label}
                        cx={x}
                        cy={y}
                        r="2"
                        fill={i === 0 ? 'red' : 'black'}
                      />
                    );
                  })}
                </svg>
                {/* Labels positioned around the chart */}
                {mapPoints.map((point, i) => {
                  const angle = angleStep * i - Math.PI / 2;
                  // Push labels further out than the chart
                  const lx = 50 + 44 * Math.cos(angle);
                  const ly = 50 + 44 * Math.sin(angle);
                  return (
                    <span
                      key={point.label}
                      className="absolute text-[8px] sm:text-[9px] font-bold -translate-x-1/2 -translate-y-1/2 pointer-events-none whitespace-nowrap"
                      style={{ left: `${lx}%`, top: `${ly}%` }}
                    >
                      {point.label}
                    </span>
                  );
                })}
              </div>
              <p className="text-center text-[10px] uppercase mt-2 font-bold tracking-widest">
                Dialect_Map
              </p>
            </div>
          </div>

          {/* Section 03 — Idiom Decoder (Interactive Two-Way Sync with Left Drawer) */}
          <div className="lg:col-span-4 print:col-span-4 flex flex-col">
            <div className="p-4 border-b border-ink flex items-center justify-between bg-paper-dim/40">
              <h3 className="font-display text-lg font-bold uppercase">03 // Idiom Decoder</h3>
              <span className="font-mono text-[9px] uppercase tracking-wider text-alert font-bold hidden sm:inline-flex items-center gap-1">
                <SparkleIcon className="size-3" weight="fill" />
                <span>Click row to sync left drawer</span>
              </span>
            </div>
            <div className="grow overflow-x-auto w-full">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-paper-dim border-b border-ink">
                  <tr>
                    <th className="px-4 py-3 font-medium border-r border-ink w-1/3" scope="col">
                      Term
                    </th>
                    <th className="px-4 py-3 font-medium" scope="col">
                      Definition
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/20">
                  {reportData.idioms.map((idiom) => {
                    const isSelected =
                      activeIdiomTerm.toLowerCase() === idiom.term.toLowerCase() && isDrawerOpen;

                    return (
                      <tr
                        key={idiom.term}
                        onClick={() => handleIdiomRowClick(idiom.term)}
                        title={`Click to inspect "${idiom.term}" in lyrics drawer`}
                        className={cn(
                          'cursor-pointer transition-all duration-100 group select-none',
                          isSelected
                            ? 'bg-alert text-white font-bold'
                            : 'bg-paper hover:bg-paper-dim'
                        )}
                      >
                        <td
                          className={cn(
                            'px-4 py-3 border-r border-ink font-bold align-top transition-colors',
                            isSelected ? 'text-white' : 'group-hover:text-alert'
                          )}
                        >
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleIdiomRowClick(idiom.term);
                            }}
                            aria-label={`Inspect "${idiom.term}" in the lyrics`}
                            aria-pressed={isSelected}
                            className="flex w-full items-center justify-between gap-1 text-left font-bold cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
                          >
                            <span>{idiom.term}</span>
                            <span aria-hidden="true" className="text-[10px] opacity-60 group-hover:opacity-100 font-mono">
                              ⇥
                            </span>
                          </button>
                        </td>
                        <td
                          className={cn(
                            'px-4 py-3 font-mono text-xs align-top transition-colors',
                            isSelected ? 'text-white/90' : 'text-muted-foreground group-hover:text-ink'
                          )}
                        >
                          {idiom.definition}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* ── Footer ── */}
        <div className="border-t border-ink bg-paper p-4 flex flex-col md:flex-row justify-between items-center text-xs uppercase tracking-wider gap-4">
          <div className="flex items-center gap-2">
            <ScrollIcon className="h-4 w-4" aria-hidden="true" />
            <span>Archived by {"Fulano d'Town"}</span>
          </div>
          <div className="h-px w-full md:w-32 bg-ink/20"></div>
          <div className="flex items-center gap-4">
            <span>{reportData.id}</span>
            <span className="px-2 py-0.5 font-bold">{'2026-08-13-13:00:00'}</span>
          </div>
        </div>

        {/* Color bar */}
        <div className="h-2 w-full flex">
          <div className="h-full w-1/4 bg-black"></div>
          <div className="h-full w-1/4 bg-gray-500"></div>
          <div className="h-full w-1/4 bg-gray-300"></div>
          <div className="h-full w-1/4 bg-paper-dim"></div>
        </div>
      </div>

      <div className="mb-12 text-center print:hidden">
        <Link
          href="/"
          className="mt-8 bg-primary text-primary-foreground px-4 py-2 inline-flex items-center gap-2 text-sm font-mono hover:underline hover:text-alert transition-colors"
        >
          <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
          RETURN TO HOMEPAGE
        </Link>
      </div>
    </main>
  );
}
