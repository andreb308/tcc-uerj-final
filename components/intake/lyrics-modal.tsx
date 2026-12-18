'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalTrigger,
  useModal,
} from '@/components/ui/animated-modal';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { CircleNotchIcon } from '@phosphor-icons/react';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { REQUEST_OPTIONS } from './request-policy';

export interface LyricLine {
  number: string;
  text: string;
  annotation?: string;
}

interface LyricsModalProps {
  songId: number;
  songTitle: string;
  artistName: string;
  /** The Track's Apple id, when Track search came from iTunes, so its lyrics are found by id. */
  appleTrackId?: number;
  /** The Track's length in seconds, so the server can find its Apple id when none is given. */
  durationSeconds?: number;
  onConfirm: (selectedLines: LyricLine[]) => void;
  /** Read-only Intake: the dialog doesn't open and no lyrics are requested. */
  locked?: boolean;
}

// Inner component that handles fetching and selecting lyrics once the modal is open
function LyricsSelector({
  songId,
  songTitle,
  artistName,
  appleTrackId,
  durationSeconds,
  onConfirm,
  locked,
}: LyricsModalProps) {
  const { setOpen } = useModal();
  const [selectedLines, setSelectedLines] = useState<Set<number>>(new Set());
  const [selectAll, setSelectAll] = useState(false);

  const lyricsQuery = useQuery({
    queryKey: ['lyrics', songId, appleTrackId, durationSeconds],
    queryFn: async (): Promise<LyricLine[]> => {
      const params = new URLSearchParams({
        artist: artistName,
        title: songTitle,
        ...(appleTrackId !== undefined && { appleTrackId: String(appleTrackId) }),
        ...(durationSeconds !== undefined && { duration: String(durationSeconds) }),
      });
      const res = await fetch(`/api/songs/lyrics?${params.toString()}`);
      // 404: the lyrics sources searched and found no lyrics for this Track.
      if (res.status === 404) return [];
      if (!res.ok) throw new Error(`Lyrics request answered ${res.status}`);
      return (await res.json()).lyrics ?? [];
    },
    // Only fetch if a valid songId is provided
    enabled: !locked && !!songId && songId > 0,
    ...REQUEST_OPTIONS,
    // Each request already asks every lyrics source, so the user decides about another one.
    retry: false,
  });
  // Signing out while the dialog is open closes it and drops the selection, so nothing it holds
  // can change the draft or ask for lyrics again.
  const [wasLocked, setWasLocked] = useState(locked);
  if (locked !== wasLocked) {
    setWasLocked(locked);
    if (locked) {
      setSelectedLines(new Set());
      setSelectAll(false);
    }
  }
  useEffect(() => {
    if (locked) setOpen(false);
  }, [locked, setOpen]);

  const lyrics = lyricsQuery.data;
  const hasLyrics = Boolean(lyrics?.length);

  const toggleLine = (index: number) => {
    if (selectAll) return;

    let newSelected = new Set(selectedLines);

    if (newSelected.has(index)) {
      newSelected.delete(index);
    } else {
      newSelected.add(index);
    }

    // Enforce contiguous sequential selection block
    if (newSelected.size > 1) {
      const indices = Array.from(newSelected);
      const min = Math.min(...indices);
      const max = Math.max(...indices);

      newSelected = new Set();
      for (let i = min; i <= max; i++) {
        if (lyrics?.[i]?.text) {
          newSelected.add(i);
        }
      }
    }

    setSelectedLines(newSelected);
  };

  const retry = () => {
    if (!locked) lyricsQuery.refetch();
  };

  const handleConfirm = () => {
    if (locked || !lyrics) return;

    let selected: LyricLine[];
    if (selectAll) {
      selected = lyrics.filter((l) => l.text);
    } else {
      selected = Array.from(selectedLines)
        .sort((a, b) => a - b) // Ensure chronological order
        .map((index) => lyrics[index]);
    }

    onConfirm(selected);
    setOpen(false);
  };

  return (
    <ModalBody className="md:max-w-3xl h-[85vh] flex flex-col p-0">
      <div className="border-b border-border bg-muted/50 p-6 z-10 shrink-0">
        <h4 className="font-display text-2xl font-bold uppercase tracking-tight">
          Selecionar evidência
        </h4>
        <p className="font-mono text-sm text-muted-foreground uppercase mt-1">
          {songTitle} {artistName ? `// ${artistName}` : ''}
        </p>
      </div>

      <ModalContent className="flex-1 min-h-0 flex flex-col p-0 rounded-none bg-paper">
        {lyricsQuery.isError && !hasLyrics ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-12 text-center">
            <p className="font-mono text-sm uppercase text-muted-foreground">
              Não foi possível carregar a letra. Tente novamente.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={retry}
              className="font-mono uppercase text-xs tracking-widest"
            >
              Tentar novamente
            </Button>
          </div>
        ) : !lyrics ? (
          <div className="flex flex-1 items-center justify-center p-12">
            <div className="flex flex-col items-center gap-4">
              <CircleNotchIcon
                className="h-8 w-8 animate-spin text-muted-foreground"
                weight="bold"
              />
              <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                Carregando a letra...
              </p>
            </div>
          </div>
        ) : !hasLyrics ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-12 text-center">
            <p className="font-mono text-sm uppercase text-muted-foreground">
              Não encontramos a letra desta faixa. Escolha outra faixa.
            </p>
            {/* The sources can be wrong about a Track that has lyrics, so asking again stays possible. */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={retry}
              className="font-mono uppercase text-xs tracking-widest text-muted-foreground"
            >
              Tentar novamente
            </Button>
          </div>
        ) : (
          <ScrollArea className="flex-1 min-h-0 w-full">
            <div className="p-4 flex flex-col gap-1">
              {lyrics.map((line, index) => {
                const isSelected = selectedLines.has(index);

                if (line.annotation && !line.text) {
                  return (
                    <div key={`ann-${index}`} className="mt-6 mb-2 first:mt-0 px-2">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {line.annotation}
                      </span>
                    </div>
                  );
                }

                return (
                  <button
                    type="button"
                    key={`${line.number}-${index}`}
                    onClick={() => toggleLine(index)}
                    className={cn(
                      'group relative flex w-full items-start gap-3 rounded-sm p-3 text-left transition-colors border border-transparent',
                      isSelected && !selectAll
                        ? 'bg-destructive/10 border-destructive/20 shadow-[0_0_0_1px_rgba(242,59,13,0.1)]'
                        : 'hover:bg-muted/50 hover:border-border',
                      selectAll && 'opacity-50 pointer-events-none'
                    )}
                  >
                    <div className="flex h-6 items-center shrink-0 pointer-events-none">
                      <Checkbox
                        checked={selectAll ? true : isSelected}
                        className={cn(
                          'data-[state=checked]:bg-destructive data-[state=checked]:border-destructive',
                          !isSelected &&
                            !selectAll &&
                            'opacity-0 group-hover:opacity-100 transition-opacity'
                        )}
                        aria-label={`Selecionar linha ${line.number}`}
                      />
                    </div>

                    <span className="flex h-6 items-center shrink-0 font-mono text-[10px] text-foreground/40 w-6">
                      {line.number}
                    </span>

                    <div className="flex flex-col gap-1 min-w-0 flex-1">
                      {line.annotation && (
                        <div className="border-l-2 border-destructive pl-2.5">
                          <span className="font-mono text-xs italic text-foreground/60 block truncate">
                            {line.annotation}
                          </span>
                        </div>
                      )}
                      <span
                        className={cn(
                          'font-display text-lg font-medium transition-colors',
                          isSelected || selectAll ? 'text-destructive' : 'text-foreground'
                        )}
                      >
                        {line.text}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </ModalContent>

      <ModalFooter className="border-t border-border bg-muted/50 px-6 py-4 flex flex-col sm:flex-row items-center justify-between shrink-0 rounded-none w-full relative z-60 gap-4">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <label className="flex items-center gap-2 cursor-pointer group">
            <Checkbox
              checked={selectAll}
              disabled={!hasLyrics}
              onCheckedChange={(checked) => setSelectAll(checked === true)}
              className="data-[state=checked]:bg-destructive data-[state=checked]:border-destructive"
            />
            <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground group-hover:text-foreground transition-colors">
              Selecionar a música inteira
            </span>
          </label>
          {!selectAll && (
            <div className="hidden sm:flex items-center gap-4 ml-4 border-l border-border pl-4">
              <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                {selectedLines.size === 1
                  ? '1 linha selecionada'
                  : `${selectedLines.size} linhas selecionadas`}
              </span>
              {selectedLines.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedLines(new Set())}
                  className="font-mono text-[10px] uppercase tracking-widest text-destructive hover:text-destructive/80 transition-colors underline underline-offset-4"
                >
                  Limpar
                </button>
              )}
            </div>
          )}
        </div>
        <div className="flex gap-4 w-full sm:w-auto">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            className="font-mono uppercase text-xs flex-1 sm:flex-none tracking-widest bg-background"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={!hasLyrics || (!selectAll && selectedLines.size === 0)}
            className="font-mono uppercase text-xs flex-1 sm:flex-none tracking-widest bg-foreground text-background hover:bg-foreground/80 disabled:opacity-50"
          >
            Confirmar
          </Button>
        </div>
      </ModalFooter>
    </ModalBody>
  );
}

export function LyricsModal({
  songId,
  songTitle,
  artistName,
  appleTrackId,
  durationSeconds,
  onConfirm,
  locked = false,
}: LyricsModalProps) {
  return (
    <Modal>
      <ModalTrigger
        locked={locked}
        className={cn(
          'w-full sm:w-auto h-12 inline-flex items-center justify-center gap-2 rounded-none px-6',
          'font-mono text-xs font-bold uppercase tracking-widest transition-colors',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          // Locked (tour or signed out) stays clickable, to ask for sign-in, but looks disabled.
          'aria-disabled:opacity-50 aria-disabled:cursor-not-allowed',
          'bg-muted hover:bg-muted/80 text-foreground border border-border'
        )}
      >
        [ FETCH_EVIDENCE ]
      </ModalTrigger>
      {/* We use an inner component so it can access useModal() and control setOpen */}
      <LyricsSelector
        songId={songId}
        songTitle={songTitle}
        artistName={artistName}
        appleTrackId={appleTrackId}
        durationSeconds={durationSeconds}
        onConfirm={onConfirm}
        locked={locked}
      />
    </Modal>
  );
}
