/**
 * Build SiteGraph into one file: dist/sitegraph.html.
 *
 * The file holds everything — script, styles, fonts, icon and the sample site — and
 * refers to nothing outside itself, so it can be emailed, kept on a USB stick or opened
 * straight from disk. Its Content-Security-Policy allows only the exact script that was
 * built into it and forbids every network connection.
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url));
const text = async (path) => (await read(path)).toString('utf8');
const sha256 = (source) => `'sha256-${createHash('sha256').update(source).digest('base64')}'`;
const dataUri = async (path, type) =>
  `data:${type};base64,${(await read(path)).toString('base64')}`;

const bundle = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  target: 'es2023',
  minify: true,
  write: false,
  legalComments: 'none',
});
// A closing script tag inside the bundle would end the inline script early.
const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script');
const theme = (await text('src/theme.js')).replaceAll('</script', '<\\/script');

let css = `${await text('styles/tokens.css')}\n${await text('styles/app.css')}`;
const fonts = [...css.matchAll(/url\(['"]?((?:\.\/)?fonts\/[^'")]+)['"]?\)/g)];
for (const [whole, path] of fonts)
  css = css.replace(
    whole,
    `url(${await dataUri(`styles/${path.replace(/^\.\//, '')}`, 'font/woff2')})`,
  );
css = (await build({ stdin: { contents: css, loader: 'css' }, minify: true, write: false }))
  .outputFiles[0].text;

const policy = [
  "default-src 'none'",
  `script-src ${sha256(theme)} ${sha256(script)}`,
  `style-src ${sha256(css)}`,
  "style-src-attr 'unsafe-inline'",
  'font-src data:',
  'img-src data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

let page = await text('index.html');
const swap = (pattern, replacement) => {
  if (!pattern.test(page)) throw new Error(`index.html no longer contains ${pattern}`);
  page = page.replace(pattern, () => replacement);
};
swap(/content="default-src[^"]*"/, `content="${policy}"`);
swap(
  /<link rel="icon"[^>]*>/,
  `<link rel="icon" href="${await dataUri('styles/icon.svg', 'image/svg+xml')}" />`,
);
swap(
  /<link rel="apple-touch-icon"[^>]*>/,
  `<link rel="apple-touch-icon" href="${await dataUri('styles/icon.png', 'image/png')}" />`,
);
swap(/<script src="src\/theme\.js"><\/script>/, `<script>${theme}</script>`);
swap(/<link rel="stylesheet" href="styles\/tokens\.css" \/>\s*/, '');
swap(/<link rel="stylesheet" href="styles\/app\.css" \/>/, `<style>${css}</style>`);
swap(
  /<script type="module" src="src\/main\.js"><\/script>/,
  `<script type="module">${script}</script>`,
);

// Which version a file is can be read in the file itself.
const { version } = JSON.parse(await text('package.json'));
swap(
  /<meta charset="utf-8" \/>\n/,
  `<meta charset="utf-8" />\n    <meta name="generator" content="SiteGraph ${version}" />\n`,
);

// The fonts are inside the file, so the license they come under is as well. Its addresses
// lose their scheme: the file names no address that a browser could go to.
const notice = (await text('styles/fonts/OFL.txt'))
  .replaceAll(/https?:\/\//g, '')
  .replaceAll(/-{2,}/g, '')
  .trim();
swap(/^<!doctype html>\n/, `<!doctype html>\n<!--\n${notice}\n-->\n`);

await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/sitegraph.html', import.meta.url), page);
console.log(`dist/sitegraph.html  ${(Buffer.byteLength(page) / 1024).toFixed(0)} KB`);
