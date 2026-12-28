# Working on SiteGraph

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first. Run `npm run verify` before
calling anything done.

## Boundaries

Each of these is held by a test. If a change needs to cross one, that is a conversation
with the owner, not an edit to the test.

| Boundary                               | Test                                           |
| -------------------------------------- | ---------------------------------------------- |
| No runtime dependencies                | `boundaries`: no runtime dependencies          |
| No network requests                    | `boundaries`: nothing talks to a network       |
| No addresses outside the page          | `boundaries`: no address outside the page      |
| `core` and `io` never touch the page   | `boundaries`: the core and the exporters…      |
| Layers depend downward only            | `boundaries`: layers only depend downward      |
| Markup is escaped by default           | `boundaries`: markup is only built through…    |
| The build is one self-contained file   | `build`: the build is one file…                |
| Validation never throws                | `core-validate`: validate never throws         |
| Every change can be undone exactly     | `core-plans`: every plan keeps the site valid… |
| A refused change leaves nothing behind | `store`: a commit that would break a rule…     |
| Saving is deterministic                | `core-validate`: writing is canonical          |
| The schema reference matches the code  | `boundaries`: docs/SCHEMA.md matches…          |

## Conventions

- Each fact has one owner. Field lists live in `src/core/schema.js` and nowhere else.
- Changes to a document go through `store.commit(plan)`. Views do not mutate anything.
- Text shown to people is plain: say what happened and what to do next.
- The sample site is generated: edit `tools/sample.mjs`, then run `npm run sample`.
- Test data is fictional. Never copy a real site's file into this repository.
- The version lives in `package.json`, and its notes in `docs/CHANGELOG.md`. A release is
  made as [docs/RELEASING.md](docs/RELEASING.md) says, never by hand.
- Do not commit unless asked.
