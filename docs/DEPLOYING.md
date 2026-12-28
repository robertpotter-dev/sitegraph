# Putting it online

SiteGraph is static files. Any host that serves a folder can serve it, and so can a file
share or a USB stick: `dist/sitegraph.html` works when opened from disk.

## The folder to publish

```bash
npm run site
```

That writes `_site/`: the app as the front page, a 404 page, and pages at the addresses
SiteGraph 1 used that lead back to it. Those few pages come from `web/`.

The published folder is the app and nothing else. It has no sitemap and no files for
search engines or AI crawlers, and the front page asks search engines to leave it out. A
page that describes SiteGraph belongs on a site of its own, which links to the app.

To look at the folder before it goes anywhere:

```bash
npm run site:preview
```

Then open http://localhost:4176/.

## How the public copy gets there

The public copy is on Cloudflare. A push to the branch `main` on GitHub starts it:
Cloudflare runs `npm run verify` on its own machine, and when everything passes puts
`_site/` online a few minutes later. When something fails, what was online stays online. To
go back to an earlier version, pick it under Deployments in the Cloudflare dashboard.

`wrangler.jsonc` tells Cloudflare which folder to publish, and `.node-version` which Node to
use. There is no browser on that machine, so it skips the tests that need one: run
`npm run verify` here before you push.
