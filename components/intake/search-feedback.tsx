'use client';

import { useEffect } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ComboboxEmpty } from '@/components/ui/combobox';
import { Button } from '@/components/ui/button';

/** What an opened result list has to say. Only 'results' shows options. */
export type SearchStatus = 'idle' | 'loading' | 'results' | 'empty' | 'failed';

/**
 * The status of a search. `hasText` is false when the user hasn't typed anything to search for.
 * `pending` is true while the user is still typing, so the search for the latest text hasn't been
 * sent yet.
 */
export function searchStatus(
  hasText: boolean,
  pending: boolean,
  query: Pick<UseQueryResult<unknown[]>, 'data' | 'isError'>
): SearchStatus {
  if (!hasText) return 'idle';
  if (pending) return 'loading';
  if (query.data?.length) return 'results';
  // A failed refetch keeps an earlier empty result cached: that is a failure, not "nothing found".
  if (query.isError) return 'failed';
  return query.data ? 'empty' : 'loading';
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
