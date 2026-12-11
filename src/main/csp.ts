// Content-Security-Policy for the renderer. One source of truth for both the
// response header set in the main process and the <meta> tag written into the
// packaged index.html at build time.
//
// The packaged app loads dist/index.html over file://, where a header is not
// guaranteed to apply, so the meta tag is the policy that is certain to be in
// force there. It must therefore be as strict as the header.

/**
 * 'wasm-unsafe-eval' lets the bundled OCR engine (Tesseract, WebAssembly)
 * compile; it does not allow JavaScript eval. worker-src 'self' allows its
 * worker file from the app's own origin only. In dev the Vite dev server needs
 * inline scripts (React refresh preamble) and the HMR websocket.
 */
export function contentSecurityPolicy(isDev: boolean): string {
  if (isDev) {
    return [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      "worker-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws: http://localhost:*",
    ].join('; ');
  }
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
}

const CSP_META = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")[^"]*(")/;

/** Replace the CSP meta tag's content with the production policy. */
export function withProductionCsp(html: string): string {
  if (!CSP_META.test(html)) {
    throw new Error('index.html has no Content-Security-Policy meta tag to replace.');
  }
  return html.replace(CSP_META, (_m, open: string, close: string) => {
    return `${open}${contentSecurityPolicy(false)}${close}`;
  });
}
