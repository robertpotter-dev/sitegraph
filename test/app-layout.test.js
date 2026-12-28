/** Where things are on the screen, in windows and on phones of several sizes, and on paper. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

import {
  ON_ITS_SIDE,
  PHONE,
  UNFOLDED,
  UPRIGHT,
  buttons,
  choose,
  drop,
  inBrowser,
  openSite,
  scrollTo,
  visit,
} from './browser.js';

/* ---------------------------------- where things are ---------------------------------- */

inBrowser(
  'a page stays as wide as the window, whatever is typed and whatever a file is called',
  PHONE,
  async (page) => {
    await openSite(page);
    const endless = 'a'.repeat(300);
    const tooWide = () =>
      page.run(() => {
        const wide = document.documentElement.scrollWidth - innerWidth;
        const main = document.querySelector('.main');
        return Math.max(wide, main.scrollWidth - main.clientWidth);
      });
    await visit(page, '#/r/dev-fw1');
    await page.click('#assign-ip');
    await page.type(endless);
    await page.press('Enter');
    assert.match(await page.text('#assign-ip-error'), /aaaa/);
    assert.equal(await tooWide(), 0, 'after a mistake in a form');

    await drop(page, `${endless}.csv`, 'Name\nKiosk 1\n');
    assert.match(await page.text('#toast'), /aaaa\.csv was not opened/);
    assert.equal(await tooWide(), 0, 'with the name of a file');
  },
);

inBrowser(
  'the menu with the columns stays at its button, in view, while they are ticked',
  { height: 420 },
  async (page) => {
    await openSite(page);
    const button = '[popovertarget="columns-menu"]';
    const gap = () =>
      page.run((wanted) => {
        const menu = document.querySelector('.menu:popover-open').getBoundingClientRect();
        if (menu.top < 0 || menu.bottom > innerHeight) return 'outside of the window';
        const { top, bottom } = document.querySelector(wanted).getBoundingClientRect();
        return Math.round(Math.max(menu.top - bottom, top - menu.bottom));
      }, button);
    for (const [hash, columns] of [
      ['#/networks', ['provider', 'provider', 'end']], // at the bottom of the window
      ['#/devices', ['role', 'ports', 'role']], // under the title
    ]) {
      await visit(page, hash);
      await page.click(button);
      assert.equal(await gap(), 4, hash);
      for (const column of columns) {
        await page.click(`#columns-menu [data-column="${column}"]`);
        assert.equal(await gap(), 4, `${hash} ${column}`);
      }
    }
    assert.match(await page.text('thead'), /Role.*Ports/);

    // Its end is out of view here, and it says so until that is reached.
    const shade = () =>
      page.run(() => {
        const button = document.querySelector('#columns-menu [data-action="list-reset"]');
        return Number(getComputedStyle(button, '::before').opacity);
      });
    await scrollTo(page, '#columns-menu', { top: 0 });
    await page.settle();
    assert.ok((await shade()) > 0);
    await scrollTo(page, '#columns-menu', { top: 9999 });
    await page.settle();
    assert.equal(await shade(), 0);

    // It is as good as closed once its button is somewhere else.
    const isOpen = () => page.run(() => Boolean(document.querySelector('.menu:popover-open')));
    await page.resize(1000, 400);
    assert.equal(await isOpen(), false);
    await page.click(button);
    await page.resize(1000, 380);
    assert.equal(await isOpen(), true, 'when only the height changes');
  },
);

for (const [where, size, ports, details] of [
  ['on a screen', {}, 12, 'beside'],
  ['in a window half as wide', { width: 843 }, 12, 'beside'],
  ['in a narrow window', { width: 700 }, 12, 'under'],
  ['on an unfolded phone', UNFOLDED, 12, 'beside'],
  ['on that phone held upright', UPRIGHT, 12, 'under'],
  ['on a phone', PHONE, 6, 'under'],
])
  inBrowser(`a switch has ${ports} ports in a row ${where}`, size, async (page) => {
    await openSite(page);
    await visit(page, '#/r/if-dev-sw-poe1-p2');
    const found = await page.run(() => {
      const ports = [...document.querySelectorAll('.port')].map((port) => port.offsetTop);
      const [plate, panel] = ['.faceplate', '.port-panel'].map((part) =>
        document.querySelector(part).getBoundingClientRect(),
      );
      return {
        ports: ports.filter((top) => top === ports[0]).length,
        details: panel.left >= plate.right ? 'beside' : 'under',
      };
    });
    assert.deepEqual(found, { ports, details });
  });

for (const [where, size] of [
  ['in a low window', { width: 700, height: 560 }],
  ['on a phone on its side', ON_ITS_SIDE],
])
  inBrowser(`what a port is cabled to comes into view ${where}`, size, async (page) => {
    await openSite(page);
    await visit(page, '#/r/dev-sw-poe1');
    await page.click('.port[data-id="if-dev-sw-poe1-p3"]');
    await page.settle();
    const [bar, panel, facts, high] = await page.run(() => {
      const box = (part) => document.querySelector(part).getBoundingClientRect();
      return [
        box('.topbar').bottom,
        box('.port-panel').top,
        box('.port-facts > *').bottom,
        innerHeight,
      ];
    });
    assert.ok(panel >= bar, `it starts at ${panel}, behind the bar that ends at ${bar}`);
    assert.ok(facts <= high, `it ends at ${facts}, in a window ${high} high`);
  });

for (const [where, size] of [
  ['on an unfolded phone', UNFOLDED],
  ['in a narrow window', { width: 843 }],
  ['on a phone', PHONE],
])
  inBrowser(`what a port is set to is on one line ${where}`, size, async (page) => {
    await openSite(page);
    await visit(page, '#/r/if-dev-sw-poe1-p26');
    const parts = await page.run(() =>
      [...document.querySelectorAll('.port-own .part')].map((part) => [
        part.innerText,
        part.getBoundingClientRect().top,
      ]),
    );
    assert.deepEqual(
      parts.map(([text]) => text),
      ['Access ·', 'VLAN 30'],
    );
    assert.equal(parts[0][1], parts[1][1]);
  });

inBrowser('the page stays where it is when a port can be read already', UNFOLDED, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-sw-poe1');
  await page.click('.port[data-id="if-dev-sw-poe1-p3"]');
  await page.settle();
  assert.match(await page.text('.port-panel'), /p3/);
  assert.equal(await page.run(() => document.querySelector('.main').scrollTop), 0);
});

/* -------------------------------- where things are on a page --------------------------------- */

for (const [where, size] of [
  ['in a very wide window', { width: 1900, height: 900 }],
  ['in a narrow window', { width: 843, height: 900 }],
  ['on an unfolded phone', UNFOLDED],
  ['on a phone', PHONE],
])
  inBrowser(`a button is in the same place on every page ${where}`, size, async (page) => {
    await openSite(page);
    const seen = { site: new Set(), page: new Set() };
    for (const hash of [
      ...['', 'devices', 'places', 'networks', 'cabling', 'people', 'checks', 'history'],
      ...['export', 'fields', 'r/dev-sw-poe1', 'r/loc-pmm', 'r/rack-mdf', 'r/pfx-mgmt'],
      'r/per-gm',
    ]) {
      await visit(page, `#/${hash}`);
      const [site, own, add] = await page.run(() => {
        const at = (button) => {
          const { right, top } = button.getBoundingClientRect();
          return { right: Math.round(right), top: Math.round(top) };
        };
        const all = (selector) => [...document.querySelectorAll(selector)];
        return [
          all('.topbar .actions > button').map(at),
          all('.page-head > .actions > button').map(at).at(-1),
          all('.page-head [data-action="add"]').length,
        ];
      });
      assert.equal(site.length, 4, hash);
      assert.equal(add, 0, `${hash} has a second way to add`);
      seen.site.add(JSON.stringify(site));
      if (!own) continue;
      seen.page.add(JSON.stringify(own));
      assert.equal(own.right, site.at(-1).right, `${hash}: not under Save`);
    }
    assert.equal(seen.site.size, 1, [...seen.site].join('\n'));
    assert.equal(seen.page.size, 1, [...seen.page].join('\n'));
  });

for (const [where, size] of [
  ['in a narrow window', { width: 640 }],
  ['on an unfolded phone held upright', UPRIGHT],
  ['on a phone', PHONE],
])
  inBrowser(`all that is above a list is on one line ${where}`, size, async (page) => {
    await openSite(page);
    const boxes = (...selectors) =>
      page.run((wanted) => {
        const title = document.createRange();
        title.selectNodeContents(document.querySelector('h1'));
        return [title, ...document.querySelectorAll(wanted)]
          .map((part) => part.getBoundingClientRect())
          .filter(({ width }) => width)
          .map(({ left, right, top, bottom }) => ({ left, right, top, bottom }));
      }, selectors.join());
    const onTheLine = () => boxes('.page-head :is(.filter-box, select, .btn)');
    const isSquare = ({ left, right, top, bottom }) => right - left === bottom - top;

    await visit(page, '#/devices');
    const usual = await onTheLine();
    assert.equal(usual.length, size === PHONE ? 3 : 4);
    assert.ok(isSquare(usual.at(-1)));
    await page.run(() => void (document.querySelector('h1').textContent = '999 devices'));
    const line = await onTheLine();
    for (const [i, { left, top, bottom }] of line.slice(1).entries()) {
      const before = line[i];
      assert.ok(left - before.right >= 7.5, `${i}: ${left} is too close to ${before.right}`);
      const lower = (top + bottom - before.top - before.bottom) / 2;
      assert.ok(Math.abs(lower) <= 1, `${i}: ${lower} lower than what is before it`);
    }

    // How many are left is said between the title and the list, and moves neither of them.
    const [, list] = await boxes('.table-wrap');
    await choose(page, '#filter-role', 'switch');
    if (size !== PHONE) {
      await page.click('#filter-devices');
      await page.type('main');
    }
    assert.match(await page.text('.shown'), /^[12] shown$/);
    assert.deepEqual(await onTheLine(), usual);
    const [title, shown, now] = await boxes('.shown', '.table-wrap');
    assert.equal(now.top, list.top);
    assert.ok(shown.top >= title.bottom && shown.bottom <= list.top, JSON.stringify(shown));

    if (size === PHONE) {
      await page.click('.search-fab');
      await page.type('main');
      const [roles, count, found] = await boxes('.page-head select', '.shown', '.table-wrap');
      assert.equal(roles.left, found.left, 'without a title it starts where that did');
      assert.ok(count.left > roles.right && count.bottom < roles.bottom, JSON.stringify(count));
    }

    await visit(page, '#/networks');
    assert.ok(isSquare((await boxes('.sheet-head .btn'))[1]), 'the button of the circuits');
  });

for (const [where, size] of [
  ['on a screen', {}],
  ['on a phone', PHONE],
])
  inBrowser(`a table in a card starts right under its heading ${where}`, size, async (page) => {
    await openSite(page);
    await visit(page, '#/r/per-gm');
    const [heading, cell, columns] = await page.run(() => {
      const left = (part) => {
        const text = document.createRange();
        text.selectNodeContents(document.querySelector(part));
        return Math.round(text.getBoundingClientRect().left);
      };
      const shown = [...document.querySelectorAll('.sheet th')].filter((th) =>
        th.checkVisibility(),
      );
      return [left('.sheet h2'), left('.sheet td'), shown.map((th) => th.innerText.trim())];
    });
    assert.equal(cell, heading);
    assert.deepEqual(columns.slice(0, 2), ['Device', 'Role'], 'more than names, on a phone too');
  });

inBrowser(
  'ten sections are in view on a phone on its side, none cut off',
  ON_ITS_SIDE,
  async (page) => {
    await openSite(page);
    const [sections, end, high] = await page.run(() => {
      const links = [...document.querySelectorAll('.tabbar a')]
        .map((a) => a.getBoundingClientRect())
        .filter((box) => box.height > 0);
      return [links.length, links.at(-1).bottom, innerHeight];
    });
    assert.equal(sections, 10);
    assert.ok(end <= high, `the last one ends at ${end}, in a window ${high} high`);
  },
);

inBrowser(
  'the longest address is in order on the smallest phone, and easy to hit',
  PHONE,
  async (page) => {
    const site = readFileSync(new URL('./fixtures/small-dealership.json', import.meta.url), 'utf8');
    const long = site
      .replaceAll('10.50.40.', '192.168.100.')
      .replaceAll('192.168.100.50', '192.168.100.200');
    await drop(page, 'long.json', long);
    await page.until(() => document.querySelector('.site-name'));
    for (const width of [320, 382, 440]) {
      await page.resize(width, 700);
      await visit(page, '#/');
      await visit(page, '#/r/dev-prt-office');
      const row = await page.run(() => {
        const line = document.querySelector('#part-addresses li');
        line.scrollIntoView({ block: 'center' });
        const [link, copy, network, release] = ['a', '.copy', '.muted', '.btn'].map((part) =>
          line.querySelector(part).getBoundingClientRect().toJSON(),
        );
        const isAt = (x, y, part) => Boolean(document.elementFromPoint(x, y)?.closest(part));
        const [x, y] = [copy.left + 8, copy.top + 8];
        const wordsOf = (button) => {
          const range = document.createRange();
          range.selectNodeContents(button);
          return range;
        };
        return {
          ...{ link, copy, network, release },
          end: line.getBoundingClientRect().right,
          words: wordsOf(line.querySelector('.btn')).getBoundingClientRect().right,
          text: line.innerText.replace(/\s+/g, ' '),
          // 44 pixels each way, and not over the end of the address, which opens it.
          isLarge: [y - 21, y, y + 21].every(
            (up) => isAt(x, up, '.copy') && isAt(x + 27, up, '.copy'),
          ),
          isApart: isAt(link.right - 2, y, 'a') && isAt(release.left + 4, y, '.btn'),
        };
      });
      const { link, copy, network, release } = row;
      assert.equal(row.text, '192.168.100.200 192.168.100.0/24 Release', `${width}`);
      assert.ok(copy.left >= link.right && copy.right < release.left, 'it is beside the address');
      assert.ok(network.left >= copy.right || network.top >= link.bottom - 2, 'the network is too');
      assert.ok(network.right <= release.left);
      assert.ok(Math.abs(row.words - row.end) < 1.5, 'its words are at the end of the line');
      assert.ok(row.isLarge && row.isApart, `a finger at ${width}: ${JSON.stringify(row)}`);
    }
  },
);

inBrowser('with a mouse the sign to copy waits until it is pointed at', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-prt-office');
  const seen = () =>
    page.run(() =>
      [...document.querySelectorAll('.copy')]
        .filter((sign) => getComputedStyle(sign).opacity === '1')
        .map((sign) => sign.dataset.text),
    );
  assert.deepEqual(await seen(), []);
  const [x, y] = await page.run(() => {
    const { left, top, height } = document
      .querySelector('#part-addresses .muted')
      .getBoundingClientRect();
    return [left + 20, top + height / 2];
  });
  await page.tell('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.settle();
  assert.deepEqual(await seen(), ['10.50.40.50']);
  await page.tell('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
  await page.run(() => document.querySelector('#part-addresses a').focus());
  await page.press('Tab');
  assert.deepEqual(await seen(), ['10.50.40.50'], 'the keyboard finds it as well');
  await page.press('Enter');
  assert.deepEqual(await page.run(() => window.copied), ['10.50.40.50']);
});

inBrowser('every row of every list is as high, in whole pixels', {}, async (page) => {
  await openSite(page);
  const heights = {};
  for (const hash of ['devices', 'cabling', 'people', 'networks', 'r/loc-service', 'r/pfx-mgmt']) {
    await visit(page, `#/${hash}`);
    heights[hash] = await page.run(() => {
      const rows = [...document.querySelectorAll('tbody tr:not(:first-child)')];
      return [...new Set(rows.map((row) => row.getBoundingClientRect().height))];
    });
    assert.ok(heights[hash].length, `${hash} has no rows`);
  }
  // Otherwise what is in a row is on one line in some rows, and a pixel off in others.
  const [height, ...others] = new Set(Object.values(heights).flat());
  assert.ok(Number.isInteger(height) && !others.length, JSON.stringify(heights));
});

inBrowser('the columns of a list shorten before any of it is out of sight', {}, async (page) => {
  const columns = ['role', 'address', 'place'];
  for (const chosen of [null, { devices: { columns } }]) {
    await page.run(
      (lists) => localStorage.setItem('sitegraph-lists', lists),
      JSON.stringify(chosen),
    );
    await page.go();
    await openSite(page);
    await visit(page, '#/devices');
    if (chosen) assert.match(await page.text('thead'), /^Device Role Address Place ?$/);
    for (const width of [640, 700, 843, 960, 1360]) {
      await page.resize(width);
      const hidden = await page.run(() => {
        const { scrollWidth, clientWidth } = document.querySelector('.table-scroll');
        return scrollWidth - clientWidth;
      });
      assert.equal(hidden, 0, `${chosen ? 'chosen' : 'usual'} columns, ${width} wide`);
    }
  }
  const [tag, cell] = await page.run(() => {
    const role = document.querySelector('td .tag');
    role.textContent = 'Point of sale terminal in the parts department';
    return [role, role.closest('td')].map((part) => part.getBoundingClientRect().right);
  });
  assert.ok(tag < cell, `a long role ends at ${tag}, its column at ${cell}`);
});

inBrowser(
  'a line beside the first column is there only while others are behind it',
  PHONE,
  async (page) => {
    const columns = ['role', 'address', 'place', 'ports'];
    await page.run(
      (lists) => localStorage.setItem('sitegraph-lists', lists),
      JSON.stringify({ devices: { columns } }),
    );
    await page.go();
    await openSite(page);
    await visit(page, '#/devices');
    const line = () =>
      page.run(() => getComputedStyle(document.querySelector('td')).boxShadow.includes(' 1px 0px'));
    await page.settle();
    assert.equal(await line(), false);
    await scrollTo(page, '.table-scroll', { left: 80 });
    await page.settle();
    assert.equal(await line(), true);
  },
);

inBrowser('every heading of a list can be read whole, whatever is chosen', {}, async (page) => {
  await openSite(page);
  for (const list of ['devices', 'cabling', 'people', 'networks']) {
    await visit(page, `#/${list}`);
    const cutOff = await page.run(() => {
      const boxes = () => [...document.querySelectorAll('#columns-menu [data-column]')];
      for (const { dataset } of boxes().filter((box) => !box.checked))
        boxes()
          .find((box) => box.dataset.column === dataset.column)
          .click();
      return [...document.querySelectorAll('.sort span')]
        .filter((label) => !label.offsetWidth || label.scrollWidth > label.clientWidth)
        .map((label) => label.textContent);
    });
    assert.deepEqual(cutOff, [], list);
  }
});

inBrowser(
  'going up a list with the keyboard, no row is behind the headings',
  { height: 500 },
  async (page) => {
    await openSite(page);
    await visit(page, '#/devices');
    const room = () =>
      page.run(() => {
        const row = document.activeElement.getBoundingClientRect();
        return Math.round(row.top - document.querySelector('th').getBoundingClientRect().bottom);
      });
    // The row above has slipped under the headings, half of it.
    await page.run(() => {
      const [above, row] = [...document.querySelectorAll('.row-link')].slice(20);
      row.focus();
      const headings = document.querySelector('th').getBoundingClientRect();
      const { top } = above.getBoundingClientRect();
      document.querySelector('.main').scrollTop += top - headings.bottom + 10;
    });
    assert.ok((await room()) > 0);
    await page.press('Tab', { shift: true });
    assert.ok((await room()) >= 0, `${await room()}`);
  },
);

inBrowser('the ring around what has the keyboard is not there after a click', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  const ring = () =>
    page.run(() => {
      const { outlineStyle } = getComputedStyle(document.activeElement);
      return [document.activeElement.dataset.action, outlineStyle];
    });
  await page.click('.page-head [data-action="edit"]');
  await page.click('dialog [type="submit"]');
  assert.deepEqual(await ring(), ['edit', 'none']);
  await page.press('Enter');
  await page.press('Escape');
  assert.deepEqual(await ring(), ['edit', 'solid']);
});

/* ---------------------------------- a phone ---------------------------------- */

inBrowser('what is known of a port never covers that port on a phone', PHONE, async (page) => {
  await openSite(page);
  /** Whether something can be seen, and tapped, in the middle and at its edges. */
  const isSeen = (selector) =>
    page.run((wanted) => {
      const element = document.querySelector(wanted);
      const { left, top, width, height } = element.getBoundingClientRect();
      return [0.1, 0.5, 0.9].map((part) =>
        [
          [left + width / 2, top + part * height],
          [left + part * width, top + height / 2],
        ].some(([x, y]) => element.contains(document.elementFromPoint(x, y))),
      );
    }, selector);
  const all = [true, true, true];
  const none = [false, false, false];
  const selected = '.port[aria-selected="true"]';
  // Safari cuts off what is pinned right above its own bar, so only what has to be is pinned.
  const position = () =>
    page.run(() => getComputedStyle(document.querySelector('.port-panel')).position);
  await visit(page, '#/r/dev-ap-showroom'); // has one port, which is open by itself
  await page.run(() => document.querySelector('.port').scrollIntoView({ block: 'end' }));
  assert.deepEqual(await isSeen(selected), all);
  assert.equal(await position(), 'static');

  await visit(page, '#/r/dev-sw-poe1');
  assert.deepEqual(await isSeen('.search-fab'), all);
  for (const port of [1, 24, 48]) {
    await page.click(`.port:nth-child(${port})`);
    assert.deepEqual(await isSeen(selected), all, `port ${port}`);
    assert.equal(await position(), 'sticky');
    // It lies where the search button is, so it lies over all of that, and not half of it.
    if (port === 1) assert.deepEqual(await isSeen('.search-fab'), none);
  }
  await page.run(() => scrollTo(0, document.documentElement.scrollHeight));
  assert.deepEqual(await isSeen('.search-fab'), all, 'further down it is there again');
});

inBrowser('the round search button is out of the way of someone who types', PHONE, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  const isThere = () => page.run(() => document.querySelector('.search-fab').offsetWidth > 0);
  assert.ok(await isThere());
  await page.click('[data-form="assign-ip"] input');
  assert.ok(!(await isThere()));
  await page.run(() => document.activeElement.blur());
  assert.ok(await isThere());
});

inBrowser('a dialog stays above the keyboard of a phone', PHONE, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-fw1');
  await page.click('.page-head [data-action="edit"]');
  const [top, bottom] = await page.run(() => {
    document.documentElement.style.setProperty('--keyboard', '336px');
    const box = document.querySelector('dialog').getBoundingClientRect();
    return [box.top, box.bottom];
  });
  assert.ok(top >= 0 && bottom <= PHONE.height - 336, `from ${top} to ${bottom}`);
});

inBrowser(
  'the buttons of a dialog are all inside it on the smallest phone as well',
  { width: 320, height: 568, phone: true },
  async (page) => {
    await openSite(page);
    await visit(page, '#/r/dev-fw1');
    await page.click('#assign-ip');
    await page.type('10.50.0.77');
    await page.press('Enter');
    await page.run(() => document.querySelector('[data-action="close-site"]').click());
    assert.deepEqual(await buttons(page), ['Discard changes', 'Cancel', 'Download, blue']);
    const [box, ...rows] = await page.run(() =>
      [document.querySelector('dialog'), ...document.querySelectorAll('dialog footer button')].map(
        (one) => {
          const { left, right, top } = one.getBoundingClientRect();
          return { left, right, top };
        },
      ),
    );
    for (const { left, right } of rows) assert.ok(left > box.left && right < box.right);
    const [discard, cancel, download] = rows;
    assert.ok(discard.top < cancel.top, 'what loses something is on a line of its own');
    assert.equal(cancel.top, download.top);
  },
);

inBrowser(
  'a page that opens at a port is not left moved over sideways',
  { width: 874 },
  async (page) => {
    await openSite(page);
    // Safari does this by itself now and then, while it is still placing a new page.
    await page.run(() => {
      document.body.style.minWidth = '200vw';
      window.scrollTo(62, 0);
    });
    assert.equal(await page.run(() => window.scrollX), 62);
    await visit(page, '#/r/if-dev-sw-poe1-p2');
    assert.equal(await page.run(() => window.scrollX), 0);
  },
);

/** The first of these things that can be seen under the bar and the headings of a list. */
const firstSeen = (page, what) =>
  page.run((wanted) => {
    const heads = document.querySelector('th')?.getBoundingClientRect().bottom ?? 0;
    const bar = document.querySelector('.topbar').getBoundingClientRect().bottom;
    const isSeen = ({ top, height }) => top + height / 2 > Math.max(bar, heads);
    const all = [...document.querySelectorAll(wanted)];
    return all.findIndex((element) => isSeen(element.getBoundingClientRect()));
  }, what);

/** Someone scrolls down to somewhere, a while after they last turned the phone. */
const goDown = async (page, top) => {
  await wait(250);
  await page.run((y) => window.scrollTo(0, y), top);
  await page.settle();
};

inBrowser('a phone that is unfolded goes on where it was, and folded too', PHONE, async (page) => {
  await openSite(page);
  const isTabSeen = () =>
    page.run(() => {
      const tab = document.querySelector('.tabrow [aria-current]').getBoundingClientRect();
      return tab.left >= 0 && tab.right <= innerWidth;
    });
  for (const [hash, top, what] of [
    ['#/people', 900, 'tbody tr'],
    ['#/r/dev-sw-poe1', 1000, '.sheet'],
  ]) {
    await visit(page, hash);
    await goDown(page, top);
    const before = await firstSeen(page, what);
    assert.ok(before > 0, `${hash} is not scrolled`);
    await page.resize(UNFOLDED.width, UNFOLDED.height);
    assert.equal(await firstSeen(page, what), before, `${hash}, unfolded`);
    await page.resize(PHONE.width, PHONE.height);
    assert.equal(await firstSeen(page, what), before, `${hash}, folded again`);
    assert.ok(await isTabSeen(), `${hash}: the section that this is in has its tab in sight`);
  }
});

inBrowser('that is so after a form as well', PHONE, async (page) => {
  await openSite(page);
  await visit(page, '#/r/dev-sw-poe1');
  const inForm = {
    'was only scrolled': () =>
      page.run(() => document.querySelector('.dialog-body').scrollBy(0, 200)),
    'changed something': async () => {
      await page.run(() => document.querySelector('dialog [name="name"]').select());
      await page.type('Spare Switch');
    },
  };
  for (const [what, act] of Object.entries(inForm)) {
    await goDown(page, 1000);
    const before = await firstSeen(page, '.sheet');
    assert.ok(before > 0);
    await page.run(() => document.querySelector('.page-head [data-action="edit"]').click());
    await act();
    await page.settle();
    await page.click('dialog [type="submit"]');
    await page.resize(UNFOLDED.width, UNFOLDED.height);
    assert.equal(await firstSeen(page, '.sheet'), before, `after a form that ${what}`);
    await page.resize(PHONE.width, PHONE.height);
  }
  assert.equal(await page.run(() => document.querySelector('h1').textContent), 'Spare Switch');
});

/* ---------------------------------- paper ---------------------------------- */

inBrowser(
  'a list with more columns than fit on paper has all of them there',
  { width: 718 },
  async (page) => {
    const columns = [
      'role',
      'address',
      'place',
      'rack',
      'user',
      'ports',
      'model',
      'serial',
      'updated',
    ];
    await page.run(
      (chosen) =>
        localStorage.setItem('sitegraph-lists', JSON.stringify({ devices: { columns: chosen } })),
      columns,
    );
    await page.go();
    await openSite(page);
    await visit(page, '#/devices');
    await page.tell('Emulation.setEmulatedMedia', { media: 'print' });
    const { across, cut, there } = await page.run(() => {
      const cells = [...document.querySelectorAll('th, td')];
      return {
        across: Math.max(...cells.map((cell) => cell.getBoundingClientRect().right)),
        cut: cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length,
        there: [...document.querySelectorAll('th')].filter((th) => th.offsetWidth).length,
      };
    });
    assert.equal(there, columns.length + 1);
    assert.ok(across <= 718, `${across}`);
    assert.equal(cut, 0);
  },
);

inBrowser('all of the map is on one sheet of paper, whichever way that lies', {}, async (page) => {
  await openSite(page);
  await visit(page, '#/map');
  const [letter, small] = [
    { paperWidth: 8.5, paperHeight: 11 },
    { paperWidth: 5.83, paperHeight: 8.27 }, // so narrow that it gets the page of a phone
  ];
  for (const paper of [letter, small, { ...letter, landscape: true }]) {
    const { data } = await page.tell('Page.printToPDF', paper);
    const sheets = Buffer.from(data, 'base64')
      .toString('latin1')
      .match(/\/Type \/Page\b/g);
    assert.equal(sheets.length, 1, JSON.stringify(paper));
  }
  // The dots behind it are for the screen.
  await page.tell('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(
    await page.run(() => getComputedStyle(document.querySelector('.map-dots')).display),
    'none',
  );
});
