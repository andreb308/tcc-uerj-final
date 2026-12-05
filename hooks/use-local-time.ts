import { useSyncExternalStore } from 'react';
import { formatLocalTime, getLocalTimezoneOffset } from '@/lib/date';

function subscribe(onTick: () => void) {
  const interval = setInterval(onTick, 1000);
  return () => clearInterval(interval);
}

function getSnapshot() {
  const now = new Date();
  return `${formatLocalTime(now)} ${getLocalTimezoneOffset(now)}`;
}

function getServerSnapshot() {
  return '';
}

/** The viewer's local date and time with its UTC offset, ticking every second. Empty on the server. */
export function useLocalTime() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
