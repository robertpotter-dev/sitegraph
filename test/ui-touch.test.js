/** A phone or a tablet: its keyboard, its taps, and what it does to things that are typed. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { focusClicked, watchForKeys } from '../src/ui/focus.js';
import { cableForm, connectForm, recordForm } from '../src/ui/forms.js';
import { underKeyboard } from '../src/ui/touch-keyboard.js';
import { devicesPage } from '../src/ui/views/lists.js';
import { recordPage } from '../src/ui/views/record.js';
import { searchBar } from '../src/ui/views/search.js';
import { named, pageOf, sample } from './helpers.js';

/* ---------- the keyboard on the screen ---------- */

const seen = (height, offsetTop = 0, scale = 1) => ({ scale, height, offsetTop });

test('what sits at the bottom of the window moves above the keyboard, and back', () => {
  assert.deepEqual(underKeyboard(seen(844), 844, false), { covered: 0, slid: false });
  assert.deepEqual(underKeyboard(seen(508), 844, true), { covered: 336, slid: false });
  assert.deepEqual(underKeyboard(seen(507.6), 844, true), { covered: 336, slid: false });
  assert.deepEqual(underKeyboard(seen(845), 844, true), { covered: 0, slid: false });
});

test('a page that the phone slid up goes back for what moves by itself, and only for that', () => {
  assert.deepEqual(underKeyboard(seen(508, 200), 844, true), { covered: 336, slid: true });
  // A field in the page stays where the phone put it. Part of the bottom can be seen then.
  assert.deepEqual(underKeyboard(seen(508, 200), 844, false), { covered: 136, slid: false });
});

test('zooming in with two fingers is not taken for a keyboard', () => {
  assert.deepEqual(underKeyboard(seen(422, 100, 2), 844, true), { covered: 0, slid: false });
});

/* ---------- taps ---------- */

const PANEL = `<main id="main" tabindex="-1"><section id="part-port" tabindex="-1">
  <button data-action="edit"><svg><path d="M0 0" /></svg></button><p class="note">Words</p>
</section></main>`;

test('a button that is tapped has the keyboard, so that it goes back there after a dialog', () => {
  const page = pageOf(PANEL);
  const [button] = page.querySelectorAll('button');
  const [icon] = page.querySelectorAll('path');
  const [words] = page.querySelectorAll('p');
  page.activeElement = page.getElementById('part-port'); // where Safari leaves it
  focusClicked({ target: words, detail: 1 }, page);
  assert.equal(page.activeElement.id, 'part-port', 'there is nothing to press there');
  focusClicked({ target: icon, detail: 0 }, page);
  assert.equal(page.activeElement.id, 'part-port', 'it was pressed by code');
  focusClicked({ target: icon, detail: 1 }, page);
  assert.equal(page.activeElement, button);
});

test('the ring around what has the keyboard is for someone who uses one', () => {
  const page = new EventTarget();
  const marks = new Set();
  const documentElement = {
    toggleAttribute: (name, on) => void (on ? marks.add(name) : marks.delete(name)),
  };
  watchForKeys(Object.assign(page, { documentElement }));
  page.dispatchEvent(new Event('pointerdown'));
  assert.deepEqual([...marks], ['data-pointed']);
  page.dispatchEvent(new Event('keydown'));
  assert.deepEqual([...marks], []);
});

/* ---------- typing ---------- */

test('a phone leaves names, numbers and addresses the way they are typed', () => {
  // It would write "Pmm-sw-01" and "gi1/0/1", or make words out of them.
  const doc = sample();
  const idx = index(doc);
  const sw = named(doc, 'Core Switch');
  const cabled = idx.portsOf(sw.id).find(({ id }) => idx.linkOf(id));
  const free = idx.portsOf(sw.id).find(({ id }) => !idx.linkOf(id));
  const markup = [
    recordForm(idx, 'device', sw),
    recordForm(idx, 'interface', cabled),
    cableForm(doc, idx.linkOf(cabled.id).edge),
    connectForm(idx, sw, [free]),
    recordPage({ idx, ui: {} }, sw.id),
    devicesPage({ idx, ui: { filters: {} } }),
    searchBar({ query: '', scope: 'all' }),
  ];
  let checked = 0;
  for (const field of markup.flatMap((one) => pageOf(one).querySelectorAll('input, textarea'))) {
    const typed = [undefined, 'text', 'search'].includes(field.attrs.type);
    const looksUp = field.attrs.type === 'search' || field.attrs.id === 'site-search';
    const isCode = (field.attrs.class ?? '').split(' ').includes('mono');
    if (!typed || !(looksUp || isCode)) continue;
    checked++;
    const { autocapitalize, autocorrect, spellcheck, autocomplete } = field.attrs;
    assert.deepEqual(
      { autocapitalize, autocorrect, spellcheck, autocomplete },
      { autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off' },
      field.attrs.name ?? field.attrs.id,
    );
  }
  assert.ok(checked > 8, String(checked));
});
