'use client';

import type { ReactNode } from 'react';
import { FingerprintIcon } from '@phosphor-icons/react';

import type { ReportRecord } from '@/lib/schemas/report';
import { cn } from '@/lib/utils';

// The frame of an Analysis Report, shared by the finished report and its skeleton so that the
// cover, Track title and artist sit in exactly the same place while the Protocol runs and after.

/** The page column the report sits in. */
export const reportMainClassName =
  'grow flex flex-col w-full max-w-[1400px] mx-auto p-0 sm:p-4 md:p-8 lg:p-12 print:p-0 print:max-w-none';

/** The bordered sheet holding the header, the three sections and the footer. */
export const reportSheetClassName =
  'flex flex-col border border-ink bg-background shadow-panel print:shadow-none print:border-2';

/** The white frame around the album cover. The finished report makes it a button. */
export const reportCoverFrameClassName =
  'relative p-1 border border-ink rounded-none bg-white text-left block overflow-visible shrink-0';

const coverSizeClassName = 'size-28 sm:size-36 md:size-48';

/** The album cover at its size in the report header, or a grey block of that size without one. */
export function ReportCover({
  albumCover,
  fallbackSrc,
}: {
  albumCover?: ReportRecord['albumCover'];
  /** Shown when the report has no cover. Without it, a grey block of the same size. */
  fallbackSrc?: string;
}) {
  const src = albumCover?.medium || albumCover?.big || albumCover?.small || fallbackSrc;
  if (!src) {
    // inline-block, like the image, so it sits on the same line box.
    return (
      <span
        aria-hidden="true"
        className={cn('inline-block animate-pulse bg-gray-400', coverSizeClassName)}
      />
    );
  }
  return (
    <img
      alt="Album Cover"
      className={cn(coverSizeClassName, 'object-cover pointer-events-none')}
      src={src}
    />
  );
}

/** A grey block standing in for content that only exists once the report is complete. */
export function SkeletonBlock({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn('block animate-pulse bg-gray-400 rounded-md', className)} />
  );
}

/**
 * The report header: id line, cover, Track title and artist, then the metadata and actions
 * bar. Without a Track title and artist, grey blocks take the title's place.
 */
export function ReportHeader({
  reportId,
  cover,
  trackTitle,
  artist,
  metadata,
  actions,
}: {
  reportId?: string;
  cover: ReactNode;
  trackTitle?: string;
  artist?: string;
  metadata: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="border-b border-ink p-4 sm:p-8 md:p-12 relative overflow-hidden">
      <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
        <FingerprintIcon className="h-20 w-20 sm:h-24 sm:w-24 md:h-32 md:w-32" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-4 sm:gap-6 relative z-10">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-ink/30 pb-4">
          <span className="font-mono text-xs sm:text-sm uppercase tracking-widest text-muted-foreground">
            Analysis_Report // {reportId ?? <SkeletonBlock className="inline-block h-3 w-40 align-middle" />}
          </span>
          <div className="flex items-center gap-2">
            <div className="size-2 bg-alert rounded-full animate-pulse"></div>
            <span className="font-mono text-xs font-bold uppercase text-alert">Confidential</span>
          </div>
        </div>
        <div className="flex flex-col md:flex-row items-center gap-4 sm:gap-6 mb-4">
          {cover}
          <div className="flex-grow text-center md:text-left">
            {trackTitle !== undefined && artist !== undefined ? (
              <h1 className="font-display text-3xl sm:text-5xl md:text-7xl font-bold uppercase leading-[0.9] tracking-tighter">
                {trackTitle} {'//'} <br className="hidden md:inline" />
                {artist}
              </h1>
            ) : (
              <div
                aria-hidden="true"
                className="font-display text-3xl sm:text-5xl md:text-7xl font-bold uppercase leading-[0.9] tracking-tighter flex flex-col items-center md:items-start"
              >
                <SkeletonBlock className="h-[0.8em] my-[0.05em] w-[6em]" />
                <SkeletonBlock className="h-[0.8em] my-[0.05em] w-[4em]" />
              </div>
            )}
          </div>
        </div>
        {/* Metadata & Actions Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-4 border-t border-ink/20">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-xs md:text-sm text-ink">
            {metadata}
          </div>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">{actions}</div>
        </div>
      </div>
    </div>
  );
}
