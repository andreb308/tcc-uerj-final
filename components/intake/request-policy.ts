/**
 * How Intake asks the music services for searches and lyrics. Searches and lyrics are retried once
 * by themselves, quickly, then left to the user. Without a connection they fail at once instead of
 * waiting for one. Answers stay fresh for five minutes, so reopening a list or refocusing the
 * window doesn't ask the music services again.
 */
export const REQUEST_OPTIONS = {
  retry: 1,
  networkMode: 'always',
  staleTime: 5 * 60 * 1000,
} as const;
