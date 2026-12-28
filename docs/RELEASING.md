# Making a release

A release is a version number, its notes, a Git tag and the single file. Each of them has one
owner, and a test or the release workflow refuses a release where they disagree.

| What               | Where it lives                                 |
| ------------------ | ---------------------------------------------- |
| The version number | `version` in `package.json`                    |
| The notes          | The section for that version in `CHANGELOG.md` |
| The single file    | Built by the release workflow, never by hand   |

## Which number

- **Patch**, 2.0.1: fixes. Files and behavior stay as they were.
- **Minor**, 2.1.0: something new. Files written by 2.0 still open.
- **Major**, 3.0.0: a new file format that older versions cannot open.

## Steps

1. Set the version, which also updates `package-lock.json`:

   ```bash
   npm version 2.0.1 --no-git-tag-version
   ```

2. Add a section `## 2.0.1` at the top of [CHANGELOG.md](CHANGELOG.md). Write it for the
   person using SiteGraph: what changed for them, not which files changed.

3. Check everything, and read the notes as they will be published:

   ```bash
   npm run verify
   ```

   ```bash
   npm run release:notes
   ```

4. Commit, then tag that commit and push both:

   ```bash
   git tag v2.0.1
   ```

   ```bash
   git push origin main v2.0.1
   ```

The tag starts the release workflow. It checks that the tag matches `package.json`, runs
`npm run verify`, builds `sitegraph.html`, and publishes a GitHub release with that file, its
checksum in `SHA256SUMS.txt`, and the notes. If anything fails, nothing is published: fix it,
move the tag to the new commit and push it again.

The website is separate. It follows the branch `main`, as
[Putting it online](DEPLOYING.md) describes, so push a release commit only when it is ready to
be online.

## Before a release goes out

- The pictures in the README still show what the app looks like, in light and in dark.
- README and [SAVING.md](SAVING.md) say what the app does now.
- Nothing in the commit comes from a real site: no names, addresses, paths or files.

## Checking a download

```bash
shasum -a 256 -c SHA256SUMS.txt
```

Run it in the folder that holds both downloaded files. The version of a `sitegraph.html` is
also written near the top of the file itself, in `<meta name="generator">`.
