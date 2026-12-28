/** What the stylesheets have to hold to, as far as that can be told without a browser. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { LOOKS, TONES } from '../src/io/pdf.js';
import { shell } from '../src/ui/shell.js';
import { devicesPage } from '../src/ui/views/lists.js';
import { mapPage } from '../src/ui/views/map.js';
import { recordPage } from '../src/ui/views/record.js';
import { pageOf, sample, textOf } from './helpers.js';

const read = (name) => readFileSync(new URL(`../styles/${name}.css`, import.meta.url), 'utf8');

/**
 * The rules in a stylesheet, with nested ones written out in full.
 * @returns {{selector: string, within: string[], set: Record<string, string>}[]}
 *   `within` names the at-rules a rule is in, such as those for a size of window
 */
function rulesIn(css) {
  const rules = [];
  const open = [{ selector: '', within: [], set: {} }];
  for (const [, words, mark] of css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/([^{};]*)([{};])/g)) {
    const said = words.replace(/\s+/g, ' ').trim();
    const around = open.at(-1);
    if (mark === '{') {
      const rule = { selector: around.selector, within: around.within, set: {} };
      if (said.startsWith('@')) rule.within = [...around.within, said];
      else if (said.includes('&')) rule.selector = said.replaceAll('&', around.selector);
      else rule.selector = around.selector ? `${around.selector} ${said}` : said;
      open.push(rule);
      rules.push(rule);
      continue;
    }
    const [, name, value] = /^([\w-]+)\s*:\s*(.+)$/.exec(said) ?? [];
    if (name) around.set[name] = value;
    if (mark === '}') open.pop();
  }
  return rules;
}

const RULES = rulesIn(read('app'));
const TOKENS = rulesIn(read('tokens'));
const tokensRule = (selector) => TOKENS.find((rule) => rule.selector === selector);

/* ---------- panels that scroll ---------- */

/** Whether a simple selector, such as `.rail nav`, is about an element. */
function selects(selector, element) {
  const steps = selector.split(' ');
  const is = (step, one) => {
    const [, tag, rest] = /^([a-z0-9]*)((?:\.[\w-]+)*)$/.exec(step) ?? [];
    if (tag === undefined) return false; // has conditions that a drawing cannot answer
    const classes = (one.attrs.class ?? '').split(/\s+/);
    return (
      (!tag || tag === one.localName) &&
      rest
        .split('.')
        .filter(Boolean)
        .every((name) => classes.includes(name))
    );
  };
  if (!is(steps.pop(), element)) return false;
  let around = element.around;
  for (const step of steps.reverse()) {
    const at = around.findIndex((one) => is(step, one));
    if (at < 0) return false;
    around = around.slice(at + 1);
  }
  return true;
}

test('a hidden label stays in the panel that scrolls, so that nothing else can be scrolled', () => {
  const always = RULES.filter(({ within }) => !within.length);
  const has = (element, test) =>
    always.some(
      ({ selector, set }) => test(set) && selector.split(', ').some((one) => selects(one, element)),
    );
  const scrolls = ({ overflow = '', 'overflow-y': down = '' }) =>
    /auto|scroll/.test(`${overflow} ${down}`);
  const holds = ({ position = 'static' }) => position !== 'static';

  const doc = sample();
  const idx = index(doc);
  let labels = 0;
  const screen = (view, draw, id) => {
    const ctx = {
      idx,
      store: { doc, dirty: false },
      workspace: { fileName: 'a.json', fileState: 'asks' },
      ui: { filters: {}, mapZoom: 1 },
      route: { view, id },
    };
    return pageOf(shell(ctx, draw(ctx)));
  };
  for (const page of [
    screen('devices', devicesPage),
    screen('map', mapPage),
    ...doc.nodes.map(({ id }) => screen('record', (ctx) => recordPage(ctx, id), id)),
  ])
    for (const element of page.querySelectorAll('[class="sr-only"]')) {
      labels++;
      // It is placed in the nearest box that is positioned. Past a panel that scrolls, it
      // makes whatever is around that panel longer instead.
      const box = element.around.findIndex((one) => has(one, holds));
      const panel = element.around.findIndex((one) => has(one, scrolls));
      assert.ok(box >= 0 && (panel < 0 || box <= panel), `"${element.text}" gets out`);
    }
  assert.ok(labels > 100);
});

/* ---------- titles ---------- */

test('the name of every record is as large as a title, whatever typeface it is in', () => {
  /** Which of two rules wins: the one with more classes, then with more tags, then the later. */
  const weight = (selector) =>
    100 * selector.split('.').length +
    selector.split(' ').filter((step) => /^[a-z]/.test(step)).length;
  const sizeOf = (element) =>
    RULES.filter(({ within, set }) => !within.length && set['font-size'])
      .flatMap(({ selector, set }) => selector.split(', ').map((one) => [one, set['font-size']]))
      .filter(([selector]) => selects(selector, element))
      .sort(([a], [b]) => weight(a) - weight(b))
      .at(-1)?.[1];
  const doc = sample();
  const idx = index(doc);
  const ctx = { idx, store: { doc, dirty: false }, ui: { filters: {} } };
  // A port is shown on the page of its device.
  for (const { id, name } of doc.nodes.filter(({ type }) => type !== 'interface')) {
    const page = recordPage({ ...ctx, route: { view: 'record', id } }, id);
    const [title, ...others] = pageOf(page).querySelectorAll('h1');
    const [, inside] = /<h1[^>]*>([\s\S]*)<\/h1>/.exec(String(page));
    assert.deepEqual([textOf(inside).trim(), others], [name, []]);
    assert.match(sizeOf(title), /var\(--fs-display\)/, name);
  }
});

/* ---------- boxes ---------- */

test('a table in a box reaches the edges of the box and no further, in every size of window', () => {
  const own = RULES.filter(({ selector }) => selector === '.sheet');
  const sides = own.flatMap(({ set }) => set.padding ?? []);
  assert.deepEqual(sides, ['var(--inset)'], 'the distance to the edge is only set by its name');
  const inside = RULES.filter(({ selector }) => selector === '.sheet .table-wrap');
  assert.deepEqual(
    inside.map(({ set }) => set['margin-inline']),
    ['calc(var(--inset) * -1)'],
  );
});

/* ---------- paper ---------- */

/** What is set for a selector when the page is printed. */
const paper = (selector) =>
  Object.assign(
    {},
    ...RULES.filter(({ within }) => within.includes('@media print'))
      .filter((rule) => rule.selector.split(', ').includes(selector))
      .map(({ set }) => set),
  );

test('paper gets the page alone, and always in the light colors', () => {
  const print = RULES.filter(({ within }) => within.includes('@media print'));
  const hidden = print
    .filter(({ set }) => set.display === 'none !important')
    .flatMap(({ selector }) => selector.split(', '));
  const doc = sample();
  const ctx = {
    idx: index(doc),
    store: { doc, dirty: false },
    workspace: { fileName: 'a.json', fileState: 'unchecked' },
    ui: { filters: {}, mapZoom: 1, rail: true },
    route: { view: 'devices' },
  };
  const search = { state: { query: 'a', scope: 'all' }, found: null, scope: 'all' };
  let controls = 0;
  for (const page of [ctx, { ...ctx, search }].map((one) => pageOf(shell(one, ''))))
    for (const control of page.querySelectorAll('a, button, input')) {
      controls++;
      assert.ok(
        [control, ...control.around].some((part) => hidden.some((one) => selects(one, part))),
        `${control.localName} "${control.attrs['aria-label'] ?? control.text}" is printed`,
      );
    }
  assert.ok(controls > 60);
  assert.deepEqual(tokensRule("[data-theme='dark']").within, ['@media not print']);
});

/* ---------- colors ---------- */

const THEMES = {
  light: tokensRule(':root').set,
  dark: { ...tokensRule(':root').set, ...tokensRule("[data-theme='dark']").set },
};

/** A color with the tokens in it written out. */
const plain = (color, theme) =>
  color.includes('var(')
    ? plain(
        color.replace(/var\((--[\w-]+)\)/g, (_, name) => THEMES[theme][name]),
        theme,
      )
    : color;

/** How much light there is in the red, the green and the blue of a color, from 0 to 1. */
function lightIn(color) {
  if (color.startsWith('#')) {
    const hex = color.length === 4 ? color.replace(/[^#]/g, '$&$&') : color;
    return [1, 3, 5].map((at) => {
      const part = parseInt(hex.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
  }
  const [, light, chroma, hue] = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/.exec(color).map(Number);
  const angle = (hue * Math.PI) / 180;
  const [a, b] = [chroma * Math.cos(angle), chroma * Math.sin(angle)];
  const [l, m, s] = [
    [0.3963377774, 0.2158037573],
    [-0.1055613458, -0.0638541728],
    [-0.0894841775, -1.291485548],
  ].map(([byA, byB]) => (light / 100 + byA * a + byB * b) ** 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((part) => Math.min(1, Math.max(0, part)));
}

function contrast(text, ground, theme) {
  // How light a color is to the eye, from 0 to 1, as the contrast rules of the web count it.
  const [dark, light] = [text, ground]
    .map((color) => lightIn(plain(color, theme)))
    .map(([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue)
    .sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

test('text can be read on whatever it is on, in light and in dark', () => {
  const DARK = "[data-theme='dark'] ";
  const poor = [];
  const check = (text, ground, theme, where) => {
    const found = contrast(text, ground, theme);
    // Browsers round colors, so a little is kept in hand on the 4.5 that is asked for.
    if (found < 4.6) poor.push(`${where}, ${theme}: ${found.toFixed(2)}`);
  };
  for (const theme of Object.keys(THEMES))
    for (const text of ['--ink', '--dim', '--faint', '--blue-ink', '--red-ink'])
      for (const ground of ['--paper', '--surface', '--sunken'])
        check(`var(${text})`, `var(${ground})`, theme, `${text} on ${ground}`);
  // Wherever a rule sets the color of the text and of what is behind it.
  let pairs = 0;
  for (const { selector, set } of RULES) {
    const plain = /^(var\(--[\w-]+\)|#\w+)$/;
    if (!plain.test(set.color) || !plain.test(set.background)) continue;
    const inDark = RULES.find((rule) => rule.selector === `${DARK}${selector}`)?.set.color;
    pairs++;
    if (!selector.startsWith(DARK)) check(set.color, set.background, 'light', selector);
    check(inDark ?? set.color, set.background, 'dark', selector);
  }
  assert.ok(pairs >= 20, `${pairs} rules were looked at`);
  assert.deepEqual(poor, []);
});

test('the edge of a field can be seen on whatever it lies on, in light and in dark', () => {
  const edged = RULES.filter(({ set }) => /var\(--edge\)/.test(set.border ?? ''));
  for (const field of ['select', '.filter-box', '.searchbox', '.searchbar-field'])
    assert.ok(
      edged.some(({ selector }) => selector.includes(field)),
      field,
    );
  for (const theme of Object.keys(THEMES))
    for (const ground of ['var(--surface)', 'var(--paper)', 'var(--sunken)']) {
      const seen = contrast('var(--edge)', ground, theme);
      assert.ok(seen >= 3, `${theme}: ${seen.toFixed(2)} on ${ground}`);
    }
});

test('paper has no instructions for a screen on it, and nothing beside anything else', () => {
  assert.match(paper('.screen-only').display, /^none/);
  assert.equal(paper('.columns')['grid-template-columns'], 'minmax(0, 1fr)');
  const idx = index(sample());
  const switches = idx.ofType('device').filter(({ attrs }) => attrs.role === 'switch');
  const page = pageOf(recordPage({ idx, ui: {} }, switches[0].id));
  const hidden = page
    .querySelectorAll('[class]')
    .filter(({ attrs }) => attrs.class.split(' ').includes('screen-only'))
    .map(({ text }) => text.trim());
  assert.deepEqual(hidden, ['Select a port to see what it is cabled to.', 'Show them']);
});

test('a long list on paper starts under its title and has its headings on every sheet', () => {
  assert.equal(paper('.sheet')['break-inside'], undefined);
  assert.equal(paper('.sheet:not(:has(.table)):not(:has(.group))')['break-inside'], 'avoid');
  assert.equal(paper('.group')['break-inside'], 'avoid'); // the rooms on Checks
  // A browser does not repeat what sticks to the window, nor buttons. Text it does.
  assert.equal(paper('.table-fit th').position, 'static');
  assert.equal(paper('.table-fit th[data-label]::before').content, 'attr(data-label)');
  assert.equal(paper('.sort').display, 'none');
  const page = pageOf(devicesPage({ idx: index(sample()), ui: { filters: {} } }));
  const headings = page.querySelectorAll('th');
  assert.ok(headings.length >= 5);
  for (const heading of headings) {
    const [button] = heading.querySelectorAll('span');
    assert.equal(heading.attrs['data-label'], button.text.trim());
  }
});

/* ---------- columns ---------- */

test('columns of closets start level in every browser', () => {
  // Safari puts a margin between two of them at the top of a column. Others leave it out.
  const closets = RULES.filter(({ selector }) => /(^|[ +~])\.closet(:[^ ]*)?$/.test(selector));
  assert.ok(closets.some(({ set }) => set['padding-bottom']));
  assert.ok(!closets.some(({ set }) => Object.keys(set).some((name) => /^margin/.test(name))));
});

/* ---------- what is on the paper ---------- */

test('of a list that was narrowed, paper says how, and nothing about filters that are not in use', () => {
  assert.equal(RULES.find(({ selector }) => selector === '.print-only').set.display, 'none');
  assert.equal(paper('.print-only').display, 'inline');
  const [hidden] = RULES.filter(
    ({ selector, within }) =>
      within.includes('@media print') && selector.startsWith('.filters:not'),
  );
  assert.deepEqual(hidden.selector.split(', '), [
    '.filters:not(:has(.muted:not(:empty)))',
    '.filter-box:has(:placeholder-shown)',
    '.filters select:has(> :first-child:checked)',
  ]);
  assert.equal(hidden.set.display, 'none');
});

/* ---------- fingers ---------- */

test('two quick taps on a button are two taps, and do not zoom in', () => {
  // Safari takes them for that everywhere, unless told otherwise. Undo is often tapped twice.
  const quick = RULES.filter(({ set }) => set['touch-action'] === 'manipulation');
  const controls = quick.flatMap(({ selector }) => selector.split(', '));
  for (const one of ['a', 'button', 'label', 'select', 'summary'])
    assert.ok(controls.includes(one), one);
});

test('a finger that rests on a button does not mark its words', () => {
  // Safari only knows the name with the prefix.
  for (const name of ['-webkit-user-select', 'user-select']) {
    const quiet = RULES.filter(({ set }) => set[name] === 'none');
    const controls = quiet.flatMap(({ selector }) => selector.split(', '));
    for (const one of ['button', 'summary']) assert.ok(controls.includes(one), `${name}: ${one}`);
  }
});

test('what is typed in the filter of a list can be seen on a phone too', () => {
  const hidden = RULES.filter(
    ({ selector, within, set }) =>
      within.includes('@media (width < 40rem)') &&
      selector.includes('.filter-box') &&
      set.display === 'none',
  );
  assert.deepEqual(
    hidden.map(({ selector }) => selector),
    ['.filters .filter-box:has(:placeholder-shown):not(:focus-within)'],
  );
});

test('nothing looks pointed at where there is no mouse', () => {
  // A phone takes what lies under the last tap for pointed at, also when the page is new. A
  // button to delete something would light up red without anyone having touched it.
  const pointed = RULES.filter(({ selector }) => selector.includes(':hover'));
  assert.ok(pointed.length > 10);
  for (const { selector, within } of pointed)
    assert.ok(within.includes('@media (hover: hover)'), selector);
});

test('on a touch screen no rule for a wider window makes a button small again', () => {
  const touch = RULES.filter(({ within }) => within.includes('@media (pointer: coarse)'));
  const weight = (selector) => [
    (selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!is|has|not|where)[\w-]+/g) ?? []).length,
    (selector.match(/(?<![\w.#:[-])[a-z][\w-]*/g) ?? []).length,
  ];
  const outweighs = ([a, b], [c, d]) => a > c || (a === c && b > d);
  let sizes = 0;
  for (const { selector, set } of touch.filter((rule) => rule.set['min-height']))
    for (const one of selector.split(', ')) {
      sizes++;
      const last = one.split(' ').at(-1);
      const others = RULES.filter(
        (rule) =>
          !rule.within.length && rule.set['min-height'] && rule.selector.split(' ').at(-1) === last,
      );
      for (const other of others)
        if (other.selector.split(' ')[0] === one.split(' ')[0])
          assert.ok(!outweighs(weight(other.selector), weight(one)), `${other.selector} > ${one}`);
      assert.ok(parseFloat(set['min-height']) >= 2.25, one);
    }
  assert.ok(sizes >= 2);
});

test('the map looks the same in a PDF as on the page in light', () => {
  const ruleOf = (selector) =>
    RULES.find((rule) => rule.selector === `.map ${selector}`)?.set ?? {};
  /** Red, green and blue from 0 to 255. */
  const onScreen = (color) =>
    lightIn(plain(color, 'light')).map(
      (part) => 255 * (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055),
    );
  const assertSame = (hex, parts, what) => {
    const off = onScreen(hex).map((part, i) => Math.abs(part - parts[i]));
    assert.ok(Math.max(...off) < 1.5, `${what}: ${hex} is not ${parts.map(Math.round)}`);
  };
  for (const [name, look] of Object.entries(LOOKS)) {
    if (name === 'title' || name === 'note') continue; // the page has these in its bar
    const rule = { ...(look.font && ruleOf('text')), ...ruleOf(`.map-${name}`) };
    if (look.stroke) assertSame(look.stroke, onScreen(rule.stroke), `the line of ${name}`);
    assert.equal(look.width ?? 1, Number(rule['stroke-width'] ?? 1), name);
    assert.equal(look.dash ?? 0, parseFloat(rule['stroke-dasharray'] ?? '0'), name);
    if (look.font) {
      assert.equal(look.size, Number(/([\d.]+)px/.exec(rule.font ?? rule['font-size'])[1]), name);
      assert.equal(look.apart ?? 0, parseFloat(rule['letter-spacing'] ?? '0') * look.size, name);
    }
    // What can be seen through on the page is as light as that in the PDF.
    const [, solid, part] =
      /^color-mix\(in oklch, (.*) (\d+)%, transparent\)$/.exec(rule.fill) ?? [];
    if (solid)
      assertSame(
        look.fill,
        onScreen(solid).map((one) => 255 + (one - 255) * (Number(part) / 100)),
        name,
      );
    else if (look.fill && look.fill !== 'tone') assertSame(look.fill, onScreen(rule.fill), name);
  }
  for (const [tone, color] of Object.entries(TONES))
    assertSame(color, onScreen(ruleOf(`.tone-${tone} .map-mark`).fill), tone);
});
