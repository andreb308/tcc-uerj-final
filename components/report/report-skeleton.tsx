'use client';

import type { ReactNode } from 'react';

import type { ReportRecord } from '@/lib/schemas/report';
import {
  ReportCover,
  ReportHeader,
  SkeletonBlock,
  reportCoverFrameClassName,
  reportMainClassName,
  reportSheetClassName,
} from '@/components/report/report-layout';
import { cn } from '@/lib/utils';

const metadataPlaceholders = [
  { label: 'ALBUM:', valueWidth: 'w-[24ch]' },
  { label: 'GENRE:', valueWidth: 'w-[10ch]' },
  { label: 'YEAR:', valueWidth: 'w-[4ch]' },
  { label: 'KEY:', valueWidth: 'w-[9ch]' },
];

/**
 * The shape of an Analysis Report whose contents are still to come, laid out like the finished
 * report. Given the report, it shows its real cover, Track title and artist where the finished
 * report puts them; before any report data has loaded, grey blocks stand in for them too.
 */
export function ReportSkeleton({
  report,
  behindCard = false,
  children,
}: {
  report?: Pick<ReportRecord, 'id' | 'trackTitle' | 'artist' | 'albumCover'>;
  /** Drawn behind a card: hidden from assistive tech, unreachable, and not printed. */
  behindCard?: boolean;
  children?: ReactNode;
}) {
  return (
    <main
      className={cn(reportMainClassName, behindCard && 'print:hidden')}
      aria-hidden={behindCard || undefined}
      inert={behindCard}
    >
      {children}
      <div className={reportSheetClassName}>
        <ReportHeader
          reportId={report?.id}
          trackTitle={report?.trackTitle}
          artist={report?.artist}
          cover={
            <div className={reportCoverFrameClassName}>
              <ReportCover albumCover={report?.albumCover} />
            </div>
          }
          // The real labels, with blocks the width of typical values, so the rows wrap and
          // stand as tall as a finished report's with a one-line album.
          metadata={metadataPlaceholders.map(({ label, valueWidth }, index) => (
            <div key={label} className={cn(index === 0 && 'max-w-xs sm:max-w-sm md:max-w-md truncate')}>
              <span className="text-muted-foreground">{label}</span>{' '}
              <SkeletonBlock className={cn('inline-block h-[0.75em] align-middle', valueWidth)} />
            </div>
          ))}
          // The height of the real Inspect Lyrics button.
          actions={<SkeletonBlock className="h-10 sm:h-11 w-44 print:hidden" />}
        />

        {/* ── Content Grid ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-ink print:grid-cols-12 print:divide-y-0 print:divide-x">
          {/* Section 01 — Thesis */}
          <div className="lg:col-span-5 print:col-span-5 p-4 sm:p-8 flex flex-col gap-6">
            <h3 className="font-display text-2xl font-bold uppercase border-b border-ink pb-2">
              01 // Thesis Statement
            </h3>
            <div className="flex flex-col gap-4">
              <SkeletonBlock className="h-4 w-full" />
              <SkeletonBlock className="h-4 w-11/12" />
              <SkeletonBlock className="h-4 w-full" />
              <SkeletonBlock className="h-4 w-5/6" />
              <SkeletonBlock className="h-4 w-full" />
            </div>
            <div className="mt-auto pt-8">
              <div className="border border-ink p-4 bg-paper-dim">
                <SkeletonBlock className="h-3 w-32 mb-2" />
                <SkeletonBlock className="h-6 w-full" />
                <SkeletonBlock className="h-6 w-3/4 mt-2" />
              </div>
            </div>
          </div>

          {/* Section 02 — Data */}
          <div className="lg:col-span-3 print:col-span-3 bg-paper-dim/30 flex flex-col">
            <div className="p-4 border-b border-ink">
              <h3 className="font-display text-lg font-bold uppercase">02 // Data</h3>
            </div>
            <div className="flex flex-col divide-y divide-ink/20">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="p-4 flex justify-between items-center">
                  <SkeletonBlock className="h-3 w-24" />
                  <SkeletonBlock className="h-4 w-8" />
                </div>
              ))}
            </div>
            <div className="p-4 border-t border-ink mt-auto">
              <SkeletonBlock className="aspect-square w-full rounded-none" />
              <SkeletonBlock className="h-3 w-24 mx-auto mt-2" />
            </div>
          </div>

          {/* Section 03 — Idiom Decoder */}
          <div className="lg:col-span-4 print:col-span-4 flex flex-col">
            <div className="p-4 border-b border-ink flex items-center justify-between bg-paper-dim/40">
              <h3 className="font-display text-lg font-bold uppercase">03 // Idiom Decoder</h3>
            </div>
            <div className="grow p-4 flex flex-col gap-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex gap-4">
                  <SkeletonBlock className="h-4 w-1/3 shrink-0" />
                  <div className="flex flex-col gap-2 w-full">
                    <SkeletonBlock className="h-3 w-full" />
                    <SkeletonBlock className="h-3 w-5/6" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Footer ── */}
        <div className="border-t border-ink bg-paper p-4 flex flex-col md:flex-row justify-between items-center text-xs uppercase tracking-wider gap-4">
          <SkeletonBlock className="h-4 w-48" />
          <div className="h-px w-full md:w-32 bg-ink/20"></div>
          <div className="flex items-center gap-4">
            <SkeletonBlock className="h-4 w-24" />
            <SkeletonBlock className="h-4 w-36" />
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
        <SkeletonBlock className="mt-8 inline-block h-9 w-56 rounded-none" />
      </div>
    </main>
  );
}
