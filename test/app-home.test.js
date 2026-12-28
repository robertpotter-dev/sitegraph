/**
 * A small site made from nothing, with only what is on the screen: a home where nearly all is
 * on Wi-Fi. Each step starts where the last one left someone.
 */

import assert from 'node:assert/strict';

import { choose, inBrowser, visit } from './browser.js';

/** What is in the form that is open, by the name of the control. */
const form = (page) =>
  page.run(() =>
    Object.fromEntries(
      [...document.querySelectorAll('dialog[open] :is(input, select, textarea)')]
        .filter((control) => !control.disabled)
        .map((control) => [control.name, control.value]),
    ),
  );

/** Add a record with the button at the top, and hand back what its form started with. */
async function add(page, type, values) {
  await page.click('[popovertarget="add-menu"]');
  await page.click(`#add-menu [data-type="${type}"]`);
  return fill(page, values);
}
async function fill(page, values) {
  for (const [name, value] of Object.entries(values))
    await choose(page, `dialog[open] [name="${name}"]`, value);
  const filled = await form(page);
  await page.click('dialog[open] footer .btn-primary');
  await page.settle();
  return filled;
}

const pointedOut = async (page) => {
  await visit(page, '#/checks');
  return page.run(() =>
    [...document.querySelectorAll('.group .rows li')].map((line) => line.children[0].innerText),
  );
};

inBrowser('a home network can be made with the forms alone', {}, async (page) => {
  await page.click('[data-action="new-site"]');
  await fill(page, { name: 'Maple Street' });
  const gateway = '192.168.10.1';

  await page.click('main [data-action="add"]');
  await fill(page, { name: 'Router', 'f.role': 'wifi-router', 'r.address': gateway });
  assert.equal(await page.text('h1'), 'Router');
  assert.deepEqual(await pointedOut(page), [
    `${gateway} is in none of the networks`,
    'The site needs an address',
    'The site needs a network',
    'The site needs an internet circuit',
    'Router needs a location, ports, a hostname, a serial number and a model',
  ]);

  const place = await add(page, 'location', { name: 'House' });
  assert.equal(place['f.locationType'], 'building');
  await visit(page, '#/devices');
  await page.click('tbody a[href="#/r/dev-router"]');
  await page.click('.page-head [data-action="edit"]');
  await fill(page, { 'r.place': 'loc:loc-house' });
  // The line comes in on a port that the router does not have yet.
  await add(page, 'circuit', { name: 'Cable', 'r.termination': '+:dev-router:WAN' });
  await add(page, 'prefix', { name: '192.168.10.0/24', 'f.gatewayIp': gateway });
  const rest = [
    'The site needs an address',
    'Cable needs a circuit ID',
    'Router needs a hostname, a serial number and a model',
  ];
  assert.deepEqual(await pointedOut(page), rest);

  // There is one place and one network, so a phone has all it needs once it has a name.
  const phone = await add(page, 'device', { name: 'My Phone', 'f.role': 'mobile' });
  assert.deepEqual(
    [phone['r.place'], phone['r.network'], phone['r.portCount']],
    ['loc:loc-house', 'pfx-192-168-10-0-24', '0'],
  );
  assert.match(await page.text('main'), /No ports, so this device counts as wireless\./);
  assert.match(await page.text('#part-path-to-the-internet'), /wireless\s+Router\s+Cable\s+on WAN/);
  rest.splice(1, 0, '192.168.10.0/24 needs a DHCP range'); // now that something leases from it
  assert.deepEqual(await pointedOut(page), rest);

  await add(page, 'device', { name: 'Desk PC' });
  const said = 'Desk PC needs a cable, a hostname and a MAC address';
  assert.deepEqual(await pointedOut(page), [...rest, said]);
  await page.click('[aria-label="Connect: Desk PC needs a cable"]');
  await fill(page, { device: 'dev-router', newPort: 'LAN 1' });
  assert.deepEqual(await pointedOut(page), [...rest, said.replace('a cable, ', '')]);

  // An address that something else has is refused, and nothing that was typed is lost.
  const taken = { name: 'Bulb', 'f.role': 'iot', 'f.ipAssignment': 'static' };
  await add(page, 'device', { ...taken, 'r.address': gateway });
  assert.match(await page.text('dialog[open]'), /192\.168\.10\.1 is already assigned to Router\./);
  await fill(page, { 'r.address': '192.168.10.40' });
  assert.equal(await page.text('h1'), 'Bulb');

  await visit(page, '#/map');
  assert.deepEqual(
    await page.run(() =>
      [...document.querySelectorAll('.map > .map-meta, .map > .map-chip')].map((shape) =>
        shape.lastElementChild ? shape.querySelector('.map-label').textContent : shape.textContent,
      ),
    ),
    ['Desk PC', 'WIRELESS · 192.168.10.0/24', 'Bulb', 'My Phone'],
  );
  await visit(page, '#/r/dev-router');
  assert.match(await page.text('#part-if-this-fails'), /3 devices/);
});
