/**
 * The notes of a release: the section of docs/CHANGELOG.md for one version, which is the
 * one in package.json unless another is named. The release workflow publishes what this
 * prints, and stops when there is nothing to print.
 *
 *   node tools/release-notes.mjs [version]
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

/** The version this source is, as package.json has it. */
export const currentVersion = async () => JSON.parse(await read('package.json')).version;

/** The versions the changelog has a section for, newest first. */
export const versionsIn = (changelog) =>
  [...changelog.matchAll(/^## (\S+)$/gm)].map(([, version]) => version);

/**
 * What the changelog says about one version, without its heading.
 * @returns {string | null}  null when it has no section for it, or an empty one
 */
export function notesFor(changelog, version) {
  const sections = changelog.split(/^## /m).slice(1);
  const section = sections.find((part) => part.split('\n', 1)[0].trim() === version);
  const notes = section?.slice(section.indexOf('\n')).trim();
  return notes || null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = process.argv[2] ?? (await currentVersion());
  const notes = notesFor(await read('docs/CHANGELOG.md'), version);
  if (notes) console.log(notes);
  else {
    console.error(`docs/CHANGELOG.md has no notes for ${version}. Add a section "## ${version}".`);
    process.exitCode = 1;
  }
}
