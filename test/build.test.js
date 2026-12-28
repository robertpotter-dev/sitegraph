import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the build is one file that refers to nothing outside itself', () => {
  execFileSync(process.execPath, ['tools/build.mjs'], { cwd: root, stdio: 'pipe' });
  const page = readFileSync(new URL('../dist/sitegraph.html', import.meta.url), 'utf8');

  assert.doesNotMatch(page, /<link[^>]+rel="stylesheet"/, 'styles are inside the file');
  assert.doesNotMatch(page, /<script[^>]+\bsrc=/, 'scripts are inside the file');
  assert.doesNotMatch(page, /url\((?!data:)/, 'fonts are inside the file');
  assert.doesNotMatch(page, /<link[^>]+href="(?!data:)/, 'icons are inside the file');

  const policy = page.match(/Content-Security-Policy"\s+content="([^"]+)"/)?.[1] ?? '';
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'sha256-[^;]+/, 'only the built script may run');
  assert.doesNotMatch(policy, /connect-src|'self'|unsafe-inline'; script|https?:/);

  const allowed = /^http:\/\/(schemas\.openxmlformats\.org|www\.w3\.org)\//;
  for (const [url] of page.matchAll(/\bhttps?:\/\/[^\s'"`)<\\]+/g))
    assert.match(url, allowed, `the build mentions ${url}`);
});

test('the build carries the license of the fonts that are inside it', () => {
  execFileSync(process.execPath, ['tools/build.mjs'], { cwd: root, stdio: 'pipe' });
  const page = readFileSync(new URL('../dist/sitegraph.html', import.meta.url), 'utf8');
  const notice = page.match(/^<!doctype html>\n<!--\n([^]*?)\n-->\n<html/)?.[1] ?? '';

  for (const holder of ['The Inter Project Authors', 'The JetBrains Mono Project Authors'])
    assert.match(notice, new RegExp(`Copyright .*${holder}`), holder);
  assert.match(notice, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(notice, /OTHER DEALINGS IN THE FONT SOFTWARE\.$/, 'all of it, to the last line');

  // every font that is built in is one the notice names
  const families = { inter: 'Inter', 'jetbrains-mono': 'JetBrains Mono' };
  for (const file of readdirSync(new URL('../styles/fonts/', import.meta.url))) {
    if (!file.endsWith('.woff2')) continue;
    const family = families[file.replace(/-latin-.*$/, '')];
    assert.ok(family, `${file} has no license in styles/fonts/OFL.txt and here`);
    assert.match(notice, new RegExp(`^${family} \\(`, 'm'), family);
  }
});

test('what goes online is the folder that verify makes, under the name in its address', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const settings = read('wrangler.jsonc');
  const setting = (name) => settings.match(new RegExp(`"${name}": "([^"]*)"`))?.[1];
  // without these, Cloudflare guesses a folder, and the source runs as it is
  assert.equal(setting('directory'), './_site');
  assert.equal(setting('not_found_handling'), '404-page');

  const { scripts } = JSON.parse(read('package.json'));
  assert.match(scripts.verify, /&& npm run site$/, 'made last, and not only by a test');
  assert.equal(scripts.site, 'node tools/build.mjs && node tools/site.mjs');
});

test('the published folder is the app and nothing else, and the old addresses lead to it', () => {
  execFileSync(process.execPath, ['tools/build.mjs'], { cwd: root, stdio: 'pipe' });
  execFileSync(process.execPath, ['tools/site.mjs'], { cwd: root, stdio: 'pipe' });
  const site = (path) => readFileSync(new URL(`../_site/${path}`, import.meta.url), 'utf8');
  const built = readFileSync(new URL('../dist/sitegraph.html', import.meta.url), 'utf8');

  const unlisted = '<meta name="robots" content="noindex" />';
  assert.ok(site('index.html').includes(unlisted), 'search engines are asked to leave it out');
  assert.equal(site('index.html').replace(unlisted, ''), built, 'and it is otherwise the build');

  // nothing for crawlers, nothing that verifies an account, nothing about who made it
  const files = readdirSync(new URL('../_site/', import.meta.url), { recursive: true })
    .map(String)
    .filter((name) => /\.\w+$/.test(name))
    .sort();
  assert.deepEqual(files, [
    '404.html',
    'app/index.html',
    'app/sw.js',
    'etl/index.html',
    'index.html',
  ]);
  for (const name of files)
    assert.doesNotMatch(
      site(name),
      /https?:\/\/(?!schemas\.openxmlformats\.org|www\.w3\.org)/,
      name,
    );
  for (const old of ['app/index.html', 'etl/index.html'])
    assert.match(site(old), /http-equiv="refresh" content="0; url=\/"/, old);
  assert.match(site('app/sw.js'), /registration\.unregister\(\)/);
});
