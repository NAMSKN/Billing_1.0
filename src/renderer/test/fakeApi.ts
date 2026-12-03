import { vi } from 'vitest';
import type { IpcResult } from '@shared/ipc';
import type { RendererApi } from '../../preload';

/**
 * A fake `window.api` for renderer tests. Only the methods a test supplies are
 * real; every other method returns a NOT_MOCKED error result, so a screen that
 * calls something unexpected fails loudly instead of hanging.
 *
 * Each method is a stable vi.fn, so tests can assert on calls:
 *   const api = installFakeApi({ invoices: { get: () => ok(invoice) } });
 *   expect(api.invoices.get).toHaveBeenCalledWith('id-1');
 */

type Namespace = Record<string, (...args: never[]) => unknown>;
type Overrides = {
  [K in keyof RendererApi]?: RendererApi[K] extends (...args: never[]) => unknown
    ? RendererApi[K]
    : Partial<RendererApi[K]>;
};

/** A successful IPC result. */
export function ok<T>(data: T): Promise<IpcResult<T>> {
  return Promise.resolve({ ok: true, data });
}

/** A failed IPC result, as main would send it. */
export function fail(message: string, code = 'HANDLER_ERROR'): Promise<IpcResult<never>> {
  return Promise.resolve({ ok: false, error: { code, message } });
}

function unmocked(path: string) {
  return vi.fn(() => fail(`window.api.${path} was not mocked in this test`, 'NOT_MOCKED'));
}

export function installFakeApi(overrides: Overrides = {}): RendererApi {
  const namespaces = new Map<string, unknown>();
  const source = overrides as Record<string, unknown>;

  const api = new Proxy(
    {},
    {
      get(_target, key) {
        if (typeof key !== 'string') return undefined;
        const cached = namespaces.get(key);
        if (cached) return cached;

        const given = source[key];
        // Top-level methods (e.g. ping, calcPreview).
        if (typeof given === 'function') {
          const fn = vi.fn(given as (...args: unknown[]) => unknown);
          namespaces.set(key, fn);
          return fn;
        }
        const methods = (given ?? {}) as Namespace;
        const fns = new Map<string, unknown>();
        const ns = new Proxy(
          {},
          {
            get(_t, name) {
              if (typeof name !== 'string') return undefined;
              let fn = fns.get(name);
              if (!fn) {
                const impl = methods[name];
                fn = impl
                  ? vi.fn(impl as (...args: unknown[]) => unknown)
                  : unmocked(`${key}.${name}`);
                fns.set(name, fn);
              }
              return fn;
            },
          },
        );
        // A key that was never configured may be a namespace (api.invoices.get)
        // or a top-level method (api.calcPreview(...)); support both.
        const value: unknown =
          given === undefined
            ? new Proxy(unmocked(key), {
                get: (_t, name): unknown => Reflect.get(ns, name) as unknown,
              })
            : ns;
        namespaces.set(key, value);
        return value;
      },
    },
  ) as RendererApi;

  window.api = api;
  return api;
}
