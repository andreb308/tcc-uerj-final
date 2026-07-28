import { useEffect, useState } from 'react';
import { formatLocalTime } from '@/lib/date';

export function useUtcTime() {
  const [timeString, setTimeString] = useState('');

  useEffect(() => {
    setTimeString(formatLocalTime(new Date()));
    const interval = setInterval(() => {
      setTimeString(formatLocalTime(new Date()));
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  return timeString;
}
