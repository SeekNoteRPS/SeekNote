import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  DEFAULTS, applyToDocument, darkQuery, loadAppearance, motionQuery, resolve, runThemeTransition, sanitize, saveAppearance,
} from './appearance-store.js';

const AppearanceContext = createContext(null);

export function AppearanceProvider({ children }) {
  const [state, setState] = useState(loadAppearance);
  const [system, setSystem] = useState(() => ({ dark: darkQuery.matches, reduce: motionQuery.matches }));
  const latest = useRef({ state, system });
  latest.current = { state, system };
  const resolved = resolve(state, system);

  // Keep <html> in sync on every commit (also runs synchronously inside flushSync).
  useLayoutEffect(() => applyToDocument(state, resolved), [state, resolved.theme, resolved.motion]);

  useEffect(() => {
    const onDark = () => {
      const next = { ...latest.current.system, dark: darkQuery.matches };
      if (latest.current.state.mode === 'system') runThemeTransition(() => flushSync(() => setSystem(next)));
      else setSystem(next);
    };
    const onMotion = () => setSystem((previous) => ({ ...previous, reduce: motionQuery.matches }));
    darkQuery.addEventListener('change', onDark);
    motionQuery.addEventListener('change', onMotion);
    return () => {
      darkQuery.removeEventListener('change', onDark);
      motionQuery.removeEventListener('change', onMotion);
    };
  }, []);

  // `origin` = centre of the control that triggered the change; theme flips reveal from there.
  const update = useCallback((patch, origin) => {
    const { state: current, system: env } = latest.current;
    const next = sanitize({ ...current, ...patch });
    const themeChanged = resolve(next, env).theme !== resolve(current, env).theme;
    saveAppearance(next);
    runThemeTransition(() => flushSync(() => setState(next)), themeChanged ? origin : null);
  }, []);

  const value = useMemo(() => ({
    state,
    resolved,
    update,
    reset: (origin) => update(DEFAULTS, origin),
  }), [state, resolved.theme, resolved.motion, update]);

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error('useAppearance must be used inside <AppearanceProvider>');
  return context;
}
