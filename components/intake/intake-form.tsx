'use client';

import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { TargetLanguage, intakeFormSchema, type IntakeFormData } from '@/lib/schemas/report';

import { useRouter } from 'next/navigation';
import { ArrowRightIcon, LockKeyIcon } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { createReportAction } from '@/app/actions/report';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  ComboboxEmpty,
} from '@/components/ui/combobox';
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

interface GeniusSong {
  id: number;
  title: string;
  artist: string;
  fullTitle: string;
  albumCover?: {
    small?: string;
    medium?: string;
    big?: string;
    xl?: string;
  } | null;
}

const TOUR_PRESET_SONG: GeniusSong = {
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

export function IntakeForm() {
  const router = useRouter();
  const { isSignedIn, isLoaded } = useUser();
  const { openSignIn } = useClerk();
  const { isActive: isTourActive } = useTour();

  const [artistInputValue, setArtistInputValue] = useState('');
  const [songInputValue, setSongInputValue] = useState('');
  const [debouncedArtist, setDebouncedArtist] = useState('');
  const [debouncedSong, setDebouncedSong] = useState('');
  const [selectedSong, setSelectedSong] = useState<GeniusSong | null>(null);

  const { register, handleSubmit, control, watch, setValue, getValues, reset } = useForm<IntakeFormData>({
    resolver: zodResolver(intakeFormSchema),
    defaultValues: {
      artist: '',
      trackTitle: '',
      targetLanguage: TargetLanguage.English,
      artifactData: '',
      albumCover: null,
    },
  });

  const artifactData = watch('artifactData');

  // Inject preset song data when tour is active
  useEffect(() => {
    if (isTourActive) {
      setArtistInputValue('Taylor Swift');
      setSongInputValue('The Fate of Ophelia');
      setValue('artist', 'Taylor Swift', { shouldValidate: true });
      setValue('trackTitle', 'The Fate of Ophelia', { shouldValidate: true });
      setSelectedSong(TOUR_PRESET_SONG);
      setValue('albumCover', TOUR_PRESET_SONG.albumCover || null);
    } else {
      // When tour stops, reset form to empty for all users (logged-in and logged-out)
      setArtistInputValue('');
      setSongInputValue('');
      setSelectedSong(null);
      reset({
        artist: '',
        trackTitle: '',
        targetLanguage: TargetLanguage.English,
        artifactData: '',
        albumCover: null,
      });
    }
  }, [isTourActive, setValue, reset]);

  // Debounce the artist input before firing the API query
  useEffect(() => {
    if (isTourActive || !isSignedIn) return;
    const timer = setTimeout(() => {
      setDebouncedArtist(artistInputValue);
    }, 200);
    return () => clearTimeout(timer);
  }, [artistInputValue, isTourActive, isSignedIn]);

  useEffect(() => {
    if (isTourActive || !isSignedIn) return;
    const timer = setTimeout(() => {
      setDebouncedSong(songInputValue);
    }, 200);
    return () => clearTimeout(timer);
  }, [songInputValue, isTourActive, isSignedIn]);

  const { data: artistResults = [], isFetching } = useQuery({
    queryKey: ['artist-search', debouncedArtist],
    queryFn: async () => {
      if (!debouncedArtist) return [];
      const params = new URLSearchParams({ q: debouncedArtist.trim() });
      const res = await fetch(`/api/artists/search?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      return (data.results ?? []) as MBArtistResult[];
    },
    enabled: Boolean(debouncedArtist.trim().length >= 1 && isSignedIn && !isTourActive),
  });

  const { data: songResults = [], isFetching: isSongFetching } = useQuery({
    queryKey: ['song-search', debouncedSong, artistInputValue],
    queryFn: async () => {
      if (!debouncedSong.trim() && !artistInputValue.trim()) return [];
      const params = new URLSearchParams({
        q: debouncedSong.trim(),
        artist: artistInputValue.trim(),
      });
      const res = await fetch(`/api/songs/search?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      return (data.results || []) as GeniusSong[];
    },
    enabled: Boolean(debouncedSong.trim().length >= 0 && isSignedIn && !isTourActive),
  });

  const handleLyricsConfirm = (lines: LyricLine[]) => {
    const formattedText = lines
      .map((line) => {
        let text = `[${line.number}] ${line.text}`;
        if (line.annotation) {
          text += `\n/* ${line.annotation} */`;
        }
        return text;
      })
      .join('\n\n');

    const current = getValues('artifactData');
    setValue('artifactData', current ? `${current}\n\n${formattedText}` : formattedText);
  };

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

  const onValid = async (data: IntakeFormData) => {
    if (!isSignedIn) {
      toast.info('Faça login para processar análises em tempo real.');
      openSignIn();
      return;
    }

    try {
      const { id } = await createReportAction(data);
      toast.success('Protocol executed successfully!');
      router.push(`/report/${id}`);
    } catch (err) {
      toast.error('An error occurred during submission');
    }
  };

  const onInvalid = (errors: Record<string, { message?: string }>) => {
    if (!isSignedIn) {
      openSignIn();
      return;
    }
    const messages = Object.values(errors)
      .map((err) => err.message)
      .filter(Boolean);

    if (messages.length > 0) {
      toast.error(messages.map((msg, i) => <p key={i}>{msg}</p>));
    }
  };

  const isFormLocked = !isSignedIn && !isTourActive;

  return (
    <form onSubmit={handleSubmit(onValid, onInvalid)} className="flex min-h-0 flex-1 flex-col relative">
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
          inputValue={artistInputValue}
          onInputValueChange={(val) => {
            if (isFormLocked || isTourActive) return;
            setArtistInputValue(val);
          }}
          onValueChange={(name) => {
            if (isFormLocked || isTourActive) return;
            if (name) setValue('artist', name as string, { shouldValidate: true });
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
              <ComboboxList>
                <ComboboxEmpty>{isFetching ? 'Loading...' : 'The list is empty.'}</ComboboxEmpty>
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
          items={songResults.map((s) => s.title)}
          inputValue={songInputValue}
          onInputValueChange={(val) => {
            if (isFormLocked || isTourActive) return;
            setSongInputValue(val);
            setValue('trackTitle', val);
            if (selectedSong && val !== selectedSong.title) {
              setSelectedSong(null);
              setValue('artifactData', '');
              setValue('albumCover', null);
            }
          }}
          onValueChange={(title) => {
            if (isFormLocked || isTourActive || !title) return;
            const song = songResults.find((s) => s.title === (title as string));
            if (song) {
              setValue('trackTitle', song.title, { shouldValidate: true });
              setSelectedSong(song);
              setValue('artifactData', '');
              setValue('albumCover', song.albumCover || null, { shouldValidate: true });
            }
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
              <ComboboxList>
                <ComboboxEmpty>{isSongFetching ? 'Loading...' : 'The list is empty.'}</ComboboxEmpty>
                {songResults.map((song) => (
                  <ComboboxItem key={song.id} value={song.title} className="pl-2">
                    {song.albumCover?.small ? (
                      <div className="relative size-10 shrink-0 overflow-hidden rounded-sm border border-border">
                        <Image
                          src={song.albumCover.small}
                          alt={`${song.title} album cover`}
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
                      <span className="truncate font-semibold text-foreground">{song.title}</span>
                      <span className="truncate text-[10px] text-muted-foreground">{song.artist}</span>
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
        <Controller
          control={control}
          name="targetLanguage"
          render={({ field }) => (
            <Select
              value={field.value}
              onValueChange={(val) => {
                if (isFormLocked || isTourActive) return;
                field.onChange(val);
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
          )}
        />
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
        {artifactData ? (
          <ScrollArea className="relative h-[300px] w-full border-0 bg-background p-4 overflow-hidden">
            <pre className="whitespace-pre-wrap font-mono text-sm leading-relaxed text-foreground select-text">
              {artifactData}
            </pre>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (isFormLocked || isTourActive) return;
                setValue('artifactData', '');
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
            {selectedSong ? (
              <div className="flex flex-col items-center gap-6">
                {selectedSong.albumCover?.medium && (
                  <div className="relative size-32 overflow-hidden rounded-md border border-border shadow-md">
                    <Image
                      src={selectedSong.albumCover.medium}
                      alt={`${selectedSong.title} album cover`}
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
                    {selectedSong.title} by {selectedSong.artist}
                  </span>
                  <span className="font-mono text-[10px] uppercase text-muted-foreground/60">
                    Protocol ready for extraction
                  </span>
                </div>

                <LyricsModal
                  songId={selectedSong.id}
                  songTitle={selectedSong.title}
                  artistName={selectedSong.artist}
                  onConfirm={handleLyricsConfirm}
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
        variant="ghost"
        className="w-full gap-3 flex items-center justify-center py-8 font-display text-sm font-bold uppercase tracking-[2.1px] text-foreground hover:bg-foreground hover:text-background cursor-pointer"
      >
        {isFormLocked ? '[ ENTRAR PARA EXECUTAR PROTOCOLO ]' : '[ EXECUTE PROTOCOL ]'}
        <ArrowRightIcon className="size-3" weight="bold" />
      </Button>
    </form>
  );
}
