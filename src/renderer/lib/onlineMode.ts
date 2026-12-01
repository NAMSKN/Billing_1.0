import { useEffect, useState } from 'react';

export interface OnlineMode {
  /** The user turned on online mode in Settings. */
  enabled: boolean;
  /** The computer has a network connection right now. */
  internet: boolean;
  /** Online features can be used: enabled and connected. */
  available: boolean;
}

/**
 * Online mode for screens that offer internet features (e.g. WhatsApp share).
 * Hide the feature when !enabled; disable it with a "no internet" hint when
 * enabled but !internet. The main process enforces the setting as well.
 */
export function useOnlineMode(): OnlineMode {
  const [enabled, setEnabled] = useState(false);
  const [internet, setInternet] = useState(() => navigator.onLine);

  useEffect(() => {
    let active = true;
    void window.api.onlineMode.get().then((res) => {
      if (active && res.ok) setEnabled(res.data.enabled);
    });
    const up = () => setInternet(true);
    const down = () => setInternet(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      active = false;
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  return { enabled, internet, available: enabled && internet };
}
