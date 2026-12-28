/**
 * Checks as a guide: someone who knows what is there, and does only what the page asks for, one
 * button after the other, has a complete site in the end.
 */

import assert from 'node:assert/strict';

import { choose, inBrowser, openSite, PHONE, visit } from './browser.js';

const TOP = 'dialog[open]:last-of-type';

/** The buttons in the lists of Checks, from the top, by what they say to someone who cannot see. */
const toDo = (page) =>
  page.run(() =>
    [...document.querySelectorAll('.group button')].map((button) =>
      button.getAttribute('aria-label'),
    ),
  );

/** Press the button of a line. It is brought to where nothing lies on top of it. */
async function press(page, label) {
  const button = `[aria-label="${label}"]`;
  await page.run((wanted) => {
    const line = document.querySelector(wanted);
    if (line?.closest('details')) line.closest('details').open = true;
    line?.scrollIntoView({ block: 'center' });
  }, button);
  await page.settle();
  await page.click(button);
}

/** Fill in the form on top and hand it in. Fails when it stays open, with what it says. */
async function fill(page, values) {
  const open = () => page.run(() => document.querySelectorAll('dialog[open]').length);
  const before = await open();
  for (const [name, value] of Object.entries(values))
    await choose(page, `${TOP} [name="${name}"]`, value);
  await page.click(`${TOP} footer [type="submit"]`);
  assert.equal(await open(), before - 1, await page.text(TOP));
}

/** The value of an entry in a list of the form on top, by some of its words. */
const entry = (page, name, words) =>
  page.run(
    (list, wanted) =>
      [...document.querySelector(list).options].find(({ text }) => text.includes(wanted))?.value,
    `${TOP} [name="${name}"]`,
    words,
  );

/** What someone on site knows about it all, by what Checks asks for. */
const NETWORK = { 'f.gatewayIp': '10.0.0.1', 'f.dhcpRanges': '10.0.0.100 - 10.0.0.200' };
const KNOWN = {
  Router: { place: 'Closet', serial: 'EX-1', model: 'R-1', hostname: 'gw' },
  Switch: { place: 'Closet', serial: 'EX-2', model: 'S-8', hostname: 'none', address: '10.0.0.2' },
  PC: { place: 'Office', mac: '00:1A:2B:3C:4D:5E', hostname: 'pc-1' },
  TV: { place: 'Office', mac: '00:1A:2B:3C:4D:5F', isWireless: true },
  Laptop: { place: 'Office', mac: '00:1A:2B:3C:4D:60', hostname: 'none' },
};
const FIELD = { place: 'r.place', network: 'r.network', address: 'r.address' };

for (const [how, size] of Object.entries({ 'with a mouse': {}, 'on a phone': PHONE }))
  inBrowser(`doing what Checks says makes a site complete, ${how}`, size, async (page) => {
    /** Choose a location, or add it from the list where there is none by that name yet. */
    const pickPlace = async (name) => {
      const known = await entry(page, 'r.place', name);
      await choose(page, `${TOP} [name="r.place"]`, known ?? '+');
      if (!known) await fill(page, { name, 'f.locationType': 'room' });
      assert.equal(
        await page.run((list) => document.querySelector(list).selectedOptions[0].text.trim(), `${TOP} [name="r.place"]`),
        name,
      ); // prettier-ignore
    };
    /** What to do about each thing that is asked for. */
    const settle = {
      'an address': () => fill(page, { 'f.address': '1 Example Road' }),
      'a network': (name) =>
        name === 'The site'
          ? fill(page, { name: '10.0.0.0/24', ...NETWORK })
          : fill(page, { 'r.network': 'pfx-10-0-0-0-24' }),
      'an internet circuit': () => fill(page, { name: 'Line', 'f.circuitId': 'EX-9' }),
      'a device for its gateway 10.0.0.1': () => fill(page, { name: 'Router' }),
      'the port it is plugged into': async () =>
        fill(page, { 'r.termination': '+:dev-router:WAN' }),
      ports: () => fill(page, { count: '8' }),
      'a cable': async (name) => {
        if (KNOWN[name].isWireless) return page.click(`${TOP} [data-other]`);
        await fill(page, { device: name === 'Switch' ? 'dev-router' : 'dev-switch' });
      },
    };
    const work = async () => {
      let forms = 0;
      for (let next; (next = (await toDo(page))[0]); forms += 1) {
        assert.ok(forms < 40, `there is an end to it: ${next}`);
        const [, name, needs] = /^[^:]+: (.+?) needs (.+)$/.exec(next);
        await press(page, next);
        assert.ok(await page.run(() => document.querySelector('dialog[open]')), next);
        if (settle[needs]) await settle[needs](name);
        else {
          // One form has room for all that someone knows about a device.
          const { place, ...facts } = KNOWN[name];
          delete facts.isWireless; // which is not a field
          if (needs.startsWith('a location')) await pickPlace(place);
          const values = Object.entries(facts).map(([key, value]) => [FIELD[key] ?? `f.${key}`, value]); // prettier-ignore
          await fill(page, Object.fromEntries(values));
        }
        assert.equal(await page.run(() => location.hash), '#/checks', `${next} stays there`);
      }
      return forms;
    };
    await page.click('[data-action="new-site"]');
    await fill(page, { name: 'Cedar Street' });
    await visit(page, '#/checks');
    assert.deepEqual(await toDo(page), [
      'Fill in: The site needs an address',
      'Add network: The site needs a network',
      'Add circuit: The site needs an internet circuit',
    ]);
    // The address, the network, the line, the router, its port, and the rest about the router.
    assert.equal(await work(), 6);
    for (const [name, role] of [
      ['Switch', 'switch'],
      ['PC', 'desktop'],
      ['TV', 'tv'],
      ['Laptop', 'laptop'],
    ]) {
      // prettier-ignore
      await page.click('[popovertarget="add-menu"]');
      await page.click('#add-menu [data-type="device"]');
      await fill(page, { name, 'f.role': role });
    }
    await visit(page, '#/checks');
    assert.equal((await toDo(page)).length, 4);
    // The switch takes three: where it is, then its ports, then its cable. The PC and the TV
    // take two, and what is on Wi-Fi by itself takes one.
    assert.equal(await work(), 8);
    assert.match(await page.text('main'), /Nothing looks wrong, and nothing is missing\./);
    await visit(page, '#/r/dev-tv');
    assert.match(await page.text('main'), /No ports, so this device counts as wireless/);
  });

/* ---------- a form that is opened for one thing ---------- */

const focused = (page) =>
  page.run(() => {
    const { name, tagName, ariaLabel } = /** @type {any} */ (document.activeElement);
    return name || ariaLabel || tagName;
  });

inBrowser('a form opens where something is missing, and the keyboard goes on', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/checks');
  const before = await toDo(page);
  const at = before.findIndex((label) => label.endsWith('Laptop needs a MAC address'));
  const [first, second] = before.slice(at);
  await press(page, first);
  assert.equal(await focused(page), 'f.mac');
  // It says where to find that, and nothing about what is not asked of a device like this one.
  assert.match(await page.text(TOP), /On the label, or in the list of clients of the router\./);
  assert.doesNotMatch(await page.text(TOP), /Support asks for it first/);
  await page.type('00:1A:2B:3C:4D:5E');
  await page.press('Enter');
  assert.equal(await page.run(() => location.hash), '#/checks');
  assert.ok(!(await toDo(page)).includes(first), 'its line is gone');
  assert.equal(await focused(page), second);

  // Called off, or closed as it was, the keyboard is on the same line again.
  await page.press('Enter');
  assert.equal(await focused(page), 'f.extension');
  await page.press('Escape');
  assert.equal(await focused(page), second);

  // A role asks for its own things, and the form goes along when another one is chosen.
  await press(
    page,
    before.findLast((label) => label.endsWith('a MAC address')),
  );
  await choose(page, `${TOP} [name="f.role"]`, 'printer');
  assert.match(await page.text(TOP), /Support asks for it first/);
  await choose(page, `${TOP} [name="f.ipAssignment"]`, 'none');
  assert.doesNotMatch(await page.text(TOP), /in the list of clients of the router/);
});

inBrowser(
  'on a phone the field is brought into view, and no keyboard with it',
  PHONE,
  async (page) => {
    await openSite(page);
    await visit(page, '#/checks');
    const label = (await toDo(page)).find((one) => one.endsWith('a MAC address'));
    await press(page, label);
    const at = await page.run((form) => {
    const field = document.querySelector(`${form} [name="f.mac"]`).getBoundingClientRect();
    const body = document.querySelector(`${form} .dialog-body`).getBoundingClientRect();
    return { isInView: field.top >= body.top && field.bottom <= body.bottom, on: document.activeElement.localName };
  }, TOP); // prettier-ignore
    assert.deepEqual(at, { isInView: true, on: 'dialog' });
  },
);

inBrowser('what a list does not have yet can be added from it', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-per-gm-desktop-0');
  const id = await page.run(() => location.hash);
  await page.click('.page-head [data-action="edit"]');
  const chosen = (name) =>
    page.run(
      (list) => document.querySelector(list).selectedOptions[0].text.trim(),
      `${TOP} [name="${name}"]`,
    );
  const before = await chosen('r.place');
  // Nothing comes of it, and the list is as it was.
  await choose(page, `${TOP} [name="r.place"]`, '+');
  await page.click(`${TOP} [data-close]`);
  assert.equal(await chosen('r.place'), before);
  assert.equal(await page.text(`${TOP} [type="submit"]`), 'Close');
  for (const [list, name, values] of [
    ['r.place', 'Back Porch', { 'f.locationType': 'room' }],
    ['r.user', 'Robin Example', {}],
    ['r.network', '10.9.9.0/24', {}],
  ]) {
    await choose(page, `${TOP} [name="${list}"]`, '+');
    await fill(page, { name, ...values });
    assert.equal(await chosen(list), name);
    assert.equal(await page.text(`${TOP} [type="submit"]`), 'Done');
  }
  await page.click(`${TOP} [type="submit"]`);
  assert.equal(await page.run(() => location.hash), id, 'it never left the page');
  const text = await page.text('main');
  for (const name of ['Back Porch', 'Robin Example', '10.9.9.0/24'])
    assert.ok(text.includes(name), name);
});

inBrowser(
  'an address that nothing has yet is given to a device from its line',
  {},
  async (page) => {
    await openSite(page);
    await page.click('[popovertarget="add-menu"]');
    await page.click('#add-menu [data-type="prefix"]');
    await fill(page, { name: '10.9.0.0/24', 'f.gatewayIp': '10.9.0.1' });
    await visit(page, '#/checks');
    const label = 'Assign: 10.9.0.0/24 needs a device for its gateway 10.9.0.1';
    await press(page, label);
    // The only gateway of the site is what the rest of the networks go out by.
    const holder = await page.run(
      (list) => document.querySelector(list).selectedOptions[0].text.trim(),
      `${TOP} [name="holder"]`,
    );
    assert.equal(holder, 'PMM Edge Firewall');
    await fill(page, {});
    assert.ok(!(await toDo(page)).includes(label));
    assert.equal(await page.run(() => location.hash), '#/checks');
  },
);

inBrowser('a switch with an uplink missing says which of its ports it is on', {}, async (page) => {
  await openSite(page);
  // Unplug the switch that the rest hangs from.
  await visit(page, '#/r/dev-sw-poe1');
  await page.run(() => {
    const uplink = [...document.querySelectorAll('.port')].find((port) => /Core Switch/.test(port.title));
    uplink.click();
  }); // prettier-ignore
  await page.settle();
  await page.click('[data-action="unplug"]');
  await visit(page, '#/checks');
  const [label] = await toDo(page);
  assert.match(label, /^Connect: Main PoE Switch, with \d+ devices on it, is not cabled/);
  await press(page, label);
  const ports = await page.run(
    (list) => [...document.querySelector(list).options].map(({ text }) => text.trim()),
    `${TOP} [name="own"]`,
  );
  assert.ok(ports.length > 1);
  assert.equal(
    await page.run((other) => document.querySelector(other), `${TOP} [data-other]`),
    null,
  );
  await choose(page, `${TOP} [name="own"]`, await entry(page, 'own', ports.at(-1)));
  await fill(page, { device: await entry(page, 'device', 'Core Switch') });
  assert.doesNotMatch(await page.text('main'), /is not cabled to the rest of the site/);
  await visit(page, '#/r/dev-sw-poe1');
  const plugged = await page.run(
    () =>
      [...document.querySelectorAll('.port')].find((port) => /Core Switch/.test(port.title)).title,
  );
  assert.ok(plugged.startsWith(`${ports.at(-1)} → Core Switch`), plugged);
});
