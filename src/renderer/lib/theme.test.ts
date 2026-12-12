import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTheme } from './theme';

/** A controllable `prefers-color-scheme: dark` media query. */
function fakeOsTheme(initialDark: boolean) {
  let matches = initialDark;
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const media = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.delete(fn),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => media),
  );
  return {
    set(dark: boolean) {
      matches = dark;
      listeners.forEach((fn) => fn({ matches: dark } as MediaQueryListEvent));
    },
    listenerCount: () => listeners.size,
  };
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove('dark');
});
afterEach(() => vi.unstubAllGlobals());

describe('useTheme', () => {
  it('follows the OS theme when the user has not chosen one', () => {
    fakeOsTheme(false);
    const { result } = renderHook(() => useTheme());
    expect(result.current.dark).toBe(false);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('tracks OS theme changes live until the user chooses', () => {
    const os = fakeOsTheme(false);
    const { result } = renderHook(() => useTheme());
    act(() => os.set(true));
    expect(result.current.dark).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('does not store anything while following the OS', () => {
    const os = fakeOsTheme(true);
    renderHook(() => useTheme());
    act(() => os.set(false));
    expect(localStorage.getItem('theme')).toBeNull();
  });

  it('stores the toggled choice and then ignores OS changes', () => {
    const os = fakeOsTheme(false);
    const { result } = renderHook(() => useTheme());
    act(() => result.current.toggle());
    expect(result.current.dark).toBe(true);
    expect(localStorage.getItem('theme')).toBe('dark');
    act(() => os.set(false));
    expect(result.current.dark).toBe(true);
  });

  it('a stored choice wins over the OS on start', () => {
    fakeOsTheme(true);
    localStorage.setItem('theme', 'light');
    const { result } = renderHook(() => useTheme());
    expect(result.current.dark).toBe(false);
  });

  it('ignores an unknown stored value and follows the OS', () => {
    fakeOsTheme(false);
    localStorage.setItem('theme', 'sepia');
    const { result } = renderHook(() => useTheme());
    expect(result.current.dark).toBe(false);
  });

  it('stops listening to the OS on unmount', () => {
    const os = fakeOsTheme(false);
    const { unmount } = renderHook(() => useTheme());
    expect(os.listenerCount()).toBe(1);
    unmount();
    expect(os.listenerCount()).toBe(0);
  });

  it('defaults to dark when the platform cannot report a preference', () => {
    vi.stubGlobal('matchMedia', undefined);
    const { result } = renderHook(() => useTheme());
    expect(result.current.dark).toBe(true);
  });
});
