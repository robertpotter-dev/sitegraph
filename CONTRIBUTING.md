# Contributing

Thanks for looking. SiteGraph documents one site in one file, and it stays useful by staying
small. Bug reports and focused fixes are the most helpful. Please open an issue before
starting on a new feature.

## Report a problem

Say which version you use, which browser, what you did and what happened. The version is in
the name of the release you downloaded; on the website it is the latest one.

Do not attach your site's file. It describes a real network. If a file is needed to show the
problem, make a small one with made-up names and addresses, or start from the sample site.
Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Set up

You need Node 22 or newer. Chrome or Edge is used, out of sight, by the tests that click
through the app; without one of them those tests are skipped.

```bash
npm ci
npm run dev
```

Then open http://localhost:4173/. The source runs as written, with no build step.

## Check your change

```bash
npm run verify
```

[AGENTS.md](AGENTS.md) lists the boundaries and the test that holds each one, for people as
well as coding agents. If a change needs to cross one, open an issue first; do not edit the
test.

- Add a test that fails without your fix.
- Keep each commit to one idea, and keep refactors apart from behavior changes.
- Each fact has one owner. Field lists live in `src/core/schema.js`; after changing them run
  `npm run docs`.
- The sample site is generated: edit `tools/sample.mjs`, then run `npm run sample`.
- Use made-up names and the documentation address ranges in code, tests and pictures. Never
  copy a real site's file into this repository.
- Text shown to people is plain: say what happened and what to do next.

## What belongs here

This repository holds the app, its exports and their tests. SiteGraph does not scan a network,
does not talk to a server and has no runtime dependencies, and changes that need any of those
do not fit. Tools that turn other lists into a site file belong in their own projects.
