/**
 * The app in a real browser, for what cannot be told without one: a click, a key, going back,
 * where something is on the screen. It uses the Chrome or Edge that is on this computer, out
 * of sight, with an empty profile and without a network. Where there is none, the tests that
 * need it are skipped. CHROME=/path/to/it names another one.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { serve } from '../tools/serve.mjs';

const CHROME = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((path) => path && existsSync(path));

/** Start a browser, and a server for the app. */
async function start() {
  const server = serve(fileURLToPath(new URL('..', import.meta.url)), 0);
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const profile = mkdtempSync(join(tmpdir(), 'sitegraph-test-'));
  const chrome = spawn(
    CHROME,
    [
      '--headless',
      '--remote-debugging-pipe',
      `--user-data-dir=${profile}`,
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
      '--use-mock-keychain',
      '--no-first-run',
      // A computer with a mouse, also where there is none, as on a build machine. A test of a
      // phone asks for touch, and that takes over.
      '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const [, , , orders, answers] = chrome.stdio;
  const waiting = new Map();
  const listeners = new Set();
  let rest = '';
  answers.setEncoding('utf8').on('data', (part) => {
    const messages = (rest + part).split('\0');
    rest = messages.pop();
    for (const message of messages.map((text) => JSON.parse(text))) {
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
      if (message.method) for (const listener of listeners) listener(message);
    }
  });
  orders.on('error', () => {}); // then it is gone, which is seen below
  let last = 0;
  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((resolve, reject) => {
      last += 1;
      waiting.set(last, ({ result, error }) =>
        error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result),
      );
      orders.write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`);
    });
  const gone = once(chrome, 'exit').catch(() => {}); // or it never came
  const isUp = await Promise.race([
    send('Browser.getVersion').then(() => true),
    gone.then(() => false),
    wait(20_000, false, { ref: false }),
  ]);
  return {
    ...{ address: `http://localhost:${port}/`, send, listeners, isUp },
    async stop() {
      server.close();
      server.closeAllConnections();
      chrome.kill();
      await gone;
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    },
  };
}

let starting = null; // once a test needs it
after(async () => (await starting)?.stop());

/** Take away what Safari and Firefox do not have: a way to save to a file in place. */
export const onlyDownloads = () => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
};

/**
 * What the app copies ends up in a list here, and not in what someone at this computer last
 * copied. There is no sheet to share with either, until a test asks for one.
 */
const standIns = () => {
  window.copied = [];
  const clipboard = { writeText: async (text) => void window.copied.push(text) };
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  delete Navigator.prototype.canShare;
  delete Navigator.prototype.share;
};

/**
 * The sheet that a phone hands files to other apps with, and some computers as well. It keeps the
 * names of what it is given and whether that was right in a click, and `window.sheetEnds` is what
 * goes wrong with the next one. Run it in the page before a site is opened.
 */
export const withSheet = () => {
  window.shared = [];
  window.sheetEnds = null;
  let times = 0;
  navigator.canShare = ({ files }) => files.length === 1;
  navigator.share = async ({ files: [file], ...others }) => {
    times += 1;
    window.shared.push([file.name, window.event?.type, ...Object.keys(others)]);
    if (window.sheetEnds) throw new DOMException('In a test', window.sheetEnds);
  };
  // Two taps a moment apart mean one, and nobody in a test wants to wait.
  const now = performance.now.bind(performance);
  performance.now = () => now() + times * 1000;
};

/** A window of its own, that shares nothing with those of other tests. */
async function openPage(browser, { width = 1280, height = 800, phone = false }) {
  const { address, send, listeners } = browser;
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const tell = (method, params) => send(method, params, sessionId);

  /** What went wrong in the page without anyone having been told. */
  const errors = [];
  const listener = ({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error')
      errors.push(params.args.map(({ value, description }) => value ?? description).join(' '));
  };
  listeners.add(listener);
  await tell('Runtime.enable');
  await tell('Page.enable');
  const resize = (wide, high) =>
    tell('Emulation.setDeviceMetricsOverride', {
      ...{ width: wide, height: high, mobile: phone },
      deviceScaleFactor: 1,
    });
  await resize(width, height);
  await tell('Emulation.setTouchEmulationEnabled', { enabled: phone });
  // A phone cannot write to files. One without a sheet to share with can only download, and
  // that is a longer word than Save.
  for (const change of [standIns, ...(phone ? [onlyDownloads] : [])])
    await tell('Page.addScriptToEvaluateOnNewDocument', { source: `(${change})()` });
  // Nothing glides, so there is nothing to wait for.
  const features = [{ name: 'prefers-reduced-motion', value: 'reduce' }];
  await tell('Emulation.setEmulatedMedia', { features });
  await tell('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId });

  /** Run a function in the page. It sees the page and its arguments, and nothing from here. */
  const run = async (work, ...values) => {
    const { result, exceptionDetails } = await tell('Runtime.evaluate', {
      expression: `(${work})(...${JSON.stringify(values)})`,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
    return result.value;
  };
  const until = async (isSo, ...values) => {
    for (let i = 0; i < 150; i += 1) {
      if (await run(isSo, ...values)) return;
      await wait(20);
    }
    throw new Error(`Still not so after three seconds: ${isSo} ${JSON.stringify(values)}`);
  };
  let visits = 0;
  /** Let the page answer: to the click itself, then to the new address, then on the screen. */
  const settle = () =>
    run(
      () =>
        new Promise((done) => {
          setTimeout(() => requestAnimationFrame(() => setTimeout(done)), 10);
        }),
    );

  return {
    run,
    until,
    settle,
    tell,
    errors,
    async resize(wide, high = height) {
      await resize(wide, high);
      await settle();
    },
    /** Another visit. A browser stays on the page when only what follows the # is new. */
    async go(hash = '') {
      visits += 1;
      await tell('Page.navigate', { url: `${address}?visit=${visits}${hash}` });
      // The fonts as well: until they are there, the words are in another face and of another
      // width, and a click that was aimed at one button lands on the one beside it.
      await until(() => {
        void document.body?.offsetWidth; // a layout, which is what asks for the fonts
        const drawn = document.readyState === 'complete' && document.querySelector('h1');
        return drawn && document.fonts.status === 'loaded';
      });
    },
    /** A click with the mouse on what is there, brought into view first when it is not. */
    async click(selector) {
      const at = await run((wanted) => {
        const element = document.querySelector(wanted);
        if (!element?.offsetWidth) throw new Error(`There is nothing to click for ${wanted}`);
        element.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const { left, top, width: wide, height: high } = element.getBoundingClientRect();
        return { x: left + wide / 2, y: top + high / 2 };
      }, selector);
      for (const type of ['mousePressed', 'mouseReleased'])
        await tell('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
      await settle();
    },
    /**
     * Fingers on the screen: step by step, where each of them is. One that is no longer there
     * was let go, and in the end all of them are.
     */
    async touch(steps, { rest = 0 } = {}) {
      let before = 0;
      for (const points of [...steps, []]) {
        if (!points.length) await wait(rest);
        const type =
          points.length > before ? 'touchStart' : points.length ? 'touchMove' : 'touchEnd';
        await tell('Input.dispatchTouchEvent', {
          type,
          touchPoints: points.map(([x, y], id) => ({ x, y, id })),
        });
        before = points.length;
      }
      await settle();
    },
    async type(text) {
      await tell('Input.insertText', { text });
      await settle();
    },
    async press(key, { shift = false, times = 1 } = {}) {
      const code = { Tab: 9, Enter: 13, Escape: 27, ArrowRight: 39 }[key];
      const text = key === 'Enter' ? '\r' : undefined;
      for (let i = 0; i < times; i += 1)
        for (const type of ['keyDown', 'keyUp'])
          await tell('Input.dispatchKeyEvent', {
            ...{ type, key, text },
            ...{ code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 },
          });
      await settle();
    },
    /** What can be read in a part of the page. */
    text: (selector) =>
      run(
        (wanted) => document.querySelector(wanted)?.innerText.replace(/\s+/g, ' ') ?? '',
        selector,
      ),
    async close() {
      listeners.delete(listener);
      await send('Target.disposeBrowserContext', { browserContextId });
    },
  };
}

/**
 * A test that has a page of the app to itself. It also fails when the app logs an error.
 * @param {string} name
 * @param {{width?: number, height?: number, phone?: boolean}} size
 * @param {(page: Awaited<ReturnType<typeof openPage>>) => Promise<void>} body
 */
export function inBrowser(name, size, body) {
  const skip = CHROME ? false : 'there is no Chrome on this computer';
  test(name, { skip, timeout: 30_000 }, async (t) => {
    const browser = await (starting ??= start());
    if (!browser.isUp) return t.skip('the browser did not start');
    const page = await openPage(browser, size);
    try {
      await page.go();
      await body(page);
      assert.deepEqual(page.errors, []);
    } finally {
      await page.close();
    }
  });
}

/* ---------------------------------- using the app ---------------------------------- */

export const drop = (page, name, text) =>
  page.run(
    (called, content) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([content], called));
      document.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true }));
    },
    name,
    text,
  );

export const PHONE = { width: 390, height: 780, phone: true };
/** An iPhone Duo that is open, and the same one turned upright. */
export const UNFOLDED = { width: 951, height: 537, phone: true };
export const UPRIGHT = { width: 669, height: 819, phone: true };
export const ON_ITS_SIDE = { width: 874, height: 292, phone: true };
const SITE = readFileSync(new URL('./fixtures/small-dealership.json', import.meta.url), 'utf8');

export const openSite = async (page) => {
  await drop(page, 'small-dealership.json', SITE);
  await page.until(() => document.querySelector('.site-name'));
};

/** The buttons under the form on top, from left to right, and which of them is blue. */
export const buttons = (page) =>
  page.run(() =>
    [...[...document.querySelectorAll('dialog[open]')].at(-1).querySelectorAll('footer button')]
      .filter((button) => button.offsetWidth)
      .map((button) => `${button.innerText}${button.matches('.btn-primary') ? ', blue' : ''}`),
  );

/** Go somewhere by its address, the way a link does. */
export const visit = async (page, hash) => {
  await page.run((to) => void (location.hash = to), hash);
  await page.settle();
};

export const back = async (page, hash) => {
  await page.run(() => history.back());
  await page.until((to) => location.hash === to, hash);
  await page.settle();
};

export const scrollTo = (page, selector, place) =>
  page.run((wanted, to) => document.querySelector(wanted).scrollTo(to), selector, place);

export const placeOf = (page, selector) =>
  page.run((wanted) => {
    const { scrollLeft, scrollTop } = document.querySelector(wanted);
    return { left: scrollLeft, top: scrollTop };
  }, selector);

export const choose = async (page, selector, value) => {
  // A dialog opens a moment after the click that asks for it, and longer after on a slow machine.
  await page.until((wanted) => !!document.querySelector(wanted), selector);
  await page.run(
    (wanted, to) => {
      const field = document.querySelector(wanted);
      field.focus();
      field.value = to;
      for (const type of ['input', 'change'])
        field.dispatchEvent(new Event(type, { bubbles: true }));
    },
    selector,
    value,
  );
  await page.settle();
};
