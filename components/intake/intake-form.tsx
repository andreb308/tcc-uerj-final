'use client';

import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TargetLanguage, intakeFormSchema } from '@/lib/schemas/report';
import type { TrackSearchResult } from '@/lib/track-search';

import { useRouter } from 'next/navigation';
import { ArrowRightIcon, LockKeyIcon } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { createReportAction } from '@/app/actions/report';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
} from '@/components/ui/combobox';
import { REQUEST_OPTIONS, SearchFeedback, searchStatus } from './search-feedback';
import dynamic from 'next/dynamic';
import type { LyricLine } from './lyrics-modal';
import Image from 'next/image';
import { useUser, useClerk } from '@clerk/nextjs';
import { useTour } from '@/components/ui/tour';

// Lazily load the LyricsModal component to reduce the initial JavaScript bundle size.
const LyricsModal = dynamic(() => import('./lyrics-modal').then((mod) => mod.LyricsModal));

interface FormFieldRowProps {
  id?: string;
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  onClick?: () => void;
  isLocked?: boolean;
}

function FormFieldRow({ id, label, htmlFor, children, onClick, isLocked }: FormFieldRowProps) {
  return (
    <div
      id={id}
      onClick={onClick}
      className={`flex h-12 items-stretch border-b border-border ${
        isLocked ? 'cursor-pointer group hover:bg-muted/30 transition-colors' : ''
      }`}
    >
      <div className="flex w-28 sm:w-40 shrink-0 items-center justify-center border-r border-border bg-muted px-2 sm:px-4">
        <Label
          htmlFor={htmlFor}
          className="w-full h-full flex items-center text-[10px] sm:text-xs uppercase tracking-wider text-muted-foreground group-hover:text-foreground transition-colors truncate"
        >
          {label}
        </Label>
      </div>
      <div className="relative flex min-w-0 flex-1 items-center bg-background">
        {children}
      </div>
    </div>
  );
}

interface MBArtistResult {
  id: string;
  name: string;
}

const TOUR_PRESET_TRACK: TrackSearchResult = {
  id: 3579685431,
  title: 'The Fate of Ophelia',
  artist: 'Taylor Swift',
  fullTitle: 'The Fate of Ophelia by Taylor Swift',
  albumCover: {
    small: 'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/56x56-000000-80-0-0.jpg',
    medium: 'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/250x250-000000-80-0-0.jpg',
    big: 'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/500x500-000000-80-0-0.jpg',
    xl: 'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/1000x1000-000000-80-0-0.jpg',
  },
};

/** Everything the user has entered at Intake. */
interface IntakeDraft {
  /** Text in the artist and title fields. It only feeds the search and is never submitted. */
  artistText: string;
  titleText: string;
  /** The Track to analyze. Its artist, title and cover are what gets submitted. */
  track: TrackSearchResult | null;
  /** Lyrics chosen from `track`, so any change of Track clears them. */
  verseSelection: string;
  targetLanguage: TargetLanguage;
}

const EMPTY_DRAFT: IntakeDraft = {
  artistText: '',
  titleText: '',
  track: null,
  verseSelection: '',
  targetLanguage: TargetLanguage.English,
};

const TOUR_DRAFT: IntakeDraft = {
  ...EMPTY_DRAFT,
  artistText: TOUR_PRESET_TRACK.artist,
  titleText: TOUR_PRESET_TRACK.title,
  track: TOUR_PRESET_TRACK,
};

interface SearchText {
  artist: string;
  title: string;
}

const NO_SEARCH: SearchText = { artist: '', title: '' };
const SEARCH_DEBOUNCE_MS = 300;

/** Returns `value` once it has stopped changing for `delay` milliseconds. */
function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * True when the user typed the new text. The Combobox also reports changes of its own, such as
 * filling in the picked item or clearing unpicked text on blur, and those must not count as edits.
 */
function isUserEdit(details: { reason: string }): boolean {
  return details.reason === 'input-change';
}

function formatVerseSelection(lines: LyricLine[]): string {
  return lines
    .map((line) => {
      let text = `[${line.number}] ${line.text}`;
      if (line.annotation) {
        text += `\n/* ${line.annotation} */`;
      }
      return text;
    })
    .join('\n\n');
}

export function IntakeForm() {
  const router = useRouter();
  const { isSignedIn } = useUser();
  const { openSignIn } = useClerk();
  const { isActive: isTourActive } = useTour();

  const [draft, setDraft] = useState(EMPTY_DRAFT);
  // What the user last searched for. Picking a Track fills in both fields but doesn't search
  // again, so the reopened list still offers the other results.
  const [searchText, setSearchText] = useState(NO_SEARCH);

  const [isSubmitting, setIsSubmitting] = useState(false);
  // State updates too late to stop a second submission in the same tick, so a ref is the guard.
  const submittingRef = useRef(false);

  // The tour shows its preset, and the form is empty again when the tour ends.
  const [wasTourActive, setWasTourActive] = useState(isTourActive);
  if (isTourActive !== wasTourActive) {
    setWasTourActive(isTourActive);
    setDraft(isTourActive ? TOUR_DRAFT : EMPTY_DRAFT);
    setSearchText(NO_SEARCH);
  }

  const updateDraft = (changes: Partial<IntakeDraft>) =>
    setDraft((current) => ({ ...current, ...changes }));

  /** The user typed or picked an artist. */
  const changeArtist = (artistText: string) => {
    // Picking the artist already shown changes nothing.
    if (artistText === draft.artistText) return;
    const titleText = draft.track ? '' : draft.titleText;
    updateDraft({ artistText, titleText, track: null, verseSelection: '' });
    setSearchText({ artist: artistText, title: titleText });
  };

  /** The user typed a title, which is only search text until they pick a Track. */
  const changeTitle = (titleText: string) => {
    updateDraft({ titleText, track: null, verseSelection: '' });
    setSearchText({ artist: draft.artistText, title: titleText });
  };

  const pickTrack = (track: TrackSearchResult) => {
    if (track.id === draft.track?.id) return;
    updateDraft({
      artistText: track.artist,
      titleText: track.title,
      track,
      verseSelection: '',
    });
  };

  const debouncedSearch = useDebounced(searchText, SEARCH_DEBOUNCE_MS);
  const searchArtist = debouncedSearch.artist.trim();
  const searchTitle = debouncedSearch.title.trim();
  const canSearch = Boolean(isSignedIn && !isTourActive);

  const artistQuery = useQuery({
    queryKey: ['artist-search', searchArtist],
    queryFn: async () => {
      const params = new URLSearchParams({ q: searchArtist });
      const res = await fetch(`/api/artists/search?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      return (data.results ?? []) as MBArtistResult[];
    },
    enabled: canSearch && searchArtist !== '',
    ...REQUEST_OPTIONS,
  });

  const trackQuery = useQuery({
    queryKey: ['track-search', searchTitle, searchArtist],
    queryFn: async () => {
      const params = new URLSearchParams({ q: searchTitle, artist: searchArtist });
      const res = await fetch(`/api/songs/search?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      return (data.results ?? []) as TrackSearchResult[];
    },
    enabled: canSearch && (searchTitle !== '' || searchArtist !== ''),
    ...REQUEST_OPTIONS,
  });

  // Until the user pauses typing, the latest text hasn't been searched for: that is loading too.
  const isArtistPending = searchText.artist.trim() !== searchArtist;
  const isTitlePending = searchText.title.trim() !== searchTitle;
  const artistStatus = searchStatus(searchText.artist, isArtistPending, artistQuery);
  const trackStatus = searchStatus(
    searchText.artist + searchText.title,
    isArtistPending || isTitlePending,
    trackQuery
  );
  const artistResults = artistStatus === 'results' ? (artistQuery.data ?? []) : [];
  const trackResults = trackStatus === 'results' ? (trackQuery.data ?? []) : [];

  const handleLockedClick = (e?: React.SyntheticEvent) => {
    if (isTourActive) return;
    if (!isSignedIn) {
      if (e?.target && 'blur' in e.target && typeof (e.target as HTMLElement).blur === 'function') {
        (e.target as HTMLElement).blur();
      }
      if (document.activeElement && 'blur' in document.activeElement && typeof (document.activeElement as HTMLElement).blur === 'function') {
        (document.activeElement as HTMLElement).blur();
      }
      toast.info('Faça login para pesquisar faixas e gerar análises.');
      openSignIn();
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;

    if (!isSignedIn) {
      toast.info('Faça login para processar análises em tempo real.');
      openSignIn();
      return;
    }

    const { track, verseSelection, targetLanguage } = draft;
    const intake = intakeFormSchema.safeParse({
      artist: track?.artist ?? '',
      trackTitle: track?.title ?? '',
      targetLanguage,
      artifactData: verseSelection,
      albumCover: track?.albumCover ?? null,
    });
    if (!intake.success) {
      // Without a Track the artist is missing too, but picking a Track is all the user has to do.
      const issues = intake.error.issues.filter((issue) => track || issue.path[0] !== 'artist');
      toast.error(issues.map((issue, i) => <p key={i}>{issue.message}</p>));
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    let reportId: string;
    try {
      reportId = (await createReportAction(intake.data)).id;
    } catch (error) {
      console.error('Creating the Analysis Report failed:', error);
      toast.error('Não foi possível criar a análise. Tente novamente.');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    // Keep ignoring submissions while the page changes.
    toast.success('Protocol executed successfully!');
    router.push(`/report/${reportId}`);
  };

  const isFormLocked = !isSignedIn && !isTourActive;

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col relative">
      {/* Artist ID */}
      <FormFieldRow
        id="artist-id-row"
        label="Artist_Name"
        htmlFor="artist-id"
        onClick={isFormLocked ? handleLockedClick : undefined}
        isLocked={isFormLocked}
      >
        <Combobox
          items={artistResults.map((a) => a.name)}
          filter={null}
          value={draft.artistText || null}
          inputValue={draft.artistText}
          onInputValueChange={(text, details) => {
            if (isFormLocked || isTourActive) return;
            if (isUserEdit(details)) changeArtist(text);
          }}
          onValueChange={(name) => {
            if (isFormLocked || isTourActive) return;
            if (name) changeArtist(name);
          }}
        >
          <ComboboxInput
            id="artist-id"
            placeholder="ENTER_NAME..."
            showTrigger={false}
            readOnly={isFormLocked || isTourActive}
            onClick={isFormLocked ? handleLockedClick : undefined}
            onKeyDown={isFormLocked ? (e) => { if (e.key === 'Enter' || e.key === ' ') handleLockedClick(e); } : undefined}
            className={`h-full w-full border-0 bg-transparent text-sm placeholder:uppercase placeholder:text-muted-foreground/50 focus-visible:ring-0 ${
              isFormLocked ? 'cursor-pointer select-none' : ''
            }`}
          />
          {!isFormLocked && !isTourActive && (
            <ComboboxContent>
              <SearchFeedback
                status={artistStatus}
                inputId="artist-id"
                onRetry={() => artistQuery.refetch()}
                messages={{
                  idle: 'Digite o nome do artista para buscar.',
                  loading: 'Buscando artistas...',
                  empty: 'Nenhum artista encontrado. Tente outra grafia.',
                  failed: 'Não foi possível buscar artistas. Tente novamente ou pressione Enter.',
                }}
              />
              <ComboboxList>
                {artistResults.map((artist) => (
                  <ComboboxItem key={artist.id} value={artist.name}>
                    {artist.name}
                  </ComboboxItem>
                ))}
              </ComboboxList>
            </ComboboxContent>
          )}
        </Combobox>
      </FormFieldRow>

      {/* Track Title */}
      <FormFieldRow
        id="track-title-row"
        label="Track_Title"
        htmlFor="track-title"
        onClick={isFormLocked ? handleLockedClick : undefined}
        isLocked={isFormLocked}
      >
        <Combobox
          items={trackResults}
          filter={null}
          value={draft.track}
          itemToStringLabel={(track) => track.title}
          isItemEqualToValue={(track, selected) => track.id === selected.id}
          inputValue={draft.titleText}
          onInputValueChange={(text, details) => {
            if (isFormLocked || isTourActive) return;
            if (isUserEdit(details)) changeTitle(text);
          }}
          onValueChange={(track) => {
            if (isFormLocked || isTourActive) return;
            if (track) pickTrack(track);
          }}
        >
          <ComboboxInput
            id="track-title"
            placeholder="ENTER_TITLE..."
            showTrigger={false}
            readOnly={isFormLocked || isTourActive}
            onClick={isFormLocked ? handleLockedClick : undefined}
            onKeyDown={isFormLocked ? (e) => { if (e.key === 'Enter' || e.key === ' ') handleLockedClick(e); } : undefined}
            className={`h-full w-full border-0 bg-transparent text-sm placeholder:uppercase placeholder:text-muted-foreground/50 focus-visible:ring-0 ${
              isFormLocked ? 'cursor-pointer select-none' : ''
            }`}
          />
          {!isFormLocked && !isTourActive && (
            <ComboboxContent>
              <SearchFeedback
                status={trackStatus}
                inputId="track-title"
                onRetry={() => trackQuery.refetch()}
                messages={{
                  idle: 'Digite um título ou artista para buscar.',
                  loading: 'Buscando faixas...',
                  empty: 'Nenhuma faixa encontrada. Tente outra grafia.',
                  failed: 'Não foi possível buscar faixas. Tente novamente ou pressione Enter.',
                }}
              />
              <ComboboxList>
                {trackResults.map((track) => (
                  <ComboboxItem key={track.id} value={track} className="pl-2">
                    {track.albumCover?.small ? (
                      <div className="relative size-10 shrink-0 overflow-hidden rounded-sm border border-border">
                        <Image
                          src={track.albumCover.small}
                          alt={`${track.title} album cover`}
                          fill
                          className="object-cover"
                          sizes="40px"
                        />
                      </div>
                    ) : (
                      <div className="size-10 shrink-0 rounded-sm border border-border bg-muted flex items-center justify-center text-[10px] text-muted-foreground uppercase font-mono">
                        No Art
                      </div>
                    )}
                    <div className="flex flex-col min-w-0 leading-tight">
                      <span className="truncate font-semibold text-foreground">{track.title}</span>
                      <span className="truncate text-[10px] text-muted-foreground">{track.artist}</span>
                    </div>
                  </ComboboxItem>
                ))}
              </ComboboxList>
            </ComboboxContent>
          )}
        </Combobox>
      </FormFieldRow>

      {/* Target Language */}
      <FormFieldRow
        id="target-lang-row"
        label="Target_Lang"
        htmlFor="target-lang"
        onClick={isFormLocked ? handleLockedClick : undefined}
        isLocked={isFormLocked}
      >
        <Select
          value={draft.targetLanguage}
          onValueChange={(val) => {
            if (isFormLocked || isTourActive) return;
            if (val) updateDraft({ targetLanguage: val });
          }}
        >
          <SelectTrigger
            onClick={isFormLocked ? handleLockedClick : undefined}
            onKeyDown={isFormLocked ? (e) => { if (e.key === 'Enter' || e.key === ' ') handleLockedClick(e); } : undefined}
            className="h-full w-full border-0 bg-transparent text-sm focus-visible:ring-0 cursor-pointer"
          >
            <SelectValue placeholder="Select language..." />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(TargetLanguage).map(([key, value]) => (
              <SelectItem key={value} value={value}>
                {key.replace(/([A-Z])/g, ' $1').trim()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormFieldRow>

      {/* Artifact Data (Lyrics) */}
      <div id="artifact-data-container" className="flex min-h-0 flex-1 flex-col border-b border-border">
        <div className="flex items-center justify-between border-b border-border bg-muted px-4 py-2">
          <Label
            htmlFor="artifact-data"
            className="text-xs uppercase tracking-wider text-foreground"
          >
            Artifact_Data (Lyrics)
          </Label>
          <span className="text-[10px] uppercase text-foreground/60">RAW_TEXT_ONLY</span>
        </div>

        {/* Action Row & Artifact Data Area */}
        {draft.verseSelection ? (
          <ScrollArea className="relative h-[300px] w-full border-0 bg-background p-4 overflow-hidden">
            <pre className="whitespace-pre-wrap font-mono text-sm leading-relaxed text-foreground select-text">
              {draft.verseSelection}
            </pre>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (isFormLocked || isTourActive) return;
                updateDraft({ verseSelection: '' });
              }}
              className="absolute bottom-2 right-2 hover:bg-destructive hover:text-secondary text-xs font-bold bg-destructive/20 text-foreground font-mono uppercase hover:underline cursor-pointer"
            >
              [ RESET ]
            </Button>
          </ScrollArea>
        ) : (
          <div
            onClick={isFormLocked ? handleLockedClick : undefined}
            className={`flex min-h-64 flex-1 flex-col items-center justify-center bg-background p-6 ${
              isFormLocked ? 'cursor-pointer' : ''
            }`}
          >
            {draft.track ? (
              <div className="flex flex-col items-center gap-6">
                {draft.track.albumCover?.medium && (
                  <div className="relative size-32 overflow-hidden rounded-md border border-border shadow-md">
                    <Image
                      src={draft.track.albumCover.medium}
                      alt={`${draft.track.title} album cover`}
                      fill
                      className="object-cover"
                      sizes="128px"
                    />
                  </div>
                )}
                <div className="flex flex-col items-center gap-2">
                  <div className="flex items-center gap-2 text-destructive">
                    <span className="h-2 w-2 rounded-full bg-destructive animate-pulse" />
                    <span className="font-mono text-xs font-bold uppercase tracking-widest">
                      Target Acquired
                    </span>
                  </div>
                  <span className="font-mono text-[10px] uppercase text-muted-foreground text-center max-w-[280px] truncate">
                    {draft.track.title} by {draft.track.artist}
                  </span>
                  <span className="font-mono text-[10px] uppercase text-muted-foreground/60">
                    Protocol ready for extraction
                  </span>
                </div>

                <LyricsModal
                  key={draft.track.id}
                  songId={draft.track.id}
                  songTitle={draft.track.title}
                  artistName={draft.track.artist}
                  onConfirm={(lines) =>
                    updateDraft({ verseSelection: formatVerseSelection(lines) })
                  }
                />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 text-muted-foreground/40">
                {isFormLocked ? (
                  <div className="flex flex-col items-center gap-3 text-center p-4">
                    <div className="size-14 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-sm mb-1">
                      <LockKeyIcon className="size-7" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="font-mono text-sm font-bold uppercase tracking-wider text-foreground">
                        AUTENTICAÇÃO NECESSÁRIA
                      </span>
                      <span className="font-mono text-xs text-muted-foreground max-w-[320px] leading-relaxed">
                        Faça login ou crie sua conta para pesquisar artistas, extrair letras e analisar qualquer música.
                      </span>
                    </div>
                    <Button
                      type="button"
                      onClick={handleLockedClick}
                      className="mt-2 font-mono text-xs font-bold uppercase tracking-wider px-6 cursor-pointer"
                    >
                      [ FAZER LOGIN / CRIAR CONTA ]
                    </Button>
                  </div>
                ) : (
                  <>
                    <span className="font-mono text-sm uppercase tracking-widest">
                      Awaiting Track Selection
                    </span>
                    <span className="font-mono text-[10px] uppercase">
                      Input artist and title to proceed
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Execute Button */}
      <Button
        id="execute-protocol-btn"
        type="submit"
        disabled={isSubmitting}
        variant="ghost"
        className="w-full gap-3 flex items-center justify-center py-8 font-display text-sm font-bold uppercase tracking-[2.1px] text-foreground hover:bg-foreground hover:text-background cursor-pointer"
      >
        {isSubmitting
          ? '[ EXECUTANDO PROTOCOLO... ]'
          : isFormLocked
            ? '[ ENTRAR PARA EXECUTAR PROTOCOLO ]'
            : '[ EXECUTE PROTOCOL ]'}
        <ArrowRightIcon className="size-3" weight="bold" />
      </Button>
    </form>
  );
}
