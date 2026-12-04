import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { toDateKey } from '../../lib/streak';

const CHECK_EVERY_MS = 60 * 1000;

/** Local calendar date that updates after midnight and when the app comes back. */
export function useTodayKey() {
  const [todayKey, setTodayKey] = useState(() => toDateKey(new Date()));

  useEffect(() => {
    const refresh = () => {
      const next = toDateKey(new Date());
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const timer = setInterval(refresh, CHECK_EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  return todayKey;
}
