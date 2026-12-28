/** The app as someone uses it: one click after another, in a real browser. */

import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  PHONE,
  UNFOLDED,
  back,
  buttons,
  drop,
  inBrowser,
  onlyDownloads,
  openSite,
  placeOf,
  scrollTo,
  visit,
  withSheet,
} from './browser.js';

/* ---------------------------------- keeping what is changed ---------------------------------- */

inBrowser('a site stays open until the download with its changes is there', {}, async (page) => {
  await page.run(onlyDownloads); // and nobody tells how that went
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  const rename = async (name) => {
    await page.click('.page-head [data-action="edit"]');
    await page.run(() => document.querySelector('dialog [name="name"]').select());
    await page.type(name);
    await page.click('dialog [type="submit"]');
    assert.equal(await page.text('h1'), name);
  };
  const status = () => page.text('.rail .file');
  const asks = (question) =>
    page.until(
      (wanted) => document.querySelector('dialog h2')?.innerText.startsWith(wanted),
      question,
    );
  const close = () => page.click('[data-action="close-site"]');

  await rename('Border Firewall');
  await page.click('[data-action="palette"]');
  await page.type('save');
  assert.match(await page.text('#palette-list'), /^Save as a download/, 'whatever the button says');
  await page.press('Escape');
  await close();
  await asks('Download your changes first');
  assert.deepEqual(await buttons(page), ['Discard changes', 'Cancel', 'Download, blue']);
  const [body, first] = await page.run(() =>
    ['dialog[open] h2', 'dialog[open] [data-other]'].map(
      (part) => document.querySelector(part).getBoundingClientRect().left,
    ),
  );
  assert.ok(first - body < 20, 'what loses the changes is at the left end, away from Download');
  await page.click('dialog [type="submit"]');
  await asks('Has small-dealership.json arrived');
  await page.press('Enter');
  assert.equal(await page.text('h1'), 'Border Firewall', 'Return without reading does no harm');
  assert.equal(await status(), 'Kept in this browser only');

  // Saved some time ago, and closed on another day.
  await page.click('[data-action="save"]');
  await page.until(() => /No unsaved/.test(document.querySelector('.rail .file').innerText));
  await wait(400); // the browser keeps its own copy a moment after the change
  await page.go();
  assert.equal(await status(), 'No unsaved changes');
  await close();
  await asks('Has small-dealership.json arrived');
  await page.click('dialog [type="submit"]');
  await page.until(() => document.querySelector('[data-action="load-sample"]'));
});

inBrowser('a phone saves with the sheet that asks where to', PHONE, async (page) => {
  await page.run(withSheet);
  await openSite(page);
  const shared = () => page.run(() => window.shared.splice(0));
  const isSaved = () => page.run(() => !document.querySelector('.file-dirty')); // in the menu
  const file = 'small-dealership.json';
  await visit(page, '#/r/dev-fw1');
  await page.click('.page-head [data-action="delete"]');
  await page.click('dialog [type="submit"]');
  await page.run(() => (document.querySelector('#toast').textContent = ''));
  assert.equal(await page.text('.actions [data-action="save"]'), 'Save');

  await page.run(() => (window.sheetEnds = 'AbortError'));
  await page.click('[data-action="save"]');
  assert.deepEqual(await shared(), [[file, 'click']]);
  assert.equal(await page.text('#toast'), '', 'whoever closes it knows that');
  assert.equal(await isSaved(), false);

  // The same when a question is answered with it first.
  await page.run(() => (window.sheetEnds = null));
  await page.run(() => document.querySelector('[data-action="close-site"]').click());
  await page.settle();
  assert.equal(await page.text('dialog h2'), 'Save your changes first?');
  assert.deepEqual(await buttons(page), ['Discard changes', 'Cancel', 'Save, blue']);
  await page.click('dialog [type="submit"]');
  await page.until(() => /arrived/.test(document.querySelector('dialog h2')?.innerText));
  assert.deepEqual(
    (await shared()).map(([name]) => name),
    [file],
  );
  assert.equal(await page.text('#toast'), `Done. Keep ${file} somewhere safe.`);
  assert.equal(await isSaved(), false, 'until someone says that it is there');
  assert.match(await page.text('dialog[open]'), /in Files or wherever you sent it/);
  await page.click('dialog [type="submit"]');
  await page.until(() => document.querySelector('[data-action="load-sample"]'));
});

inBrowser('the browser asks to stay only while something would be lost', {}, async (page) => {
  /** Whether closing the tab now brings up that question, or does not. */
  const asks = (wanted) => {
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    return leaving.defaultPrevented === wanted;
  };
  const status = () => page.text('.rail .file');
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  assert.ok(await page.run(asks, false), 'nothing was changed');

  const atOnce = await page.run(() => {
    const form = document.querySelector('[data-form="assign-ip"]');
    form.elements.address.value = '10.50.0.77';
    form.requestSubmit();
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    return leaving.defaultPrevented;
  });
  assert.equal(atOnce, true, 'the copy in the browser follows a moment later');
  await page.until(asks, false);
  assert.equal(await status(), 'Kept in this browser only');

  await page.click('.page-head [data-action="edit"]');
  assert.ok(await page.run(asks, false), 'nothing was typed');
  await page.type('Border Firewall');
  assert.ok(await page.run(asks, true));
  await page.click('dialog [data-close]');
  assert.ok(await page.run(asks, false));

  await page.go('#/r/dev-fw1');
  assert.match(
    await page.text('#part-addresses'),
    /10\.50\.0\.77/,
    'it is there on the next visit',
  );
  assert.equal(await status(), 'Kept in this browser only');
  await page.until(asks, false);

  // Another tab changes its site, and the browser keeps that one instead.
  await page.run(() => new BroadcastChannel('sitegraph').postMessage('changed'));
  await page.until(asks, true);
  assert.equal(await status(), 'Unsaved changes');
});

inBrowser('a change is kept when the phone is put away right after it', PHONE, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  await page.run(() => {
    const later = window.setTimeout; // a page that sleeps does nothing a moment later
    window.setTimeout = (work, ms) => (ms === 250 ? 0 : later(work, ms));
    const form = document.querySelector('[data-form="assign-ip"]');
    form.elements.address.value = '10.50.0.77';
    form.requestSubmit();
    Object.defineProperty(document, 'hidden', { value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.until(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await page.go('#/r/dev-fw1');
  assert.match(await page.text('#part-addresses'), /10\.50\.0\.77/);
});

inBrowser('a copy that the browser cannot keep is not said to be kept', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  /** Make one change, and wait for what is said about it without making another. */
  const change = async (address, said) => {
    await page.click('[data-form="assign-ip"] input');
    await page.type(address);
    await page.press('Enter');
    await page.until(
      (wanted) => document.querySelector('.rail .site').innerText.replace(/\s+/g, ' ') === wanted,
      `Prairie Marsh Motors ${said}`,
    );
  };
  await change('10.50.0.77', 'Kept in this browser only');
  await page.run(() => {
    window.put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => {
      throw new Error('no room left');
    };
  });
  const failed = 'Unsaved changes This browser could not keep a copy. Save now.';
  await change('10.50.0.78', failed);
  await page.run(() => void (IDBObjectStore.prototype.put = window.put));
  await change('10.50.0.79', 'Kept in this browser only');
});

inBrowser('one tap on Done is enough after typing', PHONE, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  await page.click('.page-head [data-action="edit"]');
  await page.run(() => document.querySelector('dialog [name="name"]').select());
  await page.type('Border Firewall');
  assert.deepEqual(await buttons(page), ['Cancel', 'Done, blue']);
  // The tap first takes the keyboard from the field, and the form hears that it was changed.
  // Safari then forgets the tap when the button has been written anew under the finger.
  const heard = await page.run(() => {
    const written = new MutationObserver(() => {});
    const everything = { attributes: true, childList: true, characterData: true, subtree: true };
    written.observe(document.querySelector('dialog footer'), everything);
    let changes = 0;
    document.addEventListener('change', () => (changes += 1), { once: true });
    /** @type {HTMLElement} */ (document.activeElement).blur();
    return { changes, written: written.takeRecords().length };
  });
  assert.deepEqual(heard, { changes: 1, written: 0 });
  await page.click('dialog [type="submit"]');
  assert.equal(await page.text('h1'), 'Border Firewall');
});

inBrowser('a form has Close until something in it is changed, and then Done', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  const edit = () => page.click('.page-head [data-action="edit"]');
  const isOpen = () => page.run(() => Boolean(document.querySelector('dialog[open]')));
  const rename = async (name) => {
    await page.run(() => document.querySelector('dialog [name="name"]').select());
    await page.type(name);
  };
  const clickBeside = async () => {
    for (const type of ['mousePressed', 'mouseReleased'])
      await page.tell('Input.dispatchMouseEvent', {
        ...{ type, x: 3, y: 3, button: 'left', clickCount: 1 },
      });
    await page.settle();
  };
  const changed = ['Cancel', 'Done, blue'];
  await page.run(() => document.querySelector('#toast').replaceChildren());

  await edit();
  assert.deepEqual(await buttons(page), ['Close']);
  await rename('Border Firewall');
  assert.deepEqual(await buttons(page), changed);
  await rename('PMM Edge Firewall');
  assert.deepEqual(await buttons(page), ['Close'], 'it says what it said before');
  await page.press('Enter');
  assert.equal(await isOpen(), false);
  assert.equal(await page.text('#toast'), '', 'nothing was done, so nothing is said');
  assert.equal(await page.text('.rail .file'), 'No unsaved changes');

  await edit();
  await clickBeside();
  assert.equal(await isOpen(), false);
  await edit();
  await rename('Border Firewall');
  await clickBeside();
  assert.equal(await isOpen(), true, 'what was typed is not lost to a stray click');
  await page.click('dialog [data-close]');
  assert.equal(await page.text('h1'), 'PMM Edge Firewall');

  // What is not a number reads as nothing at all, and that is what was there before.
  await page.click('.port');
  await page.click('[data-action="edit"][data-id^="if-"]');
  assert.deepEqual(await buttons(page), ['Close']);
  await page.run(() => document.querySelector('dialog [type="number"]').focus());
  await page.type('e');
  assert.deepEqual(await buttons(page), changed);
  await page.press('Escape');

  await edit();
  await rename('Border Firewall');
  await page.click('dialog [type="submit"]');
  assert.equal(await page.text('h1'), 'Border Firewall');
  assert.equal(await page.text('.rail .file'), 'Kept in this browser only');
  assert.equal(await page.text('[data-action="save"]'), 'Save', 'which is for the file');
});

inBrowser('a spreadsheet is not opened, whether a site is open or not', {}, async (page) => {
  const said = 'stock.csv was not opened. SiteGraph opens its own site files, which end in .json.';
  const dropOne = () => drop(page, 'stock.csv', 'Name\nKiosk 1\n');
  await dropOne();
  assert.equal(await page.text('#toast'), said);

  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  await page.click('[data-form="assign-ip"] input');
  await page.type('10.50.0.77');
  await page.press('Enter');
  assert.equal(await page.text('.rail .file'), 'Kept in this browser only');
  await page.run(() => document.querySelector('#toast').replaceChildren());
  await dropOne();
  assert.equal(await page.text('#toast'), said);
  const asked = () => document.querySelectorAll('dialog[open]').length;
  assert.equal(await page.run(asked), 0, 'nobody is asked to save first, for nothing');
  assert.equal(await page.text('h1'), 'PMM Edge Firewall');

  // A form lies over the page, so it is said in there. A site file has to wait for the form.
  await page.click('.page-head [data-action="edit"]');
  await dropOne();
  assert.equal(await page.text('.dialog-errors'), said);
  await drop(page, 'other.json', '{}');
  assert.match(await page.text('.dialog-errors'), /^Close this first, then drop/);
  assert.equal(await page.run(asked), 1);
});

inBrowser('a file that is chosen opens in Safari as well', {}, async (page) => {
  await page.run(onlyDownloads);
  await page.tell('Page.setInterceptFileChooserDialog', { enabled: true }); // so no window opens
  const isAsking = (yes) =>
    page.until((so) => Boolean(document.querySelector('body > input[type="file"]')) === so, yes);
  const ask = async () => {
    await page.click('[data-action="open-file"]');
    // Safari never tells what was chosen in one that is not part of the page.
    await isAsking(true);
  };
  await ask();
  await page.run(() =>
    document.querySelector('input[type="file"]').dispatchEvent(new Event('cancel')),
  );
  await isAsking(false);
  assert.match(await page.text('h1'), /^One site/, 'nothing was chosen');

  await ask();
  const { root } = await page.tell('DOM.getDocument');
  const { nodeId } = await page.tell('DOM.querySelector', {
    ...{ nodeId: root.nodeId, selector: 'input[type="file"]' },
  });
  const file = fileURLToPath(new URL('./fixtures/small-dealership.json', import.meta.url));
  await page.tell('DOM.setFileInputFiles', { files: [file], nodeId });
  await page.until(() => document.querySelector('.site-name'));
  assert.equal(await page.text('#toast'), 'Opened small-dealership.json');
  await isAsking(false);
});

inBrowser('something dropped that is no file gets an answer', {}, async (page) => {
  const dropNothing = () =>
    page.run(() =>
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: new DataTransfer() })),
    );
  await page.run(() => document.dispatchEvent(new DragEvent('dragstart')));
  await dropNothing();
  assert.equal(await page.text('#toast'), '', 'a link of the page itself was let go');
  await page.run(() => document.dispatchEvent(new DragEvent('dragend')));
  await dropNothing();
  assert.match(await page.text('#toast'), /^No file came with that\./);
});

inBrowser(
  'another device of the same kind is added from the one that is there',
  PHONE,
  async (page) => {
    await openSite(page);
    await visit(page, '#/r/dev-sw-poe1');
    const ports = () => page.run(() => document.querySelectorAll('.port').length);
    const many = await ports();
    await page.click('.page-head [data-action="duplicate"]');
    assert.equal(await page.text('dialog h2'), 'Duplicate Main PoE Switch');
    assert.match(await page.text('dialog .hint'), new RegExp(`${many} ports come along`));
    const headings = await page.run(() =>
      [...document.querySelectorAll('dialog fieldset')]
        .filter((part) => part.offsetHeight)
        .map((part) => [
          part.querySelector('legend, h3').innerText,
          [...part.querySelectorAll('.field, button')].some((inside) => inside.offsetHeight),
        ]),
    );
    assert.ok(headings.length > 3);
    assert.deepEqual(
      headings.filter(([, isUsed]) => !isUsed),
      [],
      'no heading has nothing under it',
    );
    await page.click('dialog [type="submit"]');
    assert.equal(await page.text('h1'), 'Main PoE Switch 2');
    assert.equal(await ports(), many);
  },
);

inBrowser('the name of a copy is replaced by what is typed', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-sw-poe1');
  await page.click('.page-head [data-action="duplicate"]');
  await page.type('Spare Switch');
  await page.press('Enter');
  assert.equal(await page.text('h1'), 'Spare Switch');
  await page.click('[data-action="undo"]');
  assert.equal(await page.text('h1'), 'That record is gone');
});

/* ---------------------------------- finding the way back ---------------------------------- */

inBrowser(
  'a page is found where it was left, the first one as well',
  { height: 500 },
  async (page) => {
    await openSite(page);
    await wait(400); // the copy that the browser keeps is written a moment after a change
    for (const first of ['', '#/', '#/places']) {
      await page.go(first);
      await page.until(() => document.querySelector('.main'));
      await scrollTo(page, '.main', { top: 200 });
      await visit(page, '#/devices');
      assert.equal((await placeOf(page, '.main')).top, 0);
      await scrollTo(page, '.main', { top: 900 });
      await back(page, first);
      assert.equal((await placeOf(page, '.main')).top, 200, first);
    }
  },
);

inBrowser(
  'a page that a search was opened on is as it was before, once that is over',
  { width: 900, height: 500, phone: true },
  async (page) => {
    await openSite(page);
    const search = async (words) => {
      await page.click('[data-action="search-open"]');
      await page.type(words);
    };
    await visit(page, '#/map');
    for (let i = 0; i < 4; i += 1)
      await page.click('[data-action="map-zoom"][aria-label="Zoom in"]');
    await scrollTo(page, '.map-frame', { left: 300, top: 60 });
    const map = await placeOf(page, '.map-frame');
    assert.deepEqual(map, { left: 300, top: 60 });
    await search('printer');
    assert.equal(await page.text('h1'), 'Search');
    await page.press('Escape');
    assert.deepEqual(await placeOf(page, '.map-frame'), map);

    // A list is narrowed where it is, and read from its top.
    await visit(page, '#/devices');
    await scrollTo(page, '.main', { top: 900 });
    await search('switch');
    assert.equal((await placeOf(page, '.main')).top, 0);
    assert.equal(await page.run(() => document.querySelectorAll('tbody tr').length), 3);
    await page.click('tbody a');
    await back(page, '#/devices');
    assert.equal(await page.run(() => document.querySelector('#site-search').value), 'switch');
    await page.press('Escape');
    assert.equal((await placeOf(page, '.main')).top, 900);
  },
);

inBrowser('a page opens when the browser will not number it as well', {}, async (page) => {
  // After too many in a short time Chrome ignores the next ones, and Safari throws.
  await openSite(page);
  await page.run(() => {
    history.replaceState = () => {};
  });
  await visit(page, '#/devices');
  assert.equal(await page.text('h1'), '43 devices');
  await page.run(() => {
    history.replaceState = () => {
      throw new Error('too many');
    };
  });
  await visit(page, '#/places');
  assert.equal(await page.text('h1'), 'Places');
});

inBrowser('a port that was open is open again on the way back', {}, async (page) => {
  await openSite(page);
  const chosen = () => page.text('.port[aria-selected="true"]');
  await visit(page, '#/r/dev-sw-poe1');
  await page.click('.port:nth-child(3)');
  assert.equal(await chosen(), '3');
  await page.click('.port-panel a[href^="#/r/if-"]');
  assert.notEqual(await chosen(), '3');
  await back(page, '#/r/dev-sw-poe1');
  assert.equal(await chosen(), '3');
});

inBrowser('a list with nothing left can be brought back at once', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/devices');
  const rows = () => page.run(() => document.querySelectorAll('tbody tr').length);
  const all = await rows();
  await page.click('#filter-devices');
  await page.type('no such thing');
  assert.equal(await rows(), 0);
  await page.click('[data-action="show-all"]');
  assert.equal(await rows(), all);
  assert.equal(await page.run(() => document.querySelector('#filter-devices').value), '');
});

/* ----------------------------------- a menu that is open ----------------------------------- */

inBrowser(
  'a tap on the sign beside an address copies it, and opens nothing',
  PHONE,
  async (page) => {
    await openSite(page);
    const device = '#/r/dev-prt-office';
    await visit(page, device);
    const tap = async (selector) => {
      const at = await page.run((wanted) => {
        const element = document.querySelector(wanted);
        element.scrollIntoView({ block: 'center' });
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left + width / 2, top + height / 2];
      }, selector);
      await page.touch([[at]]);
    };
    const copied = () => page.run(() => window.copied.splice(0));
    const place = () => page.run(() => location.hash);
    for (const [part, text] of [
      ['addresses', '10.50.40.50'],
      ['details', '00:1A:2B:3C:4D:01'],
    ]) {
      await tap(`#part-${part} [data-text="${text}"]`);
      assert.deepEqual(await copied(), [text]);
      assert.equal(await page.text('#toast'), `Copied ${text}`);
    }
    assert.equal(await place(), device);

    // A browser can refuse, and has nothing to copy with in a page that is not safe from others.
    await page.run(() => {
      navigator.clipboard.writeText = async () => {
        throw new DOMException('Not now', 'NotAllowedError');
      };
    });
    await tap('#part-addresses .copy');
    assert.match(await page.text('#toast'), /^The browser would not copy it\. Select/);
    await tap('#part-addresses a');
    assert.equal(await place(), '#/r/ip-dev-prt-office', 'the address itself still opens');
    await page.run(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await page.run(() => (document.querySelector('#toast').textContent = ''));
    await tap('h1 .copy');
    assert.match(await page.text('#toast'), /^The browser would not copy it\. Select/);
  },
);

inBrowser('a tap beside an open menu closes it and opens nothing', UNFOLDED, async (page) => {
  await openSite(page);
  await visit(page, '#/devices');
  const isOpen = () => page.run(() => Boolean(document.querySelector('.menu:popover-open')));
  const tapOn = async (selector) => {
    const at = await page.run((wanted) => {
      const { left, bottom } = document.querySelector(wanted).getBoundingClientRect();
      return [left + 20, bottom - 10];
    }, selector);
    await page.touch([[at]]);
  };
  const row = 'tbody tr:nth-child(4)'; // it starts to the left of the menu
  for (const menu of ['add-menu', 'columns-menu']) {
    await tapOn(`[popovertarget="${menu}"]`);
    assert.equal(await isOpen(), true, menu);
    await tapOn(row);
    assert.equal(await isOpen(), false, menu);
    assert.equal(await page.run(() => location.hash), '#/devices');
  }

  const isTyping = () => page.run(() => document.activeElement.id === 'filter-devices');
  await tapOn('[popovertarget="columns-menu"]');
  await tapOn('#filter-devices');
  assert.equal(await isTyping(), false, 'and no keyboard comes up');
  await tapOn('#filter-devices');
  assert.equal(await isTyping(), true);
  await page.run(() => document.activeElement.blur());

  await tapOn('[popovertarget="add-menu"]');
  await tapOn('#add-menu button');
  assert.equal(await page.text('dialog[open] h2'), 'Add device', 'what is in the menu works');
  await page.press('Escape');

  await tapOn(row);
  assert.match(await page.run(() => location.hash), /^#\/r\/dev-/, 'and so does a tap without one');
});

inBrowser(
  'light and dark go along with the computer, until someone wants the other',
  {},
  async (page) => {
    /** Set the computer to light or dark, and let the page hear of it. */
    const system = async (value) => {
      const heard = page.run(
        (dark) =>
          new Promise((done) => {
            const query = matchMedia('(prefers-color-scheme: dark)');
            if (query.matches === dark) done();
            else query.addEventListener('change', () => done(), { once: true });
          }),
        value === 'dark',
      );
      const features = [
        { name: 'prefers-color-scheme', value },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ];
      await page.tell('Emulation.setEmulatedMedia', { features });
      await heard;
    };
    const shown = () => page.run(() => document.documentElement.dataset.theme);
    await openSite(page);
    await system('light');
    assert.equal(await shown(), 'light');
    await system('dark'); // in the evening, with the page still open
    assert.equal(await shown(), 'dark');

    await page.click('[data-action="toggle-theme"]');
    assert.equal(await shown(), 'light');
    await system('light');
    await system('dark');
    assert.equal(await shown(), 'light', 'what someone chose stays');
    await page.go();
    assert.equal(await shown(), 'light', 'and is there on the next visit');

    await openSite(page);
    await page.click('[data-action="toggle-theme"]');
    assert.equal(await shown(), 'dark');
    await system('light');
    assert.equal(await shown(), 'light', 'back at what the computer has, it goes along again');
  },
);

/* --------------------------------- what is made from the site --------------------------------- */

inBrowser('on a phone every export goes to the sheet as well', PHONE, async (page) => {
  await page.run(withSheet);
  await openSite(page);
  await visit(page, '#/export');
  const kinds = await page.run(() =>
    [...document.querySelectorAll('[data-action="export"]')].map(({ dataset }) => dataset.kind),
  );
  await page.run(() => (document.querySelector('#toast').textContent = ''));
  for (const kind of kinds) await page.click(`[data-kind="${kind}"]`);
  const name = 'small-dealership';
  assert.deepEqual(
    await page.run(() => window.shared),
    [
      ...[`${name}.json`, `${name}-map.pdf`, `${name}.xlsx`, `${name}-csv.zip`],
      ...[`${name}.cypher`, `${name}.md`],
    ].map((file) => [file, 'click']),
  );
  assert.equal(await page.text('#toast'), '', 'the phone says enough');
});

inBrowser('the map can be had as a PDF, once there is something on it', {}, async (page) => {
  await page.run(withSheet); // a computer can have one, and still downloads
  await page.run(() => {
    window.made = [];
    URL.createObjectURL = (blob) => {
      window.made.push(blob);
      return '#';
    };
    HTMLAnchorElement.prototype.click = function () {
      window.made.push(this.download);
    };
  });
  const make = async (kind) => {
    await visit(page, '#/export');
    await page.click(`[data-action="export"][data-kind="${kind}"]`);
    return page.run(async () => {
      const [blob, name] = window.made.splice(0);
      return blob && [name, blob.type, (await blob.text()).slice(0, 8)];
    });
  };

  await page.click('[data-action="new-site"]');
  await page.type('Corner Shop');
  await page.click('dialog [type="submit"]');
  assert.equal(await make('pdf'), undefined);
  assert.equal(await page.text('#toast'), 'The map is still empty. Add devices first.');

  await visit(page, '#/devices');
  await page.click('.page [data-action="add"]');
  await page.type('Front Switch');
  await page.click('dialog [type="submit"]');
  // An iPhone that is told it is a PDF opens it in place of the app, and it puts .txt behind the
  // name of what is said to be text. So neither is said.
  const plain = 'application/octet-stream';
  assert.deepEqual(await make('pdf'), ['corner-shop-map.pdf', plain, '%PDF-1.4']);
  assert.deepEqual((await make('cypher')).slice(0, 2), ['corner-shop.cypher', plain]);
  assert.deepEqual(await page.run(() => window.shared), []);
});
