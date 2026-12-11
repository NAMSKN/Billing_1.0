import type { RendererApi } from '../../preload';
import { computePreview } from '../compute';
import { ok, wrap } from '../result';

type AppApi = Pick<
  RendererApi,
  'ping' | 'appInfo' | 'clipboardWrite' | 'logRendererError' | 'calcPreview'
>;

/** Copies text with the async clipboard when allowed, else with a hidden textarea. */
async function copyText(text: string): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Permission denied or insecure context: use the fallback below.
  }
  if (typeof document === 'undefined') return;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', 'true');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
  } finally {
    document.body.removeChild(area);
  }
}

export function appApi(): AppApi {
  return {
    ping: () => Promise.resolve(ok('pong')),
    appInfo: () =>
      Promise.resolve(
        ok({
          name: 'Moulder Billing (Demo)',
          version: 'demo',
          dataDir: '(in memory - nothing is saved)',
          platform: 'browser',
        }),
      ),
    clipboardWrite: (text) =>
      wrap(async () => {
        await copyText(text);
        return { ok: true as const };
      }),
    // Render errors are already visible in the page; the demo keeps no log file.
    logRendererError: () => Promise.resolve(ok(true)),
    calcPreview: (payload) => wrap(() => computePreview(payload)),
  };
}
