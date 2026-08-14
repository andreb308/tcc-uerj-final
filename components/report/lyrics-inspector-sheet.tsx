'use client';

import * as React from 'react';
import {
  CheckIcon,
  CopyIcon,
  MagnifyingGlassIcon,
  XIcon,
  SidebarSimpleIcon,
  TargetIcon,
} from '@phosphor-icons/react';

import { cn } from '@/lib/utils';
import type { ReportRecord, Idiom } from '@/lib/schemas/report';
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
  SheetDescription,
} from '@/components/ui/sheet';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '@/components/ui/hover-card';
import { ScrollArea } from '@/components/ui/scroll-area';

// ---------------------------------------------------------------------------
// Types & Parsing
// ---------------------------------------------------------------------------

export interface ParsedLyricLine {
  index: number;
  lineNumber: string;
  text: string;
  isAnnotation?: boolean;
}

export function parseLyrics(rawLyrics: string): ParsedLyricLine[] {
  if (!rawLyrics) return [];
  const lines = rawLyrics.split('\n');
  const parsed: ParsedLyricLine[] = [];

  let count = 1;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;

    // Match patterns like [01] Some lyric text or [Chorus]
    const bracketMatch = raw.match(/^\[(.*?)\]\s*(.*)$/);
    if (bracketMatch) {
      const inner = bracketMatch[1].trim();
      const rest = bracketMatch[2].trim();

      // Check if bracket contains digits (line number) or section name
      if (/^\d+$/.test(inner)) {
        parsed.push({
          index: count,
          lineNumber: String(inner).padStart(2, '0'),
          text: rest || raw,
        });
        count++;
      } else if (!rest) {
        // Just an annotation like [Chorus] or [Verse 1]
        parsed.push({
          index: count,
          lineNumber: '--',
          text: `[ ${inner.toUpperCase()} ]`,
          isAnnotation: true,
        });
      } else {
        parsed.push({
          index: count,
          lineNumber: String(count).padStart(2, '0'),
          text: `${bracketMatch[0]}`,
        });
        count++;
      }
    } else {
      parsed.push({
        index: count,
        lineNumber: String(count).padStart(2, '0'),
        text: raw,
      });
      count++;
    }
  }

  return parsed;
}

// ---------------------------------------------------------------------------
// Highlighted Lyric Text with Native HoverCard for Idiom Definitions
// ---------------------------------------------------------------------------

export function HighlightedLyricText({
  text,
  lineNumber,
  idioms = [],
  filterQuery = '',
  highlightedTerm = '',
}: {
  text: string;
  lineNumber?: string;
  idioms?: Idiom[];
  filterQuery?: string;
  highlightedTerm?: string;
}) {
  if (!text) return null;

  // 1. Search Query Filter Highlight
  if (filterQuery.trim() && text.toLowerCase().includes(filterQuery.toLowerCase())) {
    const query = filterQuery.toLowerCase();
    const parts: React.ReactNode[] = [];
    let remaining = text;
    let keyIdx = 0;

    while (remaining) {
      const lower = remaining.toLowerCase();
      const matchIdx = lower.indexOf(query);
      if (matchIdx === -1) {
        parts.push(remaining);
        break;
      }
      if (matchIdx > 0) {
        parts.push(remaining.slice(0, matchIdx));
      }
      parts.push(
        <mark
          key={`match-${keyIdx++}`}
          className="bg-alert/25 text-alert font-bold px-1 rounded-xs border border-alert/40"
        >
          {remaining.slice(matchIdx, matchIdx + query.length)}
        </mark>
      );
      remaining = remaining.slice(matchIdx + query.length);
    }

    return <span className="break-words">{parts}</span>;
  }

  // 2. Idiom Matching & HoverCard Rendering
  const matchedIdioms = idioms.filter(
    (idiom) => idiom.term && text.toLowerCase().includes(idiom.term.toLowerCase())
  );

  if (matchedIdioms.length === 0) {
    return <span className="break-words">{text}</span>;
  }

  // Find the primary idiom match in this line
  const idiom = matchedIdioms[0];
  const lower = text.toLowerCase();
  const matchIdx = lower.indexOf(idiom.term.toLowerCase());

  if (matchIdx === -1) {
    return <span className="break-words">{text}</span>;
  }

  const before = text.slice(0, matchIdx);
  const match = text.slice(matchIdx, matchIdx + idiom.term.length);
  const after = text.slice(matchIdx + idiom.term.length);

  const isTermTargeted =
    highlightedTerm && idiom.term.toLowerCase() === highlightedTerm.toLowerCase();

  return (
    <span className="break-words">
      {before}
      <HoverCard>
        <HoverCardTrigger
          className={cn(
            'group/idiom-trigger relative inline-flex items-center gap-1 font-bold underline decoration-alert decoration-2 underline-offset-3 px-1 py-0.5 rounded-none cursor-pointer transition-all duration-150',
            isTermTargeted
              ? 'bg-alert text-white shadow-[2px_2px_0px_0px_black] scale-105 animate-pulse'
              : 'bg-alert/15 text-ink hover:bg-alert hover:text-white hover:shadow-[2px_2px_0px_0px_black]'
          )}
        >
          <span>{match}</span>
          <span className="text-[9px] opacity-70 group-hover/idiom-trigger:opacity-100 uppercase tracking-tighter">
            [?]
          </span>
        </HoverCardTrigger>

        <HoverCardContent
          side="top"
          align="center"
          sideOffset={6}
          className="w-64 sm:w-72 p-2.5 bg-paper border-2 border-ink shadow-[4px_4px_0px_0px_black] text-ink z-60 rounded-none animate-in fade-in zoom-in-95 font-mono text-xs"
        >
          <div className="flex items-center justify-between gap-1.5 mb-1.5 pb-1 border-b border-ink/20 text-alert font-bold uppercase text-[11px]">
            <span>{idiom.term}</span>
            {lineNumber && (
              <span className="text-[9px] text-muted-foreground font-mono font-normal">
                L.{lineNumber}
              </span>
            )}
          </div>
          <p className="text-xs text-ink/90 leading-relaxed">
            {idiom.definition}
          </p>
        </HoverCardContent>
      </HoverCard>
      {after}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Left-Sided Slide-Over Inspector Sheet (ADR 0006)
// ---------------------------------------------------------------------------

export function LyricsInspectorSheet({
  report,
  className,
  triggerLabel,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  activeIdiomTerm = '',
}: {
  report: ReportRecord;
  className?: string;
  triggerLabel?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  activeIdiomTerm?: string;
}) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const [filter, setFilter] = React.useState('');
  const [copied, setCopied] = React.useState(false);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? controlledOnOpenChange || (() => {}) : setInternalOpen;

  const lines = React.useMemo(() => parseLyrics(report.artifactData), [report.artifactData]);

  const filteredLines = React.useMemo(() => {
    if (!filter.trim()) return lines;
    return lines.filter((l) => l.text.toLowerCase().includes(filter.toLowerCase()));
  }, [lines, filter]);

  // When activeIdiomTerm changes and is truthy, auto-open and clear any conflicting filter
  React.useEffect(() => {
    if (activeIdiomTerm) {
      setFilter('');
    }
  }, [activeIdiomTerm]);

  const handleCopy = () => {
    navigator.clipboard.writeText(report.artifactData);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Sheet open={isOpen} onOpenChange={setOpen}>
      <SheetTrigger
        className={cn(
          'group inline-flex items-center gap-2 border-2 border-ink bg-background px-3 sm:px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider transition-all duration-150 hover:bg-ink hover:text-paper hover:shadow-[4px_4px_0px_0px_black] active:translate-y-0.5 cursor-pointer',
          className
        )}
      >
        <SidebarSimpleIcon className="size-4 text-alert group-hover:text-paper" weight="bold" />
        <span>{triggerLabel || 'Inspect Source Corpus'}</span>
        <span className="bg-alert/15 text-alert group-hover:bg-paper group-hover:text-ink px-1.5 py-0.2 text-[10px] font-bold">
          {lines.length}L
        </span>
      </SheetTrigger>

      <SheetContent
        side="left"
        className="w-full sm:max-w-md md:max-w-lg p-0 bg-paper border-r-2 border-ink text-ink flex flex-col h-full rounded-none shadow-[8px_0px_0px_0px_black]"
      >
        {/* Accessibility Headings */}
        <SheetTitle className="sr-only">Corpus Inspector: {report.trackTitle}</SheetTitle>
        <SheetDescription className="sr-only">
          Inspect source verse selection and detected linguistic idioms for {report.trackTitle} by {report.artist}
        </SheetDescription>

        {/* ── Production-Grade Drawer Header ── */}
        <div className="border-b border-ink bg-paper shrink-0">
          {/* Top Classification Sub-bar */}
          <div className="bg-black/5 border-b border-ink px-4 py-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="size-2 bg-alert rounded-full animate-pulse" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink">
                Evidence_Corpus {'//'} Protocol Inspector
              </span>
            </div>
            <div className="pr-8 flex items-center gap-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">
                CONFIDENTIAL
              </span>
            </div>
          </div>

          {/* Track Identity Block with Small Album Cover */}
          <div className="p-4 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-tight text-ink leading-tight truncate">
                {report.trackTitle}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 font-mono text-xs text-muted-foreground uppercase">
                <span className="text-ink font-bold">{report.artist}</span>
                <span className="opacity-40">/</span>
                <span className="truncate max-w-[160px] sm:max-w-[220px]">
                  {report.reportData?.metadata?.album || 'Single'}
                </span>
                <span className="opacity-40">/</span>
                <span>{report.reportData?.metadata?.year || '—'}</span>
              </div>
            </div>

            {(report.albumCover?.small ||
              report.albumCover?.medium ||
              report.albumCover?.big ||
              report.albumCover?.xl) && (
              <div className="shrink-0 border-2 border-ink bg-white p-0.5 shadow-[2px_2px_0px_0px_black]">
                <img
                  src={
                    report.albumCover?.small ||
                    report.albumCover?.medium ||
                    report.albumCover?.big ||
                    report.albumCover?.xl
                  }
                  alt={`${report.trackTitle} cover`}
                  className="size-11 sm:size-12 object-cover block"
                />
              </div>
            )}
          </div>

          {/* Telemetry Metrics Strip */}
          <div className="grid grid-cols-3 divide-x divide-ink border-t border-ink bg-paper-dim/60">
            <div className="px-3.5 py-2.5">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground block font-medium">
                Total_Lines
              </span>
              <span className="font-mono text-xs font-bold block mt-0.5 text-ink">
                {lines.length}
              </span>
            </div>
            <div className="px-3.5 py-2.5">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground block font-medium">
                Word_Count
              </span>
              <span className="font-mono text-xs font-bold block mt-0.5 text-ink">
                {report.reportData?.dataMetrics.wordCount ?? '—'}
              </span>
            </div>
            <div className="px-3.5 py-2.5">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground block font-medium">
                Idioms_Found
              </span>
              <span className="font-mono text-xs font-bold block mt-0.5 text-alert">
                {report.reportData?.idioms?.length ?? 0} Detected
              </span>
            </div>
          </div>

          {/* Active Synced Idiom Alert Banner */}
          {activeIdiomTerm && (
            <div className="p-2.5 bg-alert/10 border-t border-alert/30 text-alert flex items-center justify-between font-mono text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <TargetIcon className="size-3.5 shrink-0" weight="bold" />
                <span className="truncate">
                  Focused Idiom: <strong className="underline underline-offset-2">{activeIdiomTerm}</strong>
                </span>
              </div>
              <span className="text-[9px] uppercase font-bold text-alert/70 shrink-0 ml-2">
                [ AUTO-SYNC ]
              </span>
            </div>
          )}
        </div>

        {/* ── Search & Actions Toolbar ── */}
        <div className="p-2.5 sm:p-3 border-b border-ink bg-white flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 flex-1 border border-ink bg-paper px-2.5 py-1.5 focus-within:ring-1 focus-within:ring-ink transition-all">
            <MagnifyingGlassIcon className="size-3.5 text-muted-foreground shrink-0" />
            <input
              type="text"
              placeholder="Search lyrics lines..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="w-full bg-transparent font-mono text-xs outline-none placeholder:text-muted-foreground/60 text-ink"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                className="text-muted-foreground hover:text-ink cursor-pointer"
              >
                <XIcon className="size-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 border border-ink bg-paper px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wider hover:bg-ink hover:text-paper transition-colors cursor-pointer shrink-0 shadow-[2px_2px_0px_0px_black] active:translate-y-0.5"
          >
            {copied ? (
              <>
                <CheckIcon className="size-3.5 text-green-600" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <CopyIcon className="size-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {/* Scrollable Lyrics List */}
        <ScrollArea className="flex-1 min-h-0 bg-paper">
          <div className="p-4 font-mono text-xs flex flex-col gap-2">
            {filteredLines.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                No matching lines found for &quot;{filter}&quot;
              </div>
            ) : (
              filteredLines.map((line, idx) => {
                const lineContainsActiveIdiom =
                  activeIdiomTerm &&
                  line.text.toLowerCase().includes(activeIdiomTerm.toLowerCase());

                return (
                  <div
                    key={idx}
                    className={cn(
                      'p-2.5 flex items-start gap-3 border transition-all rounded-none',
                      lineContainsActiveIdiom
                        ? 'border-alert bg-alert/10 shadow-[3px_3px_0px_0px_rgba(242,59,13,0.3)]'
                        : 'border-transparent hover:border-ink/20 hover:bg-black/5',
                      line.isAnnotation && 'bg-paper-dim border-ink/20 text-muted-foreground'
                    )}
                  >
                    <span className="font-mono text-[10px] text-muted-foreground/70 select-none shrink-0 w-6 pt-1 font-bold">
                      {line.lineNumber}
                    </span>
                    <div className="grow">
                      <p className="font-display text-base font-medium leading-snug text-ink">
                        <HighlightedLyricText
                          text={line.text}
                          lineNumber={line.lineNumber}
                          idioms={report.reportData?.idioms}
                          filterQuery={filter}
                          highlightedTerm={activeIdiomTerm}
                        />
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>

        {/* Footer */}
        <div className="p-3 border-t border-ink bg-paper-dim flex items-center justify-between text-xs font-mono shrink-0">
          <span className="text-muted-foreground">
            💡 Hover over any highlighted term to view definition
          </span>
          <span className="font-bold">
            {filteredLines.length} lines
          </span>
        </div>
      </SheetContent>
    </Sheet>
  );
}
