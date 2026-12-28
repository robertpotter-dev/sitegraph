/**
 * The workspace: where the open document lives outside memory.
 *
 * Two places, with different jobs:
 *  - The site file on disk is the record. Save writes it, in canonical form. Other people
 *    and other tabs can write it too, so Save looks first and never writes over a change
 *    it has not seen.
 *  - A working copy in this browser's IndexedDB protects against a closed tab. It is
 *    rewritten after every change and restored on the next visit, still marked unsaved.
 *
 * Nothing here talks to a network.
 */

import { blankDocument, readDocument, writeDocument } from '../core/document.js';
import { slug } from '../core/ids.js';

const DB_NAME = 'sitegraph';
const STORE = 'workspace';
const KEY = 'current';
const ASIDE = 'aside';

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, work) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const canPickFiles = () => typeof window.showOpenFilePicker === 'function';
const canSaveFiles = () => typeof window.showSaveFilePicker === 'function';
const FILE_TYPES = [{ description: 'SiteGraph site', accept: { 'application/json': ['.json'] } }];

/** Whether the browser lets this page use a file. It asks the person only if `ask` is set. */
async function allowed(handle, mode, ask = false) {
  if ((await handle.queryPermission({ mode })) === 'granted') return true;
  return ask && (await handle.requestPermission({ mode })) === 'granted';
}

/** What a file holds now, or null when it is not there any more. */
async function textIn(handle) {
  try {
    return await (await handle.getFile()).text();
  } catch (error) {
    if (error.name === 'NotFoundError') return null;
    throw error;
  }
}

async function writeTo(handle, text) {
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
}

/** Whether two handles lead to the same file on disk. */
const sameFile = async (a, b) => a === b || Boolean(a && b && (await a.isSameEntry(b)));

/** "office.json" → "office-copy.json", so that saving a copy does not suggest the original. */
const copyName = (name) => name.replace(/(\.json)?$/i, '-copy$1');

function download(name, content, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Whether this is a phone or a tablet that can hand files to the other apps on it. */
const canShare = (files) =>
  Boolean(window.matchMedia?.('(pointer: coarse)').matches && navigator.canShare?.({ files }));

let sheetAt = -Infinity; // when the sheet was last asked for

/**
 * Give someone a file. A phone has a sheet for that, which asks where to save it or whom to send
 * it to. Everywhere else it is a download, and also on a phone that refuses the sheet.
 *
 * Call it right in the click: the browser shows the sheet only in answer to one.
 * @param {string} name
 * @param {BlobPart} content
 * @param {string} [mime]
 * @returns {Promise<'shared'|'downloaded'|'cancelled'>}
 */
export async function handOver(name, content, mime) {
  const files = [new File([content], name, { type: mime })];
  if (canShare(files)) {
    // The second of two quick taps comes before the sheet does, and means the same one.
    if (performance.now() - sheetAt < 1000) return 'cancelled';
    sheetAt = performance.now();
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelled';
      console.warn('Not shared, so it is a download', error);
    }
  }
  download(name, content, mime);
  return 'downloaded';
}

/**
 * Ask for one file through a plain file input, for browsers without a file picker API. It is part
 * of the page while someone looks for the file: Safari throws away one that is not, and then
 * never tells what was chosen.
 */
function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    Object.assign(input, { type: 'file', accept, hidden: true });
    const end = (file) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => end(input.files[0] || null), { once: true });
    input.addEventListener('cancel', () => end(null), { once: true });
    document.body.append(input);
    input.click();
  });
}

/**
 * Take hold of a file that was dropped on the page. Call it during the drop: afterwards the
 * browser no longer says what was dropped.
 *
 * Browsers that can save to a file in place also hand over a handle to it. With that, a
 * dropped file is looked at before it is saved, like any other.
 * @param {DataTransfer|null} dropped
 * @returns {{source: File, handing: Promise<FileSystemHandle|null>}|null}
 */
export function takeDropped(dropped) {
  const source = dropped?.files?.[0];
  if (!source) return null;
  const item = canPickFiles() && [...dropped.items].find(({ kind }) => kind === 'file');
  const handing = Promise.resolve(item ? item.getAsFileSystemHandle() : null);
  return { source, handing: handing.catch(() => null) };
}

/**
 * Where an open site is kept.
 * @typedef {object} SiteFile
 * @property {string|null} name
 * @property {FileSystemFileHandle|null} handle  when the browser gave us one
 * @property {string|null} known  the text the file held when this page last read or wrote it
 * @property {string|null} asked  the text it held when the person was last told it had changed
 * @property {'same'|'unchecked'|'changed'|'missing'} state  how the file compares with `known`
 * @property {boolean} downloaded  the last save was a download, or went to another app on a phone,
 *   and nobody has said it arrived
 *
 * What came of a save, or of looking at the file. Three of them mean the site was not saved:
 * 'refused' when the browser was not allowed to write to the file, 'original' when a copy was
 * sent to the very file it was to be kept apart from, and 'again' when the browser wants
 * another click before it asks where to save.
 * @typedef {object} Outcome
 * @property {'saved'|'downloaded'|'shared'|'cancelled'|'refused'|'original'|'again'
 *   |'same'|'unchecked'|'changed'|'missing'|'none'} outcome
 * @property {string|null} name  the file it is about
 * @property {boolean} [edited]  for a file that changed: whether the site was changed here too
 *
 * A working copy that could not be opened again, kept until the person removes it.
 * @typedef {object} Aside
 * @property {string} name
 * @property {string} text
 * @property {string} date  when it was put aside
 * @property {string[]} issues  what is wrong with it
 */

/** @type {SiteFile} */
const NO_FILE = {
  name: null,
  handle: null,
  known: null,
  asked: null,
  state: 'same',
  downloaded: false,
};

/**
 * @param {ReturnType<import('./store.js').createStore>} store
 * @param {(status: {kind: 'copy-failed'|'copy-ok'}) => void} onStatus
 */
export function createWorkspace(store, onStatus = () => {}) {
  // Each opened site gets a file record of its own. A slow save that ends after another
  // site was opened then still updates the record of the file it wrote.
  let file = { ...NO_FILE };
  let turn = /** @type {Promise<unknown>} */ (Promise.resolve());
  /** Saves that are being written or waiting for their turn, each with the file it goes to. */
  const saving = /** @type {Set<{handle: FileSystemFileHandle|null}>} */ (new Set());
  let timer = null; // while the working copy is still to follow
  let copied = null; // which state of the site the working copy has
  let copyFailed = false;
  let aside = /** @type {Aside[]} */ ([]);

  function noteCopy(failed) {
    if (failed === copyFailed) return;
    copyFailed = failed; // before anyone is told, because they look it up here
    onStatus({ kind: failed ? 'copy-failed' : 'copy-ok' });
  }

  async function writeWorkingCopy() {
    clearTimeout(timer);
    timer = null;
    const { revision } = store;
    try {
      if (!store.doc) await withStore('readwrite', (os) => os.delete(KEY));
      else
        await withStore('readwrite', (os) =>
          os.put(
            {
              text: JSON.stringify(store.doc),
              fileName: file.name,
              handle: file.handle,
              known: file.known,
              downloaded: file.downloaded,
              dirty: store.dirty,
              edited: store.edited,
            },
            KEY,
          ),
        );
      copied = revision;
      noteCopy(false);
    } catch (error) {
      console.warn('Working copy not stored', error);
      noteCopy(true);
    }
  }

  store.subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(writeWorkingCopy, 250);
  });

  /** @param {Partial<SiteFile>} kept */
  function adopt(doc, saved, kept) {
    file = { ...NO_FILE, ...kept };
    store.open(doc, { saved });
  }

  /**
   * Read a site file and open it. A file that is being saved to is read once that is done:
   * before that it still holds what is about to be written over.
   */
  async function openFrom(source, handle) {
    for (const other of handle ? [...saving] : [])
      if (await sameFile(handle, other.handle)) await turn;
    if (handle) source = await handle.getFile();
    const known = await source.text();
    const result = readDocument(known);
    if ('issues' in result) return { issues: result.issues, name: source.name };
    adopt(result.doc, true, { name: source.name, handle, known });
    return { name: source.name };
  }

  /**
   * The file is not what this page last saw, so what is on screen is in no file at all.
   * @returns {Outcome}
   */
  function differs(target, state, now = null) {
    Object.assign(target, { state, asked: now });
    if (target === file) store.markUnsaved();
    return { outcome: state, name: target.name, edited: store.edited };
  }

  /**
   * Note a working copy that does not open any more, and move it out of the way of the next
   * one. It can hold the only copy of someone's changes.
   */
  async function putAside(saved, issues) {
    /** @type {Aside} */
    const copy = {
      name: saved.fileName || 'site.json',
      text: saved.text,
      date: new Date().toISOString(),
      issues: issues.map((issue) => issue.message),
    };
    aside = [...aside, copy];
    try {
      await withStore('readwrite', (os) => {
        os.put(aside, ASIDE);
        return os.delete(KEY);
      });
    } catch (error) {
      console.warn('Working copy not put aside', error); // it is still offered on this visit
    }
  }

  /**
   * Saves and checks take turns. The file then ends up with the last save, and a check
   * never compares what it read before a save with what the save put there.
   * @template T
   * @param {() => Promise<T>} work
   * @returns {Promise<T>}
   */
  function inTurn(work) {
    const mine = turn.then(work);
    turn = mine.catch(() => {}); // whoever asked for this hears of it; the next one goes on
    return mine;
  }

  /**
   * One save from start to end. The target, revision and text are from the moment Save was
   * pressed: by the end the person may have made more changes, or opened another site.
   * @returns {Promise<Outcome>}
   */
  async function write(job, { asCopy, replace }) {
    const { target, revision, text } = job;
    const ended = (outcome, name = target.name) => ({ outcome, name });
    const done = (outcome) => {
      if (target === file) store.markSaved(revision);
      return ended(outcome);
    };
    let original = null; // what a copy has to leave alone
    if (target.handle && !asCopy) {
      if (!(await allowed(target.handle, 'readwrite', true))) return ended('refused');
      const now = await textIn(target.handle);
      if (now === null) {
        differs(target, 'missing'); // and go on to ask for a new place
      } else if (now === target.known || now === text || (replace && now === target.asked)) {
        await writeTo(target.handle, text);
        Object.assign(target, { known: text, asked: null, state: 'same' });
        return done('saved');
      } else {
        return differs(target, 'changed', now);
      }
    } else if (target.handle && (await allowed(target.handle, 'read'))) {
      original = await textIn(target.handle);
    }
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: asCopy ? copyName(target.name) : target.name,
        types: FILE_TYPES,
      });
    } catch (error) {
      if (error.name === 'AbortError') return ended('cancelled');
      if (error.name === 'SecurityError') return ended('again');
      throw error;
    }
    if (!(await allowed(handle, 'readwrite', true))) return ended('refused', handle.name);
    // The browser empties a file as soon as it is chosen here, after asking the person. So
    // what it held can only be kept by having read it before.
    if (original && original !== target.known && (await sameFile(target.handle, handle))) {
      await writeTo(handle, original);
      return ended('original');
    }
    job.handle = handle;
    await writeTo(handle, text);
    Object.assign(target, { name: handle.name, handle, known: text, asked: null, state: 'same' });
    return done('saved');
  }

  /**
   * A save where the browser cannot write to files.
   * @returns {Promise<Outcome>}
   */
  async function give({ target, revision, text }) {
    const outcome = await handOver(target.name, text, 'application/json');
    if (outcome !== 'cancelled') {
      target.downloaded = true;
      if (target === file) store.markSaved(revision);
    }
    return { outcome, name: target.name };
  }

  /**
   * One look at the file.
   * @returns {Promise<Outcome>}
   */
  async function look(ask) {
    const target = file;
    if (!target.handle) return { outcome: 'none', name: target.name };
    const mayLook =
      (await allowed(target.handle, 'read')) ||
      (ask && (await allowed(target.handle, 'readwrite', true)));
    if (!mayLook) return { outcome: 'unchecked', name: target.name };
    const now = await textIn(target.handle);
    if (target !== file) return { outcome: 'none', name: target.name };
    if (now === null) return differs(target, 'missing');
    const onScreen = now === writeDocument(store.doc);
    if (now !== target.known && !onScreen) return differs(target, 'changed', now);
    Object.assign(target, { known: now, asked: null, state: 'same' });
    if (onScreen) store.markSaved(store.revision);
    else store.markSaved();
    return { outcome: 'same', name: target.name };
  }

  return Object.freeze({
    get fileName() {
      return file.name;
    },
    /**
     * What there is to know before saving. When Save writes to a file: how that file compares
     * with what this page last saw in it. Otherwise 'asks', when the browser will ask where to
     * save, 'shares', when a phone will, or 'downloads', when all it can do is download.
     */
    get fileState() {
      if (file.handle) return file.state;
      if (canSaveFiles()) return 'asks';
      return canShare([new File([], 'site.json')]) ? 'shares' : 'downloads';
    },
    /**
     * Whether the last save was one of which nobody has said yet that it arrived. The browser
     * does not tell: a download can have been called off, and a file that was shared can have
     * been copied and pasted nowhere.
     */
    get downloaded() {
      return file.downloaded;
    },
    /** Note what someone says about it. When it is not there, the site is in no file at all. */
    noteArrival(isThere) {
      file.downloaded = false;
      if (isThere) store.markSaved();
      else store.markUnsaved();
    },
    get copyFailed() {
      return copyFailed;
    },
    /**
     * Whether the tab can be closed: the working copy, which follows a moment after each change,
     * has the last one, and no file is being written.
     */
    get isSettled() {
      return copied === store.revision && !saving.size;
    },
    /** Write the working copy now if it is still to follow: there may not be a later. */
    keepNow() {
      if (timer !== null) writeWorkingCopy();
    },
    /** Working copies from earlier visits that could not be opened again, oldest first. */
    get aside() {
      return aside;
    },

    /**
     * Bring back the working copy from the last visit, if there is one. One that breaks the
     * rules is put aside instead, because the next site would take its place.
     */
    async restore() {
      let saved;
      try {
        aside = (await withStore('readonly', (os) => os.get(ASIDE))) ?? [];
        saved = await withStore('readonly', (os) => os.get(KEY));
      } catch {
        return false;
      }
      if (!saved?.text) return false;
      const result = readDocument(saved.text);
      if ('issues' in result) {
        await putAside(saved, result.issues);
        return false;
      }
      // Being unsaved because the file changed is not the same as having been changed here.
      const edited = saved.edited ?? saved.dirty;
      adopt(result.doc, !edited, {
        name: saved.fileName,
        handle: saved.handle || null,
        // Working copies made before files were compared do not say what the file held.
        known: saved.known ?? null,
        state: 'unchecked',
        downloaded: saved.downloaded ?? false,
      });
      if (saved.dirty && !edited) store.markUnsaved();
      return true;
    },

    /** Remove a working copy that was put aside, for good. */
    async discardAside(copy) {
      aside = aside.filter((other) => other !== copy);
      await withStore('readwrite', (os) =>
        aside.length ? os.put(aside, ASIDE) : os.delete(ASIDE),
      );
    },

    /**
     * Look whether the file still holds what this page last saw in it. After a restart the
     * browser may want the person's permission first, and it only asks them in answer to a
     * click: pass `ask` then. Without permission the outcome is 'unchecked'.
     * @returns {Promise<Outcome>}
     */
    async checkFile({ ask = false } = {}) {
      return inTurn(() => look(ask));
    },

    newSite(name) {
      adopt(blankDocument(name), false, { name: `${slug(name) || 'site'}.json` });
    },

    /** Open a parsed-and-valid document that did not come from a file, such as the sample. */
    openDocument(doc, name, { saved = false } = {}) {
      adopt(doc, saved, { name });
    },

    /**
     * Let the person choose a site file and open it.
     * @returns {Promise<null | {issues: object[], name: string} | {name: string}>}
     *   null when they cancelled
     */
    async openFile() {
      if (!canPickFiles()) {
        const picked = await pickFile('.json,application/json');
        return picked ? openFrom(picked, null) : null;
      }
      let handle;
      try {
        [handle] = await window.showOpenFilePicker({ types: FILE_TYPES });
      } catch (error) {
        if (error.name === 'AbortError') return null;
        throw error;
      }
      return openFrom(null, handle);
    },

    /** Open a file that was dropped on the page, from what takeDropped() made of it. */
    async openDropped({ source, handing }) {
      const handle = await handing;
      if (handle?.kind === 'directory')
        throw new Error(`${handle.name} is a folder. Drop the site file itself.`);
      return openFrom(source, handle);
    },

    /** Open the site's own file again, as it is now, in place of what is on screen. */
    async reopen() {
      return openFrom(null, file.handle);
    },

    /**
     * Save the site file. Writes in place when the site was opened from a file this
     * browser may write to; otherwise asks where to save, or hands the file over.
     *
     * When the file holds something this page has not seen, nothing is written and the
     * outcome is 'changed'. The person then chooses: `asCopy` saves to a new file, which
     * later saves go to as well, and `replace` writes over what the file held when that
     * outcome was given. If it has been changed again since, the outcome is 'changed' again.
     * @returns {Promise<Outcome>}
     */
    async save({ asCopy = false, replace = false } = {}) {
      const job = {
        target: file,
        handle: file.handle,
        revision: store.revision,
        text: writeDocument(store.doc),
      };
      // This writes to no file that others use, so it takes no turn. A phone that never says how
      // its sheet was closed would keep all later ones waiting.
      if (!job.handle && !canSaveFiles()) return give(job);
      saving.add(job);
      try {
        return await inTurn(() => write(job, { asCopy, replace }));
      } finally {
        saving.delete(job);
      }
    },

    close() {
      file = { ...NO_FILE };
      store.close();
    },
  });
}
