import { useEffect, useState } from 'react';

/**
 * Light/dark theme. Until the user picks one with the toggle, the app follows
 * the operating system's setting (`prefers-color-scheme`) and tracks changes to
 * it live. Once the user picks, that choice is stored in localStorage and wins
 * over the OS. Storage failures fall back to memory for the session.
 * Transitions are switched off for one frame during the swap so colours change
 * at once, not smeared.
 */
export type ThemeChoice = 'dark' | 'light';

const STORAGE_KEY = 'theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function readStoredChoice(): ThemeChoice | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'dark' || stored === 'light' ? stored : null;
  } catch {
    return null;
  }
}

function darkMedia(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
}

/** The OS preference; dark when the platform cannot tell us (the app's original default). */
function systemPrefersDark(): boolean {
  const media = darkMedia();
  return media ? media.matches : true;
}

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice | null>(readStoredChoice);
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);
  const dark = choice ? choice === 'dark' : systemDark;

  // Follow OS changes while the user has not chosen.
  useEffect(() => {
    const media = darkMedia();
    if (!media) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.classList.toggle('dark', dark);
    void root.offsetWidth; // apply the new colours before transitions return
    const frame = requestAnimationFrame(() => root.classList.remove('theme-switching'));
    return () => cancelAnimationFrame(frame);
  }, [dark]);

  const toggle = () => {
    const next: ThemeChoice = dark ? 'light' : 'dark';
    setChoice(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage unavailable: keep the choice for this session only */
    }
  };

  return { dark, toggle };
}
