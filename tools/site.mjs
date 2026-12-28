/**
 * Assembles the folder that is published as the SiteGraph website: _site/.
 *
 * The app is the front page, and it is all there is: nothing for search engines or AI
 * crawlers, nothing that verifies an account, and no address of its own. What comes from
 * web/ are the 404 page and the pages at the addresses SiteGraph 1 used, which lead back
 * here.
 *
 * The published copy gains one line that asks search engines to leave it out. Whoever
 * wants to describe SiteGraph does so on a site of their own, and links here.
 *
 *   node tools/build.mjs && node tools/site.mjs
 */

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

export const UNLISTED = '<meta name="robots" content="noindex" />';

const at = (path) => new URL(`../${path}`, import.meta.url);
const out = at('_site/');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(at('web/'), out, { recursive: true });

const app = await readFile(at('dist/sitegraph.html'), 'utf8');
const title = /<title>[^<]*<\/title>/;
if (!title.test(app)) throw new Error('the built page has no title to put the line after');
await writeFile(
  new URL('index.html', out),
  app.replace(title, (found) => `${found}${UNLISTED}`),
);

console.log('_site/  ready to publish');
