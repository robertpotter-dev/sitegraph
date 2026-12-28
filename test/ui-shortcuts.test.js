import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pressed, shortcut } from '../src/ui/shortcuts.js';

const press = (key, screen = {}, more = {}) =>
  shortcut({ key, metaKey: false, ctrlKey: false, shiftKey: false, ...more }, screen);
const mod = (key, screen, more) => press(key, screen, { metaKey: true, ...more });

test('a shortcut is named after the keys that are on the keyboard', () => {
  for (const platform of ['MacIntel', 'iPhone', 'iPad']) assert.equal(pressed('K', platform), '⌘K');
  for (const platform of ['Win32', 'Linux x86_64', ''])
    assert.equal(pressed('K', platform), 'Ctrl K');
});

test('⌘S saves the site, whatever is being typed on the page', () => {
  assert.equal(mod('s', { site: true }), 'save');
  assert.equal(mod('S', { site: true, typing: true }), 'save');
  assert.equal(press('s', { site: true }, { ctrlKey: true }), 'save');
  assert.equal(press('s', { site: true }), null, 'a plain s is a letter');
});

test('⌘S never saves while a form holds something that is not in the site yet', () => {
  assert.equal(mod('s', { site: true, dialog: 'form', typing: true }), 'finish-first');
  assert.equal(mod('s', { site: true, dialog: 'form' }), 'finish-first');
  assert.equal(mod('s', { site: true, dialog: 'palette', typing: true }), 'save');
  assert.equal(mod('s', { dialog: 'form' }), null, 'there is no site to save');
});

test('⌘Z undoes on the page, and is left to the field while someone types', () => {
  assert.equal(mod('z', { site: true }), 'undo');
  assert.equal(mod('Z', { site: true }, { shiftKey: true }), 'redo');
  assert.equal(mod('z', { site: true, typing: true }), null);
  assert.equal(mod('z', { site: true, dialog: 'form' }), null);
  assert.equal(mod('z', {}), null);
});

test('⌘K opens the palette, and is not handed to the browser while something is open', () => {
  assert.equal(mod('k', {}), 'palette');
  assert.equal(mod('k', { site: true, dialog: 'form' }), 'nothing');
  assert.equal(mod('k', { site: true, dialog: 'palette' }), 'nothing');
});

test('Escape closes what is on top, one thing at a time', () => {
  assert.equal(press('Escape', { menu: true, search: true, dialog: 'form' }), null);
  assert.equal(press('Escape', { menu: true, search: true }), 'close-menu');
  assert.equal(press('Escape', { search: true }), 'close-search');
  assert.equal(press('Escape', { site: true }), null);
});

test('a press without a key, as when a browser fills in a form, is nothing', () => {
  assert.equal(shortcut({}, { site: true, search: true }), null);
  assert.equal(shortcut({ metaKey: true }, { site: true }), null);
});
