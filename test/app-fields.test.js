/** The screens for custom fields, roles and kinds of location, in a real browser. */

import assert from 'node:assert/strict';

import { PHONE, buttons, choose, inBrowser, openSite, visit } from './browser.js';

/** The title of the dialog on top, and what is wrong in it. */
const asked = (page) =>
  page.run(() => {
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    return dialog
      ? [dialog.querySelector('h2').innerText, dialog.querySelector('.dialog-errors').innerText]
      : null;
  });

/** Give what is being added a name, and add it. A phone waits for a tap before it types. */
const named = async (page, name) => {
  await page.click('[name="def.label"]');
  await page.run(() => document.activeElement.select());
  await page.type(name);
  await page.press('Enter');
};

const chosen = (page, selector) =>
  page.run((wanted) => document.querySelector(wanted).selectedOptions[0].text.trim(), selector);

const has = (page) => page.run(() => document.activeElement.id || document.activeElement.innerText);

const ROLE = 'dialog select[data-kind="roles"]';

for (const [where, size] of [
  ['', {}],
  [' on a phone', PHONE],
])
  inBrowser(
    `a role and a field that are missing are added from the form${where}`,
    size,
    async (page) => {
      await openSite(page);
      await visit(page, '#/r/dev-fw1');
      await page.click('.page-head [data-action="edit"]');
      const before = await chosen(page, ROLE);

      await choose(page, ROLE, '+');
      assert.deepEqual(await asked(page), ['Add role', '']);
      await named(page, 'Printer');
      assert.deepEqual(await asked(page), ['Add role', 'There is a role named Printer already.']);
      await page.press('Escape');
      assert.equal(await chosen(page, ROLE), before, 'nothing came of it');

      await choose(page, ROLE, '+');
      await named(page, 'Uplink box');
      assert.deepEqual(await asked(page), ['Edit PMM Edge Firewall', '']);
      assert.equal(await chosen(page, ROLE), 'Uplink box');

      await page.click('dialog [data-action="add-field"]');
      await named(page, 'Lease');
      assert.equal(await has(page), 'c.lease', 'the new field is next');
      await page.type('L-778');
      await page.press('Enter');
      assert.equal(await asked(page), null);
      assert.match(await page.text('.main'), /Uplink box.*\bLease L-778/i);

      // Three changes, each of which can be undone by itself.
      for (const undone of [
        'Edited PMM Edge Firewall',
        'Added field Lease',
        'Added role Uplink box',
      ]) {
        await page.click('[data-action="undo"]');
        assert.match(await page.text('#toast'), new RegExp(undone));
      }
      assert.doesNotMatch(await page.text('.main'), /Uplink box|\bLease/i);
    },
  );

inBrowser('a field can be changed and deleted, with what is filled in in it', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/fields');
  const card = '#part-fields';
  await page.click(`${card} [data-kind="fields"]`);
  await page.type('Floor');
  await choose(page, '[name="def.valueType"]', 'choice');
  await page.click('[name="def.choices"]');
  await page.type('First\nSecond');
  await page.click('dialog [value="person"]');
  await page.click('dialog [type="submit"]');
  assert.match(
    await page.text(card),
    /Floor One of a list \(First, Second\), on devices and people\. Not filled in yet\./,
  );
  assert.match(await has(page), /^part-fields$|^Add field$/, 'the keyboard is still there');

  await visit(page, '#/r/per-gm');
  await page.click('.page-head [data-action="edit"]');
  await choose(page, '[name="c.floor"]', 'Second');
  await page.click('dialog [type="submit"]');
  await visit(page, '#/fields');
  await page.click(`${card} [data-id="floor"]`);
  assert.deepEqual(await buttons(page), ['Delete', 'Close']);
  await choose(page, '[name="def.valueType"]', 'number');
  assert.deepEqual(await buttons(page), ['Delete', 'Cancel', 'Done, blue']);
  await page.click('dialog [type="submit"]');
  const [, refused] = await asked(page);
  assert.match(refused, /^One value does not fit: “Second” on .*, which must be a number\./);

  await page.click('dialog [data-other]');
  assert.equal((await asked(page))[0], 'Delete Floor?');
  assert.match(await page.text('dialog[open]'), /Deletes what is filled in on 1 person\./);
  await page.click('dialog [type="submit"]');
  assert.doesNotMatch(await page.text(card), /Floor/);
  await page.click('[data-action="undo"]');
  await visit(page, '#/r/per-gm');
  assert.match(await page.text('.main'), /Floor Second/);
});

inBrowser('a field added to a form makes it one with something to finish', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  await page.click('.page-head [data-action="edit"]');
  await page.click('dialog [data-action="add-field"]');
  assert.deepEqual(await buttons(page), ['Cancel', 'Add, blue']);
  await named(page, 'Lease');
  assert.deepEqual(await buttons(page), ['Cancel', 'Done, blue']);
});

inBrowser('a kind of location that goes leaves its places another one', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/loc-pmm');
  const KIND = 'dialog select[data-kind="locationTypes"]';
  await page.click('.page-head [data-action="edit"]');
  await choose(page, KIND, '+');
  await named(page, 'Campus');
  assert.equal(await chosen(page, KIND), 'Campus');
  await page.click('dialog [type="submit"]');
  await visit(page, '#/fields');
  assert.match(await page.text('#part-locationTypes'), /Campus 1 location\./);
  await page.click('#part-locationTypes [data-id="campus"]');
  await page.click('dialog [data-other]');
  assert.deepEqual(await asked(page), ['Delete Campus?', '']);
  await choose(page, '[name="def.instead"]', 'building');
  await page.click('dialog [type="submit"]');
  await visit(page, '#/r/loc-pmm');
  assert.match(await page.text('.page-head'), /Building/i);
});
