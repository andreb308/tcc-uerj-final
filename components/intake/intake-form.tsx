'use client';

import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TargetLanguage, intakeFormSchema } from '@/lib/schemas/report';
import type { ArtistResult } from '@/lib/artist-search';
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
import { SearchFeedback, searchStatus } from './search-feedback';
import { REQUEST_OPTIONS } from './request-policy';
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
  isLocked?: boolean;
}

function FormFieldRow({ id, label, htmlFor, children, isLocked }: FormFieldRowProps) {
  return (
    <div
      id={id}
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
      <div className="relative flex min-w-0 flex-1 items-center bg-background">{children}</div>
    </div>
  );
}

const TOUR_PRESET_TRACK: TrackSearchResult = {
  id: 3579685431,
  title: 'The Fate of Ophelia',
  artist: 'Taylor Swift',
  fullTitle: 'The Fate of Ophelia by Taylor Swift',
  albumCover: {
    small:
      'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/56x56-000000-80-0-0.jpg',
    medium:
      'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/250x250-000000-80-0-0.jpg',
    big: 'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/500x500-000000-80-0-0.jpg',
    xl: 'http://cdn-images.dzcdn.net/images/cover/d0bed55a0efb3c5c3ddb3dacda67d9b3/1000x1000-000000-80-0-0.jpg',
  },
};

/** Everything the user has entered at Intake. */
interface IntakeDraft {
  /** Text in the artist and title fields. It only feeds the search and is never submitted. */
  artistText: string;
  titleText: string;
  /**
   * Apple id of the artist suggestion picked for `artistText`, which narrows the Track search to
   * that artist. Unset for typed text and for suggestions served without one.
   */
  appleArtistId?: number;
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
  /** Narrows the Track search to this Apple artist, when one was picked. */
  appleArtistId?: number;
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

/** Asks a search endpoint and returns its results. A failed request throws, so it can be retried. */
async function fetchResults<T>(endpoint: string, params: Record<string, string>): Promise<T[]> {
  const res = await fetch(`${endpoint}?${new URLSearchParams(params)}`);
  if (!res.ok) throw new Error(`${endpoint} answered ${res.status}`);
  const data = await res.json();
  return (data.results ?? []) as T[];
}

const hasText = (text: string) => text.trim() !== '';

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
  const { isLoaded, isSignedIn } = useUser();
  const { openSignIn } = useClerk();
  const { isActive: isTourActive } = useTour();

  // `searchText` is what the user last searched for. Picking a Track fills in both fields but
  // doesn't search again, so the reopened list still offers the other results. Both live in one
  // state so every change derives from the latest values, even with two changes in one tick.
  const [{ draft, searchText }, setIntake] = useState({
    draft: EMPTY_DRAFT,
    searchText: NO_SEARCH,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  // State updates too late to stop a second submission in the same tick, so a ref is the guard.
  const submittingRef = useRef(false);

  // Nothing can be changed while the session loads, without a session, or during the tour. Only
  // a signed-out user outside the tour is asked to sign in.
  const access: 'loading' | 'signed-out' | 'signed-in' = !isLoaded
    ? 'loading'
    : isSignedIn
      ? 'signed-in'
      : 'signed-out';
  const isReadOnly = isTourActive || access !== 'signed-in';
  const needsSignIn = access === 'signed-out' && !isTourActive;

  // The tour displays its preset in place of the draft and never writes it there, so the draft
  // is back as it was when the tour ends.
  const shown = isTourActive ? TOUR_DRAFT : draft;

  const updateDraft = (changes: Partial<IntakeDraft>) =>
    setIntake((current) => ({ ...current, draft: { ...current.draft, ...changes } }));

  /**
   * The user typed an artist, or picked a suggestion with its Apple id, if it has one. Typing
   * drops the id of an earlier pick.
   */
  const changeArtist = (artistText: string, appleArtistId?: number) =>
    setIntake((current) => {
      const { draft, searchText } = current;
      if (artistText === draft.artistText) {
        // Picking the artist already shown changes nothing, unless it brings an Apple id to
        // narrow the next Track search with.
        if (appleArtistId === draft.appleArtistId) return current;
        return {
          draft: { ...draft, appleArtistId },
          searchText: { ...searchText, appleArtistId },
        };
      }
      const titleText = draft.track ? '' : draft.titleText;
      return {
        draft: { ...draft, artistText, appleArtistId, titleText, track: null, verseSelection: '' },
        searchText: { artist: artistText, title: titleText, appleArtistId },
      };
    });

  /** The user typed a title, which is only search text until they pick a Track. */
  const changeTitle = (titleText: string) =>
    setIntake(({ draft }) => ({
      draft: { ...draft, titleText, track: null, verseSelection: '' },
      searchText: {
        artist: draft.artistText,
        title: titleText,
        appleArtistId: draft.appleArtistId,
      },
    }));

  const pickTrack = (track: TrackSearchResult) =>
    setIntake((current) => {
      if (track.id === current.draft.track?.id) return current;
      return {
        ...current,
        draft: {
          ...current.draft,
          artistText: track.artist,
          titleText: track.title,
          track,
          verseSelection: '',
        },
      };
    });

  const debouncedSearch = useDebounced(searchText, SEARCH_DEBOUNCE_MS);
  const searchArtist = debouncedSearch.artist.trim();
  const searchTitle = debouncedSearch.title.trim();
  const searchAppleArtistId = debouncedSearch.appleArtistId;
  const canSearch = !isReadOnly;

  const artistQuery = useQuery({
    queryKey: ['artist-search', searchArtist],
    queryFn: () => fetchResults<ArtistResult>('/api/artists/search', { q: searchArtist }),
    enabled: canSearch && searchArtist !== '',
    ...REQUEST_OPTIONS,
  });

  const trackQuery = useQuery({
    queryKey: ['track-search', searchTitle, searchArtist, searchAppleArtistId],
    queryFn: () =>
      fetchResults<TrackSearchResult>('/api/songs/search', {
        q: searchTitle,
        artist: searchArtist,
        ...(searchAppleArtistId !== undefined && { artistId: String(searchAppleArtistId) }),
      }),
    enabled: canSearch && (searchTitle !== '' || searchArtist !== ''),
    ...REQUEST_OPTIONS,
  });

  // Until the user pauses typing, the latest text hasn't been searched for: that is loading too.
  const isArtistPending = searchText.artist.trim() !== searchArtist;
  const isTitlePending = searchText.title.trim() !== searchTitle;
  const artistStatus = searchStatus(hasText(searchText.artist), isArtistPending, artistQuery);
  // Tracks are searched by title, by artist, or both.
  const trackStatus = searchStatus(
    hasText(searchText.artist) || hasText(searchText.title),
    isArtistPending || isTitlePending,
    trackQuery
  );
  const artistResults = artistStatus === 'results' ? (artistQuery.data ?? []) : [];
  const trackResults = trackStatus === 'results' ? (trackQuery.data ?? []) : [];

  const promptSignIn = () => {
    toast.info('Faça login para pesquisar faixas e gerar análises.');
    openSignIn();
  };

  // The one handler for every click on a read-only form, wherever it lands. Cancelling the click
  // keeps a label from passing it on to its field, which would ask a second time, and keeps
  // buttons from submitting.
  const handleReadOnlyClick = (event: React.MouseEvent) => {
    if (!isReadOnly) return;
    event.preventDefault();
    if (needsSignIn) promptSignIn();
  };

  const handleReadOnlyKeyDown = (event: React.KeyboardEvent) => {
    if (!needsSignIn || (event.key !== 'Enter' && event.key !== ' ')) return;
    // A button turns these keys into a click, which handleReadOnlyClick answers.
    if (event.target instanceof HTMLButtonElement && !event.repeat) return;
    event.preventDefault();
    if (!event.repeat) promptSignIn();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isReadOnly || submittingRef.current) return;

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
    toast.success('Protocolo iniciado com sucesso!');
    router.push(`/report/${reportId}`);
  };

  return (
    <form
      onSubmit={handleSubmit}
      onClick={handleReadOnlyClick}
      onKeyDown={handleReadOnlyKeyDown}
      className="flex min-h-0 flex-1 flex-col relative"
    >
      {/* Artist ID */}
      <FormFieldRow
        id="artist-id-row"
        label="Artist_Name"
        htmlFor="artist-id"
        isLocked={needsSignIn}
      >
        <Combobox
          items={artistResults.map((a) => a.name)}
          filter={null}
          value={shown.artistText || null}
          inputValue={shown.artistText}
          readOnly={isReadOnly}
          onInputValueChange={(text, details) => {
            if (isReadOnly) return;
            if (isUserEdit(details)) changeArtist(text);
          }}
          onValueChange={(name) => {
            if (isReadOnly) return;
            if (!name) return;
            const picked = artistResults.find((artist) => artist.name === name);
            changeArtist(name, picked?.appleArtistId);
          }}
        >
          <ComboboxInput
            id="artist-id"
            placeholder="DIGITE O ARTISTA..."
            showTrigger={false}
            className={`h-full w-full border-0 bg-transparent text-sm placeholder:uppercase placeholder:text-muted-foreground/50 focus-visible:ring-0 ${
              needsSignIn ? 'cursor-pointer select-none' : ''
            }`}
          />
          {!isReadOnly && (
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
        isLocked={needsSignIn}
      >
        <Combobox
          items={trackResults}
          filter={null}
          value={shown.track}
          itemToStringLabel={(track) => track.title}
          isItemEqualToValue={(track, selected) => track.id === selected.id}
          inputValue={shown.titleText}
          readOnly={isReadOnly}
          onInputValueChange={(text, details) => {
            if (isReadOnly) return;
            if (isUserEdit(details)) changeTitle(text);
          }}
          onValueChange={(track) => {
            if (isReadOnly) return;
            if (track) pickTrack(track);
          }}
        >
          <ComboboxInput
            id="track-title"
            placeholder="DIGITE O TÍTULO..."
            showTrigger={false}
            className={`h-full w-full border-0 bg-transparent text-sm placeholder:uppercase placeholder:text-muted-foreground/50 focus-visible:ring-0 ${
              needsSignIn ? 'cursor-pointer select-none' : ''
            }`}
          />
          {!isReadOnly && (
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
                          alt={`Capa do álbum de ${track.title}`}
                          fill
                          className="object-cover"
                          sizes="40px"
                        />
                      </div>
                    ) : (
                      <div className="size-10 shrink-0 rounded-sm border border-border bg-muted flex items-center justify-center text-[10px] text-muted-foreground uppercase font-mono">
                        Sem capa
                      </div>
                    )}
                    <div className="flex flex-col min-w-0 leading-tight">
                      <span className="truncate font-semibold text-foreground">{track.title}</span>
                      <span className="truncate text-[10px] text-muted-foreground">
                        {track.artist}
                      </span>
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
        isLocked={needsSignIn}
      >
        <Select
          value={shown.targetLanguage}
          readOnly={isReadOnly}
          onValueChange={(val) => {
            if (isReadOnly) return;
            if (val) updateDraft({ targetLanguage: val });
          }}
        >
          <SelectTrigger
            id="target-lang"
            className="h-full w-full border-0 bg-transparent text-sm focus-visible:ring-0 cursor-pointer"
          >
            <SelectValue placeholder="Selecione o idioma..." />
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

      {/* Verse Selection */}
      <section
        id="artifact-data-container"
        aria-labelledby="verse-selection-label"
        className="flex min-h-0 flex-1 flex-col border-b border-border"
      >
        <div className="flex items-center justify-between border-b border-border bg-muted px-4 py-2">
          <span
            id="verse-selection-label"
            className="text-xs leading-none uppercase tracking-wider text-foreground"
          >
            Verse_Selection
          </span>
          <span className="text-[10px] uppercase text-foreground/60">RAW_TEXT_ONLY</span>
        </div>

        {/* Action Row & Artifact Data Area */}
        {shown.verseSelection ? (
          <ScrollArea className="relative h-[300px] w-full border-0 bg-background p-4 overflow-hidden">
            <pre className="whitespace-pre-wrap font-mono text-sm leading-relaxed text-foreground select-text">
              {shown.verseSelection}
            </pre>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (isReadOnly) return;
                updateDraft({ verseSelection: '' });
              }}
              className="absolute bottom-2 right-2 hover:bg-destructive hover:text-secondary text-xs font-bold bg-destructive/20 text-foreground font-mono uppercase hover:underline cursor-pointer"
            >
              [ RESET ]
            </Button>
          </ScrollArea>
        ) : (
          <div
            className={`flex min-h-64 flex-1 flex-col items-center justify-center bg-background p-6 ${
              needsSignIn ? 'cursor-pointer' : ''
            }`}
          >
            {shown.track ? (
              <div className="flex flex-col items-center gap-6">
                {shown.track.albumCover?.medium && (
                  <div className="relative size-32 overflow-hidden rounded-md border border-border shadow-md">
                    <Image
                      src={shown.track.albumCover.medium}
                      alt={`Capa do álbum de ${shown.track.title}`}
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
                      Faixa selecionada
                    </span>
                  </div>
                  <span className="font-mono text-[10px] uppercase text-muted-foreground text-center max-w-[280px] truncate">
                    {shown.track.title} de {shown.track.artist}
                  </span>
                  <span className="font-mono text-[10px] uppercase text-muted-foreground/60">
                    Pronto para extrair a letra
                  </span>
                </div>

                <LyricsModal
                  key={shown.track.id}
                  songId={shown.track.id}
                  songTitle={shown.track.title}
                  artistName={shown.track.artist}
                  appleTrackId={shown.track.appleTrackId}
                  durationSeconds={shown.track.durationSeconds}
                  locked={isReadOnly}
                  onConfirm={(lines) =>
                    updateDraft({ verseSelection: formatVerseSelection(lines) })
                  }
                />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 text-muted-foreground/40">
                {needsSignIn ? (
                  <div className="flex flex-col items-center gap-3 text-center p-4">
                    <div className="size-14 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-sm mb-1">
                      <LockKeyIcon className="size-7" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="font-mono text-sm font-bold uppercase tracking-wider text-foreground">
                        AUTENTICAÇÃO NECESSÁRIA
                      </span>
                      <span className="font-mono text-xs text-muted-foreground max-w-[320px] leading-relaxed">
                        Faça login ou crie sua conta para pesquisar artistas, extrair letras e
                        analisar qualquer música.
                      </span>
                    </div>
                    <Button
                      type="button"
                      className="mt-2 font-mono text-xs font-bold uppercase tracking-wider px-6 cursor-pointer"
                    >
                      [ FAZER LOGIN / CRIAR CONTA ]
                    </Button>
                  </div>
                ) : (
                  <>
                    <span className="font-mono text-sm uppercase tracking-widest">
                      Aguardando a escolha da faixa
                    </span>
                    <span className="font-mono text-[10px] uppercase">
                      Busque e selecione uma faixa para continuar
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </section>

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
          : needsSignIn
            ? '[ ENTRAR PARA EXECUTAR PROTOCOLO ]'
            : '[ EXECUTE PROTOCOL ]'}
        <ArrowRightIcon className="size-3" weight="bold" />
      </Button>
    </form>
  );
}
