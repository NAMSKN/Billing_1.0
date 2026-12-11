import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, withProductionCsp } from './csp';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(';').map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name ?? '', values] as const;
    }),
  );
}

describe('contentSecurityPolicy', () => {
  const production = directives(contentSecurityPolicy(false));

  it('allows only the app itself and WebAssembly compilation for scripts in production', () => {
    expect(production.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
  });

  it('allows no network connections in production', () => {
    expect(production.get('connect-src')).toEqual(["'self'"]);
  });

  it('blocks plugins, base tag changes and form submission in production', () => {
    expect(production.get('object-src')).toEqual(["'none'"]);
    expect(production.get('base-uri')).toEqual(["'self'"]);
    expect(production.get('form-action')).toEqual(["'none'"]);
  });

  it('keeps inline scripts and the dev server websocket in development only', () => {
    const development = directives(contentSecurityPolicy(true));
    expect(development.get('script-src')).toContain("'unsafe-inline'");
    expect(development.get('connect-src')).toContain('ws:');
    expect(production.get('script-src')).not.toContain("'unsafe-inline'");
    expect(production.get('connect-src')).not.toContain('ws:');
  });
});

describe('withProductionCsp', () => {
  const source = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');

  it('replaces the dev policy in index.html with the production policy', () => {
    const html = withProductionCsp(source);
    expect(html).toContain('content="' + contentSecurityPolicy(false) + '"');
    expect(html).not.toContain("'unsafe-inline' 'wasm-unsafe-eval'");
    expect(html).not.toContain('localhost');
  });

  it('refuses an index.html without a policy tag', () => {
    expect(() => withProductionCsp('<html><head></head></html>')).toThrow(
      /Content-Security-Policy/,
    );
  });
});
