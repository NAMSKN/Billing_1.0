// Builds the browser demo and inlines its JS and CSS into ONE html file:
//   demo/moulder-billing-ui-demo.html
// No dependency beyond vite itself (vite-plugin-singlefile is not installed).
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'dist-demo');
const finalFile = join(root, 'demo', 'moulder-billing-ui-demo.html');

await build({ configFile: join(root, 'vite.demo.config.mts'), logLevel: 'warn' });

let html = readFileSync(join(outDir, 'demo.html'), 'utf8');

const readAsset = (ref) => readFileSync(join(outDir, ref.replace(/^\.?\//, '')), 'utf8');

const scriptTag = /<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g;
const cssTag = /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/g;

// Function replacers: "$" sequences in minified bundles must not be interpreted.
const scripts = [];
html = html.replace(scriptTag, (_m, src) => {
  scripts.push(readAsset(src).replace(/<\/script/gi, '<\\/script'));
  return '';
});
html = html.replace(cssTag, (_m, href) => {
  const css = readAsset(href).replace(/<\/style/gi, '<\\/style');
  return `<style>${css}</style>`;
});
// Module scripts are deferred, so placing them at the end of body is equivalent.
html = html.replace(
  '</body>',
  () => `${scripts.map((s) => `<script type="module">${s}</script>`).join('\n')}\n</body>`,
);

// Self-contained check: outside inline script/style blocks nothing may point at a file.
const skeleton = html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '');
if (/\b(src|href)\s*=/i.test(skeleton)) {
  throw new Error('demo html still references an external file (src=/href=)');
}
if (scripts.length === 0) throw new Error('no script was inlined into the demo html');

mkdirSync(dirname(finalFile), { recursive: true });
writeFileSync(finalFile, html, 'utf8');
console.log(`Wrote ${finalFile} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
