import { useEffect, useState } from 'react';

/** The current time in ms, updated every `intervalMs` while `isEnabled` (for live countdowns). */
export function useNow(intervalMs = 1000, isEnabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isEnabled) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, isEnabled]);
  return now;
}
