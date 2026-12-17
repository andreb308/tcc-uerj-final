'use client';

import { useEffect } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ComboboxEmpty } from '@/components/ui/combobox';
import { Button } from '@/components/ui/button';

/** What an opened result list has to say. Only 'results' shows options. */
export type SearchStatus = 'idle' | 'loading' | 'results' | 'empty' | 'failed';

/**
 * Searches and lyrics are retried once by themselves, quickly, then left to the user. Without a
 * connection they fail at once instead of waiting for one. Answers stay fresh for five minutes,
 * so reopening a list or refocusing the window doesn't ask the music services again.
 */
export const REQUEST_OPTIONS = {
  retry: 1,
  networkMode: 'always',
  staleTime: 5 * 60 * 1000,
} as const;

/**
 * The status of a search for `text`. `pending` is true while the user is still typing, so the
 * search for the latest text hasn't been sent yet.
 */
export function searchStatus(
  text: string,
  pending: boolean,
  query: Pick<UseQueryResult<unknown[]>, 'data' | 'isError'>
): SearchStatus {
  if (text.trim() === '') return 'idle';
  if (pending) return 'loading';
  if (query.data) return query.data.length > 0 ? 'results' : 'empty';
  return query.isError ? 'failed' : 'loading';
}

interface SearchFeedbackProps {
  status: SearchStatus;
  messages: Record<Exclude<SearchStatus, 'results'>, string>;
  onRetry: () => void;
  /** The search field, which gets the focus back after a retry. */
  inputId: string;
}

/** The message an opened result list shows instead of options, with a retry after a failure. */
export function SearchFeedback({ status, messages, onRetry, inputId }: SearchFeedbackProps) {
  // Tab leaves the field and closes the list, so keyboard users retry with Enter while the
  // failure is shown. Listening on the field itself runs before the Combobox, which would
  // otherwise close the list and let Enter submit the form.
  useEffect(() => {
    const input = document.getElementById(inputId);
    if (status !== 'failed' || !input) return;
    const retryOnEnter = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onRetry();
    };
    input.addEventListener('keydown', retryOnEnter);
    return () => input.removeEventListener('keydown', retryOnEnter);
  }, [status, inputId, onRetry]);

  return (
    <>
      <ComboboxEmpty>{status === 'results' ? null : messages[status]}</ComboboxEmpty>
      {status === 'failed' && (
        <div className="hidden justify-center pb-2 group-data-empty/combobox-content:flex">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              onRetry();
              document.getElementById(inputId)?.focus();
            }}
          >
            Tentar novamente
          </Button>
        </div>
      )}
    </>
  );
}
