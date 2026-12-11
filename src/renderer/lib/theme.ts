import { useEffect, useState } from 'react';

/**
 * Light/dark theme persisted in localStorage. Defaults to dark (Quench) and
 * falls back to memory when storage is unavailable. Transitions are switched
 * off for one frame during the swap so colours change at once, not smeared.
 */
function readStoredDark(): boolean {
  try {
    const stored = localStorage.getItem('theme');
    return stored ? stored === 'dark' : true;
  } catch {
    return true;
  }
}

export function useTheme() {
  const [dark, setDark] = useState<boolean>(readStoredDark);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.classList.toggle('dark', dark);
    void root.offsetWidth; // apply the new colours before transitions return
    const frame = requestAnimationFrame(() => root.classList.remove('theme-switching'));
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch {
      /* storage unavailable: keep the choice for this session only */
    }
    return () => cancelAnimationFrame(frame);
  }, [dark]);

  return { dark, toggle: () => setDark((d) => !d) };
}
