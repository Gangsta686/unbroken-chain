// Light or dark scheme, chosen in Profile and kept on the device.
// App owns the state, so a switch re-renders the whole tree with the new colors.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadJson, saveJson, storageKeys } from '../../lib/storage';
import { getTheme, setActiveTheme } from '../theme';

export const ThemeContext = createContext({ theme: getTheme(), setTheme: () => {} });

/** Loads the saved scheme once; `isReady` stays false until then so the other scheme never flashes. */
export function useThemeController() {
  const [theme, setThemeState] = useState(getTheme);
  const [isReady, setReady] = useState(false);

  useEffect(() => {
    let isAlive = true;
    loadJson(storageKeys.theme, null).then((saved) => {
      if (!isAlive) return;
      if (setActiveTheme(saved)) setThemeState(saved);
      setReady(true);
    });
    return () => {
      isAlive = false;
    };
  }, []);

  const setTheme = useCallback((next) => {
    if (!setActiveTheme(next)) return;
    setThemeState(next);
    saveJson(storageKeys.theme, next);
  }, []);

  return useMemo(() => ({ theme, isReady, setTheme }), [theme, isReady, setTheme]);
}

export const useTheme = () => useContext(ThemeContext);
