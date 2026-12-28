/** Moving around the map, in a real browser: with fingers, a wheel, a trackpad and the mouse. */

import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

import { PHONE, UNFOLDED, back, choose, inBrowser, openSite, placeOf, visit } from './browser.js';

/** Which spot of the map is at a point of the screen, and how large the map is there. */
const under = (page, [x, y]) =>
  page.run(
    (left, top) => {
      const now = document.querySelector('svg.map').getScreenCTM();
      const spot = new DOMPoint(left, top).matrixTransform(now.inverse());
      return { x: spot.x, y: spot.y, size: now.a };
    },
    x,
    y,
  );

/** The same spot, as far as anyone can see. */
const assertSame = (is, was, message) => {
  const off = Math.hypot(is.x - was.x, is.y - was.y) * is.size;
  assert.ok(off < 2, `${message}: ${off.toFixed(1)} pixels off`);
};
const assertTimes = (is, was, by) =>
  assert.ok(Math.abs(is.size / was.size / by - 1) < 0.02, `${is.size / was.size}, not ${by}`);

const openMap = async (page) => {
  await openSite(page);
  await visit(page, '#/map');
};
const press = (page, by) => page.click(`[data-action="map-zoom"][data-by="${by}"]`);
const place = (page) => page.run(() => location.hash);

/** The middle of a device that can be seen. */
const aDevice = (page) =>
  page.run(() => {
    const isAt = (node, x, y) => document.elementFromPoint(x, y)?.closest('a') === node;
    for (const node of document.querySelectorAll('.map-node')) {
      const { left, top, width, height } = node.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      if (isAt(node, x, y)) return [x, y];
    }
    throw new Error('There is no device in sight');
  });

/** The spot in the middle of what can be seen of the map, and how far down that is. */
const middle = async (page) => {
  const [at, down] = await page.run(() => {
    const frame = document.querySelector('.map-frame');
    const { left, top } = frame.getBoundingClientRect();
    const high = frame.clientHeight - parseFloat(getComputedStyle(frame).paddingBottom);
    return [[left + frame.clientWidth / 2, top + high / 2], frame.scrollTop];
  });
  return { ...(await under(page, at)), down };
};

/** Let things move by themselves, as they do for most people. */
const withMotion = (page) =>
  page.tell('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });

/**
 * The dots behind the map on a picture of the page: how many spots there are for one, how many
 * of those are empty, how far apart they are, and how far a dot is from its spot, at most.
 * Chrome moves the whole map by a part of a pixel, and that does not count. Only the ground
 * around the map is looked at, because there is nothing else on it.
 */
const dotsOf = async (page, least = 18) => {
  const { data } = await page.tell('Page.captureScreenshot', { format: 'png' });
  return page.run(
    async (png, closest) => {
      const bytes = Uint8Array.from(atob(png), (letter) => letter.charCodeAt(0));
      const picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const paint = new OffscreenCanvas(picture.width, picture.height).getContext('2d');
      paint.drawImage(picture, 0, 0);
      const [svg, frame] = ['svg.map', '.map-frame'].map((one) => document.querySelector(one));
      const { a: size, e, f } = svg.getScreenCTM();
      const { width, height } = svg.viewBox.baseVal;
      const { left, top } = frame.getBoundingClientRect();
      const right = left + frame.clientWidth; // the bar to scroll with is beyond that
      const tools = document.querySelector('.map-tools').getBoundingClientRect();
      const foot = tools.top - 40; // above their shadow
      let apart = 32;
      while (apart * size < closest) apart *= 2;
      const half = Math.floor((apart * size) / 2);
      const wide = 2 * half * devicePixelRatio;

      /** The middle of all that differs from the ground, halfway to the dots around a spot. */
      const dotAt = (x, y) => {
        const corner = [x - half, y - half].map((at) => Math.round(at * devicePixelRatio));
        const { data: seen } = paint.getImageData(...corner, wide, wide);
        const sum = [0, 0, 0];
        for (let i = 0; i < wide * wide; i += 1) {
          const ink = Math.abs(seen[4 * i] - seen[0]);
          sum[0] += ink * ((i % wide) + 0.5);
          sum[1] += ink * (Math.floor(i / wide) + 0.5);
          sum[2] += ink;
        }
        return corner.map((at, i) => (at + sum[i] / sum[2]) / devicePixelRatio);
      };
      const off = [];
      const first = (from) => Math.ceil((from + half + 1) / size / apart) * apart;
      for (let x = first(left - e); e + x * size + half < right; x += apart)
        for (let y = first(top - f); f + y * size + half < foot; y += apart) {
          const isOnMap = x > -apart && x < width + apart && y > -apart && y < height + apart;
          const spot = [e + x * size, f + y * size];
          if (!isOnMap) off.push(dotAt(...spot).map((at, i) => at - spot[i]));
        }
      const there = off.filter(([x]) => !Number.isNaN(x));
      const all = [0, 1].map((i) => there.reduce((sum, one) => sum + one[i], 0) / there.length);
      return {
        spots: off.length,
        empty: off.length - there.length,
        apart: apart * size,
        off: Math.max(0, ...there.map(([x, y]) => Math.hypot(x - all[0], y - all[1]))),
      };
    },
    data,
    least,
  );
};

/** From one point to another, in so many steps. */
const line = ([x1, y1], [x2, y2], steps = 8) =>
  Array.from({ length: steps + 1 }, (_, i) => [
    x1 + ((x2 - x1) * i) / steps,
    y1 + ((y2 - y1) * i) / steps,
  ]);

inBrowser('the map goes along with a finger, and opens nothing on the way', PHONE, async (page) => {
  await openMap(page);
  const [x, y] = await aDevice(page);
  const way = line([x, y], [x - 120, y + 60]);
  const held = await under(page, way[1]); // from there on it is no tap
  await page.touch(way.map((at) => [at]));
  // The map is at its top, so it goes along to the side only.
  assert.ok(Math.abs((await under(page, way.at(-1))).x - held.x) * held.size < 2);
  // Slanted, where there is more to see both ways.
  const back = line([200, 500], [260, 380]);
  const spot = await under(page, back[1]);
  await page.touch(back.map((at) => [at]));
  assertSame(await under(page, back.at(-1)), spot, 'both ways at once');
  // To the right, that would open the menu on any other page.
  await page.touch(line([100, 400], [330, 400]).map((at) => [at]));
  assert.equal(await page.run(() => document.querySelector('.rail').dataset.open), 'false');
  assert.equal(await place(page), '#/map');
});

inBrowser('two fingers zoom the map between them, and move it too', PHONE, async (page) => {
  await openMap(page);
  await press(page, 1.25);
  const middle = [195, 400];
  const before = await under(page, middle);
  const fingers = (far, [x, y]) => [
    [x - far, y - far],
    [x + far, y + far],
  ];
  const wider = [30, 40, 50, 60].map((far) => fingers(far, middle));
  await page.touch(wider);
  assertTimes(await under(page, middle), before, 2);
  assertSame(await under(page, middle), before, 'what was between them');

  // One of them is let go, and the other goes on by itself: nothing jumps.
  const [first] = wider.at(-1);
  const now = await under(page, first);
  const [x, y] = first;
  await page.touch([...wider, [first], [[x + 20, y - 20]], [[x + 40, y - 40]]]);
  const { size } = await under(page, middle);
  assert.ok(size > now.size);
  assert.equal(await place(page), '#/map');
});

inBrowser('a tap opens a device, once there is something to aim at', PHONE, async (page) => {
  await openMap(page);
  await press(page, 0); // all of it at once
  const small = await aDevice(page);
  const before = await under(page, small);
  assert.ok(before.size < 0.6, `${before.size}`);
  await page.touch([[small]]);
  assert.equal(await place(page), '#/map');
  const closer = await under(page, small);
  assert.equal(closer.size, 1);
  assertSame(closer, before, 'what was tapped');
  await page.touch([[await aDevice(page)]]);
  assert.match(await place(page), /^#\/r\//);
});

inBrowser('a second tap zooms, and one that is held goes both ways', PHONE, async (page) => {
  await openMap(page);
  const empty = await page.run(() => {
    const isFree = (x, y) => document.elementFromPoint(x, y).matches('.map-frame, svg.map');
    for (let y = 150; y < 600; y += 5)
      for (let x = 40; x < 350; x += 5) if (isFree(x, y) && isFree(x, y + 8)) return [x, y];
  });
  const before = await under(page, empty);
  await page.touch([[empty]]);
  assertTimes(await under(page, empty), before, 1);
  await page.touch([[empty]]);
  assertTimes(await under(page, empty), before, 2);

  await wait(320); // so that the next one is a first tap again
  await page.touch([[empty]]);
  const [x, y] = empty;
  await page.touch(line(empty, [x, y - 80]).map((at) => [at]));
  const after = await under(page, empty);
  assert.ok(after.size < before.size * 1.4, `${after.size / before.size}`);
  assert.equal(await place(page), '#/map');
});

inBrowser('the map goes on after a flick, and stops under a finger', PHONE, async (page) => {
  await openMap(page);
  await withMotion(page);
  await press(page, 1.25);
  await wait(300);
  const way = line([200, 560], [140, 300]).map((at) => [at]);
  const { top: from } = await placeOf(page, '.map-frame');
  await page.touch(way, { rest: 200 });
  const { top: held } = await placeOf(page, '.map-frame');
  assert.ok(held - from > 150, 'it went along');
  await wait(100);
  assert.equal((await placeOf(page, '.map-frame')).top, held, 'it was at rest when it was let go');

  await page.touch(way.toReversed());
  const { top: early } = await placeOf(page, '.map-frame');
  await wait(60);
  assert.ok((await placeOf(page, '.map-frame')).top < early, 'it goes on');
  await page.touch([[await aDevice(page)]]);
  const { top: still } = await placeOf(page, '.map-frame');
  await wait(100);
  assert.equal((await placeOf(page, '.map-frame')).top, still);
  assert.equal(await place(page), '#/map');
});

inBrowser('the map runs on under the bar of the browser on a phone', PHONE, async (page) => {
  await openMap(page);
  const [frame, tools, end] = await page.run(() => {
    const element = document.querySelector('.map-frame');
    element.scrollTop = element.scrollHeight;
    return [element, document.querySelector('.map-tools'), document.querySelector('svg.map')].map(
      (one) => one.getBoundingClientRect().toJSON(),
    );
  });
  assert.ok(frame.bottom >= PHONE.height + 100, `${frame.bottom}`);
  assert.ok(tools.bottom < PHONE.height, `${tools.bottom}`);
  assert.ok(end.bottom < tools.top, 'the last of it can be seen above the controls');
  assert.equal(await page.run(() => document.scrollingElement.scrollTop), 0);
});

inBrowser('unfolding a phone keeps the middle of the map there', PHONE, async (page) => {
  await openMap(page);
  const scroll = async (left, top) => {
    await page.run((x, y) => document.querySelector('.map-frame').scrollTo(x, y), left, top);
    await page.settle();
  };
  for (let i = 0; i < 3; i++) await press(page, 1.25); // so that it goes past the edges of both

  await scroll(420, 0);
  const atTop = await middle(page);
  await page.resize(UNFOLDED.width, UNFOLDED.height);
  const opened = await middle(page);
  assertSame({ ...opened, y: atTop.y }, atTop, 'what is in the middle, unfolded');
  assert.deepEqual([atTop.down, opened.down], [0, 0], 'the top of the map stays at the top');

  await wait(250); // a scroll right after that is not someone who goes on
  await scroll(150, 300);
  const further = await middle(page);
  assert.equal(further.down, 300);
  await page.resize(PHONE.width, PHONE.height);
  assertSame(await middle(page), further, 'what is in the middle, folded again');

  // Once the site is closed there is no map to go back to, and nothing goes wrong.
  await page.run(() => document.querySelector('[data-action="close-site"]').click());
  await page.settle();
  await page.resize(UNFOLDED.width, UNFOLDED.height);
  assert.equal(await page.run(() => document.querySelector('.map-frame')), null);
});

/** The device that is marked on the map: its place there, and what someone sees of it. */
const marked = (page) =>
  page.run(() => {
    const [device, ...others] = document.querySelectorAll('.map [aria-current]');
    if (!device || others.length) throw new Error(`${others.length + 1} or none are marked`);
    const { x, y, width, height } = device.getBBox();
    const fill = (one) => getComputedStyle(one.querySelector('.map-box')).fill;
    return {
      ...{ x: x + width / 2, y: y + height / 2 },
      href: device.getAttribute('href'),
      isSeen: fill(device) !== fill(document.querySelector('.map a:not([aria-current])')),
      hasKeyboard: document.activeElement === device,
    };
  });

inBrowser(
  'a jump ends at the device, and unfolding a phone keeps it there',
  PHONE,
  async (page) => {
    await openMap(page);
    await withMotion(page);
    for (let i = 0; i < 3; i++) await press(page, 1.25);
    await wait(300);
    await page.press('Tab'); // someone with a keyboard also sees where it is
    const entries = await page.run(() => history.length);
    for (const id of ['dev-sw-core', 'dev-sw-poe1']) {
      await choose(page, '#map-jump', id);
      await wait(300); // it glides there
      const device = await marked(page);
      assert.equal(device.href, `#/r/${id}`);
      assert.ok(device.isSeen && device.hasKeyboard);
      assertSame({ ...(await middle(page)), y: device.y }, device, 'the device that was asked for');
      assert.equal(await place(page), `#/map/${id}`);
    }
    assert.equal(await page.run(() => history.length), entries, 'one step back leaves the map');
    await page.resize(UNFOLDED.width, UNFOLDED.height);
    const device = await marked(page);
    assertSame({ ...(await middle(page)), y: device.y }, device, 'the same one, unfolded');
    // Someone looks around a little, and then something has the page drawn again.
    await page.run(() => document.querySelector('.map-frame').scrollBy(60, 40));
    const around = await middle(page);
    await page.run(() => {
      document.querySelector('svg.map').classList.add('old');
      new BroadcastChannel('sitegraph').postMessage('changed');
    });
    await page.until(() => document.querySelector('svg.map:not(.old)'));
    assertSame(await middle(page), around, 'the map is where it was');
    assert.equal((await marked(page)).href, device.href);
  },
);

inBrowser(
  'a tap on the page of a device shows it on the map, and back again',
  PHONE,
  async (page) => {
    await openMap(page);
    await press(page, 0); // all of it at once, where nothing can be read
    const id = 'dev-prt-office';
    await visit(page, `#/r/${id}`);
    const link = await page.run(() => {
      const element = document.querySelector('#part-path-to-the-internet .sheet-head a');
      element.scrollIntoView({ block: 'center' });
      const { left, top, width, height } = element.getBoundingClientRect();
      return [left + width / 2, top + height / 2];
    });
    await page.settle();
    const down = await page.run(() => document.scrollingElement.scrollTop);
    assert.ok(down > 0);
    await page.touch([[link]]);
    assert.equal(await place(page), `#/map/${id}`);
    const device = await marked(page);
    assert.equal(device.href, `#/r/${id}`);
    assert.ok(device.isSeen && device.hasKeyboard);
    const shown = await middle(page);
    assertSame(shown, device, 'the device is in the middle');
    assert.ok(shown.size >= 0.8, `it can be read at ${shown.size}`);
    await back(page, `#/r/${id}`);
    assert.equal(await page.run(() => document.scrollingElement.scrollTop), down);
  },
);

inBrowser('the keyboard finds a device while the map is still moving', {}, async (page) => {
  await openMap(page);
  for (let i = 0; i < 3; i++) await press(page, 1.25);
  await page.press('Tab');
  await withMotion(page);
  const id = 'map-dev-sw-poe1';
  await page.run((wanted) => {
    document.querySelector('.map-frame').scrollTo(0, 0);
    document.querySelector('[data-action="map-zoom"][data-by="1.25"]').click();
    document.getElementById(wanted).focus({ preventScroll: true }); // as Tab does
  }, id);
  await wait(300);
  const device = await page.run((wanted) => {
    const { x, y, width, height } = document.getElementById(wanted).getBBox();
    return { x: x + width / 2, y: y + height / 2 };
  }, id);
  assertSame({ ...(await middle(page)), y: device.y }, device, 'what has the keyboard');
});

inBrowser('a wheel scrolls the map, and zooms it with ⌘ or Ctrl', {}, async (page) => {
  await openMap(page);
  await press(page, 1.25);
  const at = [700, 400];
  const wheel = async (deltaY, modifiers = 0) => {
    await page.tell('Input.dispatchMouseEvent', {
      ...{ type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY, modifiers },
    });
    await page.settle();
  };
  const [ctrl, meta] = [2, 4];
  const before = await under(page, at);
  for (const key of [meta, ctrl]) {
    const now = await under(page, at);
    await wheel(-100, key);
    assertTimes(await under(page, at), now, Math.exp(0.2));
    assertSame(await under(page, at), now, 'what the mouse is on');
  }
  // What a trackpad sends after the key is let go still belongs to it.
  const larger = await under(page, at);
  await wheel(40);
  assert.ok((await under(page, at)).size < larger.size);
  await wait(200);
  const { size } = await under(page, at);
  const { top } = await placeOf(page, '.map-frame');
  await wheel(40);
  await page.until((was) => document.querySelector('.map-frame').scrollTop > was, top);
  assert.equal((await under(page, at)).size, size);

  assert.ok(size > before.size);

  // Two fingers on a trackpad come as many small steps with Ctrl.
  await press(page, 0);
  const all = await under(page, at);
  for (let i = 0; i < 10; i += 1) await wheel(-4, ctrl);
  assertTimes(await under(page, at), all, Math.exp(0.4));
});

inBrowser('the dots behind the map stay where they are on it, in any size', {}, async (page) => {
  const sharp = { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false };
  await page.tell('Emulation.setDeviceMetricsOverride', sharp);
  await openMap(page);
  const asserted = async (when, least) => {
    const dots = await dotsOf(page, least);
    const { spots, empty, off } = dots;
    assert.ok(spots > 10 && !empty && off < 0.2, `${when}: ${JSON.stringify(dots)}`);
    return dots;
  };
  const ground = await page.run(
    () => getComputedStyle(document.querySelector('.map-frame')).backgroundImage,
  );
  // Safari makes the space between tiles a whole number of pixels, so they would tremble there.
  // Chrome, which runs this, does not.
  assert.equal(ground, 'none');
  assert.equal(await page.run(() => document.querySelectorAll('.map pattern').length), 0);

  const wheel = { type: 'mouseWheel', x: 400, y: 300, deltaX: 0, deltaY: 20, modifiers: 2 };
  const apart = [];
  for (let i = 0; i < 8; i += 1) {
    await page.tell('Input.dispatchMouseEvent', wheel);
    await page.settle();
    apart.push((await asserted(`step ${i}`)).apart);
  }
  // They got closer, until every other one went.
  assert.ok(apart.some((now, i) => now > apart[i - 1]));
  assert.ok(Math.min(...apart) >= 18);

  await visit(page, '#/devices');
  await visit(page, '#/map');
  await asserted('drawn anew');
  await page.tell('Emulation.setDeviceMetricsOverride', { ...sharp, width: 1500 });
  await page.settle();
  await asserted('in a wider window');

  // They glide along with it, and there are enough of them to do so.
  await withMotion(page);
  await page.run(() => {
    document.querySelector('[data-action="map-zoom"][data-by="1.25"]').click();
    const [gliding] = document.querySelector('svg.map').getAnimations();
    gliding.pause();
    gliding.currentTime = 0;
  });
  await asserted('while it glides', 18 / 1.25); // it has yet to grow
  await page.run(() => document.querySelector('svg.map').getAnimations()[0].finish());

  // There is nothing to scroll to out there.
  await press(page, 0);
  await page.run(() => document.querySelector('svg.map').getAnimations()[0]?.finish());
  const room = await page.run(() => {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } =
      document.querySelector('.map-frame');
    return [scrollWidth - clientWidth, scrollHeight - clientHeight];
  });
  assert.deepEqual(room, [0, 0]);
});

inBrowser('two fingers on the trackpad of a Mac zoom the map in Safari', {}, async (page) => {
  await openMap(page);
  const at = [700, 400];
  const before = await under(page, at);
  // Chrome has no such events, so they are made here the way that Safari sends them.
  const isPageStill = await page.run(
    ([clientX, clientY]) =>
      [
        ['gesturestart', 1],
        ['gesturechange', 1.2],
        ['gesturechange', 1.5],
        ['gestureend', 1.5],
      ].every(([type, scale]) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { clientX, clientY, scale });
        return !document.elementFromPoint(clientX, clientY).dispatchEvent(event);
      }),
    at,
  );
  assert.ok(isPageStill, 'or Safari would zoom the page');
  assertTimes(await under(page, at), before, 1.5);
  assertSame(await under(page, at), before, 'what the pointer is on');
});

inBrowser('the mouse moves the map, and a click opens a device', {}, async (page) => {
  await openMap(page);
  for (let i = 0; i < 3; i += 1) await press(page, 1.25);
  const mouse = (type, [x, y]) =>
    page.tell('Input.dispatchMouseEvent', {
      ...{ type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 },
    });
  const from = await aDevice(page);
  const way = line(from, [from[0] - 90, from[1] - 40]);
  const held = await under(page, way[1]);
  await mouse('mousePressed', way[0]);
  for (const at of way.slice(1)) await mouse('mouseMoved', at);
  await mouse('mouseReleased', way.at(-1));
  await page.settle();
  assertSame(await under(page, way.at(-1)), held, 'what the mouse holds');
  assert.equal(await place(page), '#/map');
  const device = await aDevice(page);
  for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, device);
  await page.settle();
  assert.match(await place(page), /^#\/r\//);
});
