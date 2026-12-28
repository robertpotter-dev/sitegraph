/**
 * Saving and reopening, against a stand-in for the browser: files on a disk that several
 * tabs share, the permission a browser keeps for each of them, and the one IndexedDB entry
 * the working copy lives in.
 */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';

import { writeDocument } from '../src/core/document.js';
import * as plans from '../src/core/plans.js';
import { createStore } from '../src/store/store.js';
import { createWorkspace, takeDropped } from '../src/store/workspace.js';
import { sample } from './helpers.js';

const setTimeoutNow = globalThis.setTimeout; // the one that time does not stand still for
let disk; // file name → what the file holds
let kept; // what IndexedDB holds
let picked; // the file the person chooses the next time a picker opens

// Time stands still in every test until it is told to pass. The site of one test would
// otherwise write its working copy while a later test runs.
afterEach(() => mock.timers.reset());
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
  disk = new Map([['office.json', JSON.stringify(sample())]]);
  kept = new Map();
  globalThis.indexedDB = /** @type {any} */ (fakeDatabase());
  globalThis.window = /** @type {any} */ ({
    showOpenFilePicker: async () => [picked],
    // Choosing where to save leaves an empty file there, whatever it held before. Browsers do
    // this before the page hears of the choice, so a page cannot look at the file afterwards.
    showSaveFilePicker: async () => {
      disk.set(picked.name, '');
      picked.allows = 'writing';
      return picked;
    },
  });
});

/** Enough of IndexedDB for the entries of one store. */
function fakeDatabase() {
  const transaction = () => {
    const tx = /** @type {any} */ ({});
    const run = (result) => {
      setImmediate(() => tx.oncomplete());
      return { result };
    };
    tx.objectStore = () => ({
      get: (key) => run(kept.get(key)),
      put: (value, key) => run(void kept.set(key, value)),
      delete: (key) => run(void kept.delete(key)),
    });
    return tx;
  };
  return {
    open() {
      const request = /** @type {any} */ ({ result: { transaction, close() {} } });
      setImmediate(() => request.onsuccess());
      return request;
    },
  };
}

/**
 * A handle to a file on the disk, as a picker returns it and as IndexedDB keeps it. The
 * browser lets a page read a file it was handed, asks before the first write, and after a
 * restart asks before either. It only asks in answer to a click.
 */
function fileNamed(name) {
  const refuse = (why) => {
    throw new DOMException(`${name}: ${why}`, why);
  };
  const covers = { nothing: [], reading: ['read'], writing: ['read', 'readwrite'] };
  const handle = {
    kind: 'file',
    name,
    isSameEntry: async (other) => other.name === name,
    allows: 'reading',
    agrees: true, // what the person says when the browser asks them
    writes: 0,
    gate: Promise.resolve(), // a write is finished once this is
    queryPermission: async ({ mode }) =>
      covers[handle.allows].includes(mode) ? 'granted' : 'prompt',
    requestPermission: async ({ mode }) => {
      if (!handle.agrees) return 'denied';
      if (!covers[handle.allows].includes(mode))
        handle.allows = mode === 'read' ? 'reading' : 'writing';
      return 'granted';
    },
    async getFile() {
      if (handle.allows === 'nothing') refuse('NotAllowedError');
      if (!disk.has(name)) refuse('NotFoundError');
      return new File([disk.get(name)], name);
    },
    async createWritable() {
      if (handle.allows !== 'writing') refuse('NotAllowedError');
      if (!disk.has(name)) refuse('NotFoundError');
      handle.writes++;
      let text = '';
      return {
        write: async (part) => void (text += part),
        close: async () => {
          await handle.gate;
          disk.set(name, text);
        },
      };
    },
  };
  return handle;
}

/** What the browser says about something that is dropped on the page. */
const dragged = (handle) =>
  /** @type {any} */ ({
    files: [new File([disk.get(handle.name) ?? ''], handle.name)],
    items: [{ kind: 'string' }, { kind: 'file', getAsFileSystemHandle: async () => handle }],
  });

/** Hold back every write to a file until the function this returns is called. */
function holdWrites(handle) {
  let release;
  handle.gate = new Promise((resolve) => (release = resolve));
  return () => release();
}

/** Wait for something that happens in its own time, without guessing how long it takes. */
async function until(condition) {
  for (let turn = 0; turn < 5000; turn++) {
    if (condition()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(`waited too long for: ${condition}`);
}

/** The app in one tab: its own copy of a site, over the disk and database all tabs share. */
function tab() {
  const store = createStore();
  const workspace = createWorkspace(store);
  return {
    store,
    workspace,
    open: (handle) => {
      picked = handle;
      return workspace.openFile();
    },
    save: async (options) => (await workspace.save(options)).outcome,
    check: async (options) => (await workspace.checkFile(options)).outcome,
    drop: (handle) => workspace.openDropped(takeDropped(dragged(handle))),
    addRoom: (name) => {
      const attrs = { locationType: 'room' };
      const result = store.commit(plans.createRecord(store.idx, { type: 'location', name, attrs }));
      assert.deepEqual(result, { ok: true });
    },
    shows: (name) => store.doc.nodes.some((node) => node.name === name),
  };
}

const holds = (fileName, record) =>
  JSON.parse(disk.get(fileName)).nodes.some((node) => node.name === record);

/** Someone else opens the file, adds a room and saves. */
async function colleagueAdds(room, fileName = 'office.json') {
  const colleague = tab();
  await colleague.open(fileNamed(fileName));
  colleague.addRoom(room);
  assert.equal(await colleague.save(), 'saved');
}

/* ---------------------------------- saving ---------------------------------- */

test('saving writes the site to the file it was opened from', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  assert.equal(mine.store.dirty, false);
  mine.addRoom('Annex');
  assert.equal(mine.store.dirty, true);
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office.json', 'Annex'));
  assert.equal(mine.store.dirty, false);

  mine.addRoom('Attic');
  assert.equal(await mine.save(), 'saved', 'its own last save is not a surprise');
  assert.ok(holds('office.json', 'Attic'));
});

test('saving never overwrites a change someone else made to the file', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('My Room');
  await colleagueAdds('Their Room');
  const theirs = disk.get('office.json');

  assert.equal(await mine.save(), 'changed');
  assert.equal(disk.get('office.json'), theirs, 'the file is as they left it');
  assert.ok(mine.shows('My Room'));
  assert.equal(mine.store.dirty, true);
  assert.equal(await mine.save(), 'changed', 'asking twice does not wear it down');

  assert.equal(await mine.save({ replace: true }), 'saved');
  assert.ok(holds('office.json', 'My Room'));
  assert.ok(!holds('office.json', 'Their Room'), 'replacing is what was asked for');
  assert.equal(mine.store.dirty, false);
  mine.addRoom('Another');
  assert.equal(await mine.save(), 'saved', 'and the question is settled');
});

test('replacing the file covers what the person was told about, and nothing after that', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('My Room');
  await colleagueAdds('Their Room');
  assert.equal(await mine.save(), 'changed');
  // They save once more while the question is still on screen.
  await colleagueAdds('Their Other Room');
  assert.equal(await mine.save({ replace: true }), 'changed');
  assert.ok(holds('office.json', 'Their Other Room'));
  assert.equal(mine.store.dirty, true);
  assert.equal(await mine.save({ replace: true }), 'saved', 'now they have been told');
  assert.ok(holds('office.json', 'My Room') && !holds('office.json', 'Their Other Room'));
});

test('a save the browser was not allowed to make does not send the person back to the same file', async () => {
  const mine = tab();
  const handle = fileNamed('office.json');
  await mine.open(handle);
  mine.addRoom('My Room');
  await colleagueAdds('Their Room');
  const theirs = disk.get('office.json');
  let offered = 0;
  const { showSaveFilePicker } = globalThis.window;
  globalThis.window.showSaveFilePicker = async (options) => {
    offered++;
    return showSaveFilePicker(options);
  };
  handle.agrees = false;
  assert.deepEqual(await mine.workspace.save(), { outcome: 'refused', name: 'office.json' });
  assert.equal(offered, 0, 'choosing office.json again there would have emptied it');
  assert.equal(disk.get('office.json'), theirs);
  assert.equal(mine.store.dirty, true);

  picked = fileNamed('office-copy.json');
  assert.equal(await mine.save({ asCopy: true }), 'saved', 'a copy needs no permission for it');
  assert.ok(holds('office-copy.json', 'My Room') && holds('office.json', 'Their Room'));
});

test('a copy that is sent to the changed file itself leaves that file as it was', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('My Room');
  await colleagueAdds('Their Room');
  const theirs = disk.get('office.json');
  assert.equal(await mine.save(), 'changed');
  picked = fileNamed('office.json');
  assert.equal(await mine.save({ asCopy: true }), 'original');
  assert.equal(disk.get('office.json'), theirs, 'the browser emptied it, and it was put back');
  assert.equal(mine.store.dirty, true);
  assert.equal(mine.workspace.fileState, 'changed', 'the question is still open');

  picked = fileNamed('office-mine.json');
  assert.equal(await mine.save({ asCopy: true }), 'saved');
  assert.equal(disk.get('office.json'), theirs);
});

test('when the browser wants another click before it asks where to save, it says so', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('Annex');
  disk.delete('office.json');
  const { showSaveFilePicker } = globalThis.window;
  globalThis.window.showSaveFilePicker = async () => {
    throw new DOMException('Must be handling a user gesture', 'SecurityError');
  };
  assert.equal(await mine.save(), 'again');
  assert.equal(mine.store.dirty, true);
  globalThis.window.showSaveFilePicker = showSaveFilePicker;
  picked = fileNamed('office.json');
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office.json', 'Annex'));
});

/* ---------------------------------- dropping a file ---------------------------------- */

test('a dropped file is saved in place, and looked at first like any other', async () => {
  const mine = tab();
  assert.deepEqual(await mine.drop(fileNamed('office.json')), {
    name: 'office.json',
  });
  assert.equal(mine.store.dirty, false);
  mine.addRoom('My Room');
  await colleagueAdds('Their Room');
  assert.equal(await mine.save(), 'changed');
  assert.ok(holds('office.json', 'Their Room'));
  assert.equal(await mine.save({ replace: true }), 'saved');
  assert.ok(holds('office.json', 'My Room'));
});

test('a file dropped where the browser cannot save in place opens from what was dropped', async () => {
  globalThis.window = /** @type {any} */ ({});
  const mine = tab();
  await mine.drop(fileNamed('office.json'));
  assert.equal(mine.workspace.fileName, 'office.json');
  assert.equal(mine.workspace.fileState, 'downloads', 'there is no file it could save to');
  assert.equal(mine.store.dirty, false);
});

test('a dropped folder is refused, and says what to drop', async () => {
  const mine = tab();
  await assert.rejects(
    mine.drop({ kind: 'directory', name: 'Sites' }),
    /Sites is a folder\. Drop the site file itself\./,
  );
  assert.equal(mine.store.doc, null);
  assert.equal(takeDropped(/** @type {any} */ ({ files: [], items: [] })), null, 'dropped text');
});

test('with a site open in two tabs, the second save keeps the first tab’s change', async () => {
  const [first, second] = [tab(), tab()];
  await first.open(fileNamed('office.json'));
  await second.open(fileNamed('office.json'));
  first.addRoom('From The First');
  second.addRoom('From The Second');
  assert.equal(await first.save(), 'saved');
  assert.equal(await second.save(), 'changed');
  assert.ok(holds('office.json', 'From The First'));
});

test('a site with no changes of its own does not overwrite a newer file either', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  await colleagueAdds('Their Room');
  assert.equal(await mine.save(), 'changed');
  assert.ok(holds('office.json', 'Their Room'));
  assert.equal(mine.store.dirty, true, 'what is on screen is not what is in the file');
});

test('it knows whether there are changes of my own to lose, also when asked again', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  await colleagueAdds('Their Room');
  const edited = async () => (await mine.workspace.checkFile()).edited;
  assert.equal(await edited(), false);
  assert.equal(await edited(), false, 'having been asked is not a change');
  assert.equal((await mine.workspace.save()).edited, false);
  mine.addRoom('My Room');
  assert.equal(await edited(), true);
  mine.store.undo();
  assert.equal(await edited(), false);
  assert.equal(mine.store.dirty, true, 'what is on screen is still in no file');
});

test('a file that is put back as it was is nothing to ask about any more', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  const original = disk.get('office.json');
  await colleagueAdds('Their Room');
  assert.equal(await mine.check(), 'changed');
  disk.set('office.json', original);
  assert.equal(await mine.check(), 'same');
  assert.equal(mine.workspace.fileState, 'same');
  assert.equal(mine.store.dirty, false);
  mine.addRoom('My Room');
  assert.equal(await mine.save(), 'saved');
});

test('a file that already holds what is on screen is nothing to ask about', async () => {
  // As when a tab closes right after saving, before the browser's own copy caught up.
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('Annex');
  disk.set('office.json', writeDocument(mine.store.doc));
  assert.equal(await mine.check(), 'same');
  assert.equal(mine.store.dirty, false);
  mine.addRoom('Attic');
  disk.set('office.json', writeDocument(mine.store.doc));
  assert.equal(await mine.save(), 'saved');
});

test('a copy leaves the changed file alone, and later saves go to the copy', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('My Room');
  await colleagueAdds('Their Room');
  assert.equal(await mine.save(), 'changed');

  picked = fileNamed('office-mine.json');
  assert.equal(await mine.save({ asCopy: true }), 'saved');
  assert.equal(mine.workspace.fileName, 'office-mine.json');
  assert.ok(holds('office-mine.json', 'My Room'));
  mine.addRoom('Later');
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office-mine.json', 'Later'));
  assert.ok(!holds('office.json', 'My Room'));
});

test('opening the file again brings in what the other person saved', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  await colleagueAdds('Their Room');
  assert.equal(await mine.save(), 'changed');
  assert.deepEqual(await mine.workspace.reopen(), { name: 'office.json' });
  assert.ok(mine.shows('Their Room'));
  assert.equal(mine.store.dirty, false);
  mine.addRoom('Mine Too');
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office.json', 'Their Room') && holds('office.json', 'Mine Too'));
});

test('when the file is gone, saving asks for a new place', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('Annex');
  disk.delete('office.json');
  picked = fileNamed('moved.json');
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('moved.json', 'Annex'));
  assert.ok(!disk.has('office.json'));
  assert.equal(mine.workspace.fileName, 'moved.json');
});

test('cancelling a save changes nothing, and does not hide that the file is gone', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  disk.delete('office.json');
  globalThis.window.showSaveFilePicker = async () => {
    throw new DOMException('The person closed the picker', 'AbortError');
  };
  assert.equal(await mine.save(), 'cancelled');
  assert.equal(disk.size, 0);
  assert.equal(mine.workspace.fileState, 'missing');
  assert.equal(mine.store.dirty, true, 'this is the only copy left');
});

test('a new site asks where to go once, then saves to that file', async () => {
  const mine = tab();
  mine.workspace.newSite('Warehouse');
  assert.equal(mine.workspace.fileState, 'asks', 'it has no file yet');
  assert.equal(mine.store.dirty, true);
  picked = fileNamed('warehouse.json');
  assert.equal(await mine.save(), 'saved');
  picked = null;
  mine.addRoom('Dock');
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('warehouse.json', 'Dock'));
  assert.equal(mine.workspace.fileState, 'same');
});

/* ------------------------------ while a save runs ------------------------------ */

test('a change made while a save is being written stays unsaved', async () => {
  const mine = tab();
  const handle = fileNamed('office.json');
  await mine.open(handle);
  mine.addRoom('Before');
  const finish = holdWrites(handle);
  const saving = mine.save();
  await until(() => handle.writes === 1);
  mine.addRoom('During');
  finish();
  assert.equal(await saving, 'saved');
  assert.ok(holds('office.json', 'Before'));
  assert.ok(!holds('office.json', 'During'));
  assert.equal(mine.store.dirty, true, 'the file does not have the later room');

  mine.store.undo();
  assert.equal(mine.store.dirty, false, 'without it, what is on screen is what was saved');
  mine.store.redo();
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office.json', 'During'));
  assert.equal(mine.store.dirty, false);
});

test('a slow save says nothing about a site opened in the meantime', async () => {
  disk.set('shop.json', JSON.stringify(sample()));
  const mine = tab();
  const office = fileNamed('office.json');
  await mine.open(office);
  mine.addRoom('In The Office');
  const finish = holdWrites(office);
  const saving = mine.save();
  await until(() => office.writes === 1);
  await mine.open(fileNamed('shop.json'));
  mine.addRoom('In The Shop');
  finish();
  await saving;
  assert.ok(holds('office.json', 'In The Office'), 'the first site was still saved');
  assert.equal(mine.workspace.fileName, 'shop.json');
  assert.equal(mine.store.dirty, true, 'the second one was not');
});

test('a slow first save does not attach its file to a site opened in the meantime', async () => {
  const mine = tab();
  mine.workspace.newSite('Warehouse');
  const warehouse = fileNamed('warehouse.json');
  picked = warehouse;
  const finish = holdWrites(warehouse);
  const saving = mine.save();
  await until(() => warehouse.writes === 1);
  await mine.open(fileNamed('office.json'));
  finish();
  await saving;
  assert.equal(mine.workspace.fileName, 'office.json');
  mine.addRoom('Annex');
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office.json', 'Annex'));
  assert.equal(JSON.parse(disk.get('warehouse.json')).meta.site.name, 'Warehouse');
});

test('opening a file that is being saved waits, and shows what was saved', async () => {
  for (const again of ['open', 'drop', 'reopen']) {
    const mine = tab();
    const handle = fileNamed('office.json');
    await mine.open(handle);
    mine.addRoom(`Before ${again}`);
    const finish = holdWrites(handle);
    const saving = mine.save();
    await until(() => handle.writes === 1);
    const opening =
      again === 'reopen' ? mine.workspace.reopen() : mine[again](fileNamed('office.json'));
    finish();
    await Promise.all([saving, opening]);
    assert.ok(mine.shows(`Before ${again}`), again);
    assert.equal(mine.store.dirty, false);
    mine.addRoom(`After ${again}`);
    assert.equal(await mine.save(), 'saved', 'its own save is not someone else’s change');
  }
});

test('opening the file of a first save that is still being written waits as well', async () => {
  const mine = tab();
  mine.workspace.newSite('Warehouse');
  const warehouse = fileNamed('warehouse.json');
  picked = warehouse;
  const finish = holdWrites(warehouse);
  const saving = mine.save();
  await until(() => warehouse.writes === 1);
  const opening = mine.open(fileNamed('warehouse.json'));
  finish();
  assert.deepEqual(await opening, { name: 'warehouse.json' });
  assert.equal(await saving, 'saved');
  assert.equal(mine.store.doc.meta.site.name, 'Warehouse');
});

test('saves take turns, so the file ends up with the last one', async () => {
  const mine = tab();
  const handle = fileNamed('office.json');
  await mine.open(handle);
  mine.addRoom('One');
  const finish = holdWrites(handle);
  const first = mine.save();
  await until(() => handle.writes === 1);
  mine.addRoom('Two');
  const second = mine.save();
  for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(handle.writes, 1, 'the second waits for the first');
  finish();
  assert.deepEqual(await Promise.all([first, second]), ['saved', 'saved']);
  assert.ok(holds('office.json', 'One') && holds('office.json', 'Two'));
  assert.equal(mine.store.dirty, false);
});

test('looking at the file during a save does not mistake it for someone else’s change', async () => {
  const mine = tab();
  const handle = fileNamed('office.json');
  await mine.open(handle);
  mine.addRoom('Annex');
  // The check has read the file but not compared it yet when Save is pressed.
  let compare;
  const { getFile } = handle;
  handle.getFile = async () => {
    handle.getFile = getFile;
    const before = await getFile();
    await new Promise((resolve) => (compare = resolve));
    return before;
  };
  const checking = mine.check();
  await until(() => compare);
  const saving = mine.save();
  let turns = 0;
  await until(() => ++turns > 100); // a save that did not wait is done by now
  compare();
  assert.equal(await checking, 'same');
  assert.equal(await saving, 'saved');
  assert.equal(mine.workspace.fileState, 'same');
  assert.equal(mine.store.dirty, false);
});

test('a save that fails is reported, keeps the change unsaved, and can be tried again', async () => {
  const mine = tab();
  const handle = fileNamed('office.json');
  await mine.open(handle);
  mine.addRoom('Annex');
  handle.gate = Promise.reject(new Error('disk full'));
  await assert.rejects(mine.save(), /disk full/);
  assert.equal(mine.store.dirty, true);
  handle.gate = Promise.resolve();
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office.json', 'Annex'));
});

/* ---------------------------------- reopening ---------------------------------- */

/** Let the browser's working copy catch up with the site, then close the tab. */
async function leave({ store }) {
  const before = kept.get('current');
  mock.timers.tick(250);
  await until(() => kept.get('current') !== before);
  assert.equal(kept.get('current').dirty, store.dirty);
}

/** Come back later: the app starts again and restores its working copy. */
async function comeBack(allows) {
  const { handle } = kept.get('current');
  if (handle) handle.allows = allows;
  const mine = tab();
  assert.equal(await mine.workspace.restore(), true);
  return { ...mine, handle };
}

test('the tab can be closed once the working copy has the last change', async () => {
  const mine = tab();
  const isSettled = () => mine.workspace.isSettled;
  await mine.open(fileNamed('office.json'));
  assert.equal(isSettled(), false, 'it follows a moment later');
  await leave(mine);
  await until(isSettled);

  mine.addRoom('Annex');
  assert.equal(isSettled(), false);
  await leave(mine);
  mine.addRoom('Attic'); // before the browser says that the copy with the annex is there
  await new Promise((resolve) => setTimeoutNow(resolve, 20));
  assert.equal(isSettled(), false, 'that copy does not have the attic');
  await leave(mine);
  await until(isSettled);

  mine.addRoom('Cellar');
  mock.method(console, 'warn', () => {});
  globalThis.indexedDB = /** @type {any} */ ({
    open() {
      throw new Error('no room left');
    },
  });
  mock.timers.tick(250);
  await until(() => mine.workspace.copyFailed);
  assert.equal(isSettled(), false);
  mock.restoreAll();
});

test('a change is kept at once when the page goes out of sight', async () => {
  const mine = tab();
  await mine.open(fileNamed('office.json'));
  mine.addRoom('Annex');
  mine.workspace.keepNow(); // and no time passes
  await until(() => mine.workspace.isSettled);
  assert.match(kept.get('current').text, /"Annex"/);

  kept.clear();
  mine.workspace.keepNow();
  mock.timers.tick(250);
  await new Promise((resolve) => setTimeoutNow(resolve, 20));
  assert.equal(kept.size, 0, 'and it is not written again when there is nothing new');
});

test('the tab is not closed without a question while a file is being written', async () => {
  const mine = tab();
  const handle = fileNamed('office.json');
  await mine.open(handle);
  mine.addRoom('Annex');
  await leave(mine);
  await until(() => mine.workspace.isSettled);

  const release = holdWrites(handle);
  const saving = mine.save();
  await until(() => handle.writes === 1);
  assert.equal(mine.workspace.isSettled, false, 'the file does not have the annex yet');
  release();
  assert.equal(await saving, 'saved');
  assert.equal(mine.workspace.isSettled, true);
});

test('reopening notices that the file changed since the last visit', async () => {
  const before = tab();
  await before.open(fileNamed('office.json'));
  await leave(before);
  await colleagueAdds('Their Room');

  const mine = await comeBack('reading');
  assert.equal(await mine.check(), 'changed');
  assert.equal(mine.workspace.fileState, 'changed');
  assert.equal(mine.store.dirty, true, 'an older copy is not passed off as the file');
  assert.equal(await mine.save(), 'changed');
  assert.ok(holds('office.json', 'Their Room'));
});

test('a later visit still knows whether there are changes of my own to lose', async () => {
  const before = tab();
  await before.open(fileNamed('office.json'));
  await colleagueAdds('Their Room');
  assert.equal(await before.check(), 'changed');
  await leave(before);

  const untouched = await comeBack('reading');
  assert.equal(untouched.store.dirty, true, 'what is on screen is in no file');
  assert.equal((await untouched.workspace.checkFile()).edited, false, 'yet nothing is my own');

  untouched.addRoom('My Room');
  await leave(untouched);
  const mine = await comeBack('reading');
  assert.equal((await mine.workspace.checkFile()).edited, true);
});

/** A browser that cannot write to files. Returns the names of what it downloads. */
function onlyDownloads() {
  const names = [];
  const link = { click: () => names.push(link.download), remove() {}, download: '' };
  globalThis.document = /** @type {any} */ ({ createElement: () => link, body: { append() {} } });
  globalThis.window = /** @type {any} */ ({});
  return names;
}

test('a download may not have arrived, and a later visit still knows that', async () => {
  onlyDownloads();
  const before = tab();
  await before.drop(fileNamed('office.json'));
  assert.equal(before.workspace.downloaded, false, 'it is all in the file it came from');
  before.addRoom('My Room');
  assert.equal(await before.save(), 'downloaded');
  assert.equal(before.store.dirty, false);
  await leave(before);

  const mine = await comeBack();
  assert.ok(mine.shows('My Room'));
  assert.equal(mine.store.dirty, false);
  assert.equal(mine.workspace.downloaded, true);
  mine.workspace.noteArrival(false);
  assert.deepEqual([mine.store.dirty, mine.workspace.downloaded], [true, false]);
  mine.workspace.noteArrival(true);
  assert.deepEqual([mine.store.dirty, mine.workspace.downloaded], [false, false]);
  mock.timers.tick(1000); // by then the browser has what it needs, and the address is given up
});

/**
 * A browser with a sheet that hands files to other apps, as phones have it and some computers.
 * The sheet keeps what it is given, and is closed in the way that the test says.
 */
function withSheet(t, { isPhone = true } = {}) {
  const downloads = onlyDownloads();
  const sheet = { given: [], closed: Promise.resolve(), clock: 0, downloads };
  const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => Object.defineProperty(globalThis, 'navigator', own));
  const value = {
    canShare: ({ files }) => files.length === 1,
    share(data) {
      sheet.given.push(data);
      return sheet.closed;
    },
  };
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true });
  globalThis.window.matchMedia = (query) =>
    /** @type {any} */ ({ matches: query === '(pointer: coarse)' && isPhone });
  const start = performance.now() + sheetsSeen++ * 1e6; // no test is a quick tap after the last
  t.mock.method(performance, 'now', () => start + sheet.clock);
  return sheet;
}
let sheetsSeen = 1;
const wentWrong = (name) => {
  const promise = Promise.reject(new DOMException('In a test', name));
  promise.catch(() => {}); // the app hears of it later than Node wants to know
  return promise;
};

test('a phone asks where to save, and the site is saved once that is answered', async (t) => {
  const sheet = withSheet(t);
  const mine = tab();
  await mine.drop(fileNamed('office.json'));
  assert.equal(mine.workspace.fileState, 'shares');
  mine.addRoom('My Room');
  let close;
  sheet.closed = new Promise((resolve) => (close = resolve));
  const saving = mine.save();
  const [{ files, ...others }] = sheet.given; // at once: later it would not be in the click
  assert.deepEqual([files.length, files[0].name, others], [1, 'office.json', {}]);
  assert.equal(await files[0].text(), writeDocument(mine.store.doc));
  assert.equal(mine.store.dirty, true, 'while it is being asked');
  close();
  assert.equal(await saving, 'shared');
  assert.deepEqual([mine.store.dirty, mine.workspace.downloaded], [false, true]);
  assert.deepEqual(sheet.downloads, []);
});

test('nothing is saved when that question is called off, and a refusal is a download', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const sheet = withSheet(t);
  const mine = tab();
  await mine.drop(fileNamed('office.json'));
  mine.addRoom('My Room');
  sheet.closed = wentWrong('AbortError');
  assert.equal(await mine.save(), 'cancelled');
  assert.deepEqual([mine.store.dirty, mine.workspace.downloaded], [true, false]);
  assert.deepEqual(sheet.downloads, []);

  sheet.clock = 5000;
  sheet.closed = wentWrong('NotAllowedError');
  assert.equal(await mine.save(), 'downloaded');
  assert.deepEqual([mine.store.dirty, mine.workspace.downloaded], [false, true]);
  assert.deepEqual(sheet.downloads, ['office.json']);
  mock.timers.tick(1000);
});

test('a phone that never says how its sheet was closed does not get in the way', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const sheet = withSheet(t);
  const mine = tab();
  await mine.drop(fileNamed('office.json'));
  mine.addRoom('My Room');
  sheet.closed = new Promise(() => {});
  mine.save();
  assert.equal(await mine.save(), 'cancelled', 'two quick taps mean one save');
  assert.equal(sheet.given.length, 1);
  assert.equal(await mine.check(), 'none', 'the next in turn does not wait for it');
  sheet.clock = 1000;
  sheet.closed = wentWrong('InvalidStateError'); // it takes the last one to be still open
  assert.equal(await mine.save(), 'downloaded');
  assert.deepEqual(sheet.downloads, ['office.json']);
  assert.equal(mine.store.dirty, false);
  mock.timers.tick(1000);
});

test('a computer downloads, also where the browser has such a sheet', async (t) => {
  const sheet = withSheet(t, { isPhone: false });
  const mine = tab();
  await mine.drop(fileNamed('office.json'));
  assert.equal(mine.workspace.fileState, 'downloads');
  assert.equal(await mine.save(), 'downloaded');
  assert.deepEqual([sheet.given, sheet.downloads], [[], ['office.json']]);
  mock.timers.tick(1000);
});

test('reopening an unchanged file says so, with its unsaved changes still unsaved', async () => {
  const before = tab();
  await before.open(fileNamed('office.json'));
  await leave(before);
  const clean = await comeBack('reading');
  assert.equal(await clean.check(), 'same');
  assert.equal(clean.store.dirty, false);

  clean.addRoom('Not Saved Yet');
  await leave(clean);
  const mine = await comeBack('reading');
  assert.equal(await mine.check(), 'same');
  assert.ok(mine.shows('Not Saved Yet'));
  assert.equal(mine.store.dirty, true);
  assert.equal(await mine.save(), 'saved');
  assert.ok(holds('office.json', 'Not Saved Yet'));
});

test('while the browser wants a click first, the file counts as not checked', async () => {
  const before = tab();
  await before.open(fileNamed('office.json'));
  await leave(before);
  await colleagueAdds('Their Room');

  const mine = await comeBack('nothing');
  assert.equal(await mine.check(), 'unchecked');
  assert.equal(mine.workspace.fileState, 'unchecked');
  mine.handle.agrees = false;
  assert.equal(await mine.check({ ask: true }), 'unchecked');
  mine.handle.agrees = true;
  assert.equal(await mine.check({ ask: true }), 'changed');

  const straightToSave = await comeBack('nothing');
  straightToSave.addRoom('My Room');
  assert.equal(await straightToSave.save(), 'changed', 'saving checks for itself');
  assert.ok(holds('office.json', 'Their Room'));
});

test('reopening notices that the file is gone', async () => {
  const before = tab();
  await before.open(fileNamed('office.json'));
  await leave(before);
  disk.delete('office.json');
  const mine = await comeBack('reading');
  assert.equal(await mine.check(), 'missing');
  assert.equal(mine.store.dirty, true, 'the browser now holds the only copy');
});

test('a working copy from before files were compared opens with its changes, and asks', async () => {
  const before = tab();
  await before.open(fileNamed('office.json'));
  before.addRoom('Not Saved Yet');
  await leave(before);
  const { text, fileName, handle, dirty } = kept.get('current');
  kept.set('current', { text, fileName, handle, dirty });

  const mine = await comeBack('reading');
  assert.ok(mine.shows('Not Saved Yet'));
  assert.equal(await mine.check(), 'changed', 'nobody can tell, so it asks');
  assert.equal(await mine.save(), 'changed');
  assert.equal(await mine.save({ replace: true }), 'saved');
  assert.ok(holds('office.json', 'Not Saved Yet'));
});

/* ---------------------------------- a copy that no longer opens ---------------------------------- */

test('a working copy that no longer opens is kept, and the next site does not replace it', async () => {
  const broken = sample();
  broken.nodes.find((node) => node.type === 'device').attrs.role = 'gone';
  const text = JSON.stringify(broken);
  kept.set('current', { text, fileName: 'office.json', handle: null, known: null, dirty: true });

  const mine = tab();
  assert.equal(await mine.workspace.restore(), false);
  assert.equal(kept.has('current'), false, 'it is out of the way of the next site');
  const [copy] = mine.workspace.aside;
  assert.equal(copy.name, 'office.json');
  assert.equal(copy.text, text);
  assert.match(copy.issues[0], /role/i);

  mine.workspace.newSite('Warehouse');
  await leave(mine);
  const later = tab();
  assert.equal(await later.workspace.restore(), true);
  assert.equal(later.workspace.aside[0].text, text, 'it is there on the next visit too');

  await later.workspace.discardAside(later.workspace.aside[0]);
  assert.deepEqual(later.workspace.aside, []);
  assert.equal(kept.has('aside'), false);
});
