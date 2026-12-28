/**
 * Moving around the map: with fingers, a mouse, a trackpad or the keyboard. Its frame scrolls
 * like any other part of a page, so a wheel does that by itself. Everything else comes down to
 * one thing: a spot of the map goes to a point of the screen, in some size.
 *
 * The map is resized where it is, without drawing the page again: that would be slow, and would
 * take the element away that a finger is on.
 */

import { fitLabel, LEGIBLE, mapSize } from './views/map.js';

const LARGEST = 3;
/** Any smaller, and a finger cannot tell one device from the next. A tap brings them closer. */
const TOUCHABLE = 0.6;
/** What moves less than so many pixels has not moved: nobody taps without a tremble. */
const SLACK = 5;
/** Two taps within so many milliseconds, and that near to each other, are one thing. */
const TWICE = { time: 300, near: 30 };
/** The dots behind the map: how far apart, the nearest they get to each other, and how wide. */
const DOTS = { apart: 32, least: 18, wide: 2.5 };

/**
 * @param {HTMLElement} root
 * @param {{mapZoom: number|'fit'|null}} ui  where the size of the map is kept
 * @param {() => boolean} canGlide  whether someone minds that things move by themselves
 * @param {() => void} atRest       told once the map is where it was going
 */
export function createMapView(root, ui, canGlide, atRest) {
  const frameOf = () => root.querySelector('.map-frame');
  const svgOf = () => /** @type {SVGSVGElement} */ (root.querySelector('svg.map'));
  const frameAt = (event) => event.target.closest?.('.map-frame');
  const pointOf = ({ clientX, clientY }) => ({ x: clientX, y: clientY });
  const middleOf = ({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2 });
  const boxOf = (element) => element.getBoundingClientRect();

  /** What can be seen of the map, down to the controls that lie over it. */
  function sight() {
    const frame = frameOf();
    const { left, top } = boxOf(frame);
    const foot = parseFloat(getComputedStyle(frame).paddingBottom);
    return { left, top, width: frame.clientWidth, height: frame.clientHeight - foot };
  }

  /** How large the map is now, whatever decided that. */
  const sizeNow = () => svgOf().getScreenCTM().a;

  /** All of it at once is as small as it gets, unless there is little of it. */
  function smallest() {
    const { width, height } = svgOf().viewBox.baseVal;
    const seen = sight();
    return Math.min(0.5, seen.width / width, seen.height / height);
  }

  /** The spot of the map that is at a point of the screen. */
  const spotAt = ({ x, y }) => new DOMPoint(x, y).matrixTransform(svgOf().getScreenCTM().inverse());

  /** Put a spot of the map at a point of the screen, or as near to it as the edges let it. */
  function put(spot, { x, y }) {
    const now = spot.matrixTransform(svgOf().getScreenCTM());
    frameOf().scrollBy({ left: now.x - x, top: now.y - y, behavior: 'instant' });
  }

  /**
   * The dots behind the map are drawn with it, as dotted lines, so each of them stays at its
   * spot. As a background they would tremble while the map is resized: Safari makes the space
   * between the tiles of one a whole number of pixels. When they get too close, every other
   * one goes.
   * @param {number} [around]  how many times the window they go on beyond what can be scrolled to
   */
  function placeDots(around = 0) {
    const frame = frameOf();
    if (!frame) return;
    const { a: size, e, f } = svgOf().getScreenCTM();
    let apart = DOTS.apart;
    while (apart * size < DOTS.least) apart *= 2;
    const { left, top } = boxOf(frame);
    /** The first of them in a direction, and how many follow. */
    const reach = (start, seen, all) => {
      const first = Math.floor((start - around * seen) / size / apart);
      return [first * apart, Math.ceil((all + 2 * around * seen) / size / apart) + 1];
    };
    const [x, across] = reach(left - frame.scrollLeft - e, frame.clientWidth, frame.scrollWidth);
    const [y, down] = reach(top - frame.scrollTop - f, frame.clientHeight, frame.scrollHeight);
    const rows = Array.from({ length: down }, (_, i) => `M${x} ${y + i * apart}h${across * apart}`);
    const dots = svgOf().querySelector('.map-dots');
    dots.setAttribute('d', rows.join(''));
    dots.setAttribute('stroke-dasharray', `0 ${apart}`);
    dots.setAttribute('stroke-width', `${DOTS.wide / size}`);
  }

  /** @param {number|'fit'|null} size */
  function draw(size) {
    const svg = svgOf();
    const isNumber = typeof size === 'number';
    ui.mapZoom = isNumber ? Math.min(LARGEST, Math.max(smallest(), size)) : size;
    svg.setAttribute('style', mapSize(ui.mapZoom, svg.viewBox.baseVal.width));
    root.querySelector('[data-action="map-zoom"][data-by="0"]').textContent = fitLabel(ui.mapZoom);
    placeDots();
  }

  /** Draw it in another size. What is at one point of the screen stays there. */
  function resize(size, at = middleOf(sight())) {
    const spot = spotAt(at);
    draw(size);
    put(spot, at);
  }

  /** Change what is in sight, and let the eye follow it to where it goes. */
  function smoothly(change) {
    const svg = svgOf();
    if (!svg) return;
    stop();
    const before = svg.getScreenCTM();
    change();
    if (!canGlide()) return;
    placeDots(1); // while it grows, more can be seen than there will be
    const after = svg.getScreenCTM();
    const by = before.a / after.a;
    const { left, top } = boxOf(svg);
    const x = before.e - left - by * (after.e - left);
    const y = before.f - top - by * (after.f - top);
    const from = `translate(${x}px, ${y}px) scale(${by})`;
    const how = { duration: 220, easing: 'ease-out' };
    svg.animate({ transform: [from, 'none'] }, how).onfinish = atRest;
  }

  /** So many times as large, or a size of its own. */
  const zoom = (by) => smoothly(() => resize(sizeNow() * by));
  const fit = (size) => smoothly(() => resize(size));

  /** Scroll the map so that a device sits in the middle of what can be seen. */
  function center(element, { vertical = true } = {}) {
    if (!element) return;
    const [to, from] = [middleOf(boxOf(element)), middleOf(sight())];
    const top = vertical ? to.y - from.y : 0;
    frameOf().scrollBy({ left: to.x - from.x, top, behavior: 'instant' });
  }

  /** Bring a device into view, in a size that can be read, and mark it. */
  function show(device) {
    if (!device) return;
    root.querySelector('.map [aria-current]')?.removeAttribute('aria-current');
    device.setAttribute('aria-current', 'true');
    if (sizeNow() < LEGIBLE) draw(null);
    center(device);
  }

  /** The same from what is in sight now, so that the eye can follow. It gets the keyboard too. */
  const jump = (device) =>
    smoothly(() => {
      show(device);
      device?.focus({ preventScroll: true });
    });

  /** Hold on to what is in the middle, to put it back there in a window of another size. */
  function hold() {
    const frame = frameOf();
    if (!frame) return null;
    const spot = spotAt(middleOf(sight()));
    const isTop = !frame.scrollTop; // and that is where it stays
    return () => {
      if (!frameOf()) return; // another page is open by now, or no site at all
      put(spot, middleOf(sight()));
      if (isTop) frameOf().scrollTop = 0;
    };
  }

  // Going from device to device with Tab, the one that has the keyboard is always in view.
  root.addEventListener('focusin', (event) => {
    if (!frameAt(event) || !event.target.matches(':focus-visible')) return;
    stop(); // or the device is not yet where it will be
    const [box, seen] = [boxOf(event.target), sight()];
    const isSeen =
      box.left >= seen.left &&
      box.right <= seen.left + seen.width &&
      box.top >= seen.top &&
      box.bottom <= seen.top + seen.height;
    if (!isSeen) center(event.target);
  });

  /* ---------- a wheel, and a trackpad ---------- */

  // The wheel scrolls. With ⌘ or Ctrl it zooms, and so does a pinch on a trackpad, which
  // arrives as the wheel with Ctrl. What a trackpad still sends after the key is let go
  // belongs to it, or the map would run off.
  let zooming = -Infinity;
  root.addEventListener(
    'wheel',
    (event) => {
      if (!frameAt(event)) return;
      stop();
      const { deltaY, timeStamp } = event;
      const isZoom = event.ctrlKey || event.metaKey || timeStamp - zooming < 150;
      if (!isZoom) return;
      event.preventDefault();
      zooming = timeStamp;
      // Two fingers that pinch send many small steps. A wheel sends one large one.
      const isPinch = event.ctrlKey && Math.abs(deltaY) < 50;
      const step = isPinch ? Math.max(-10, Math.min(10, deltaY)) / 100 : deltaY / 500;
      resize(sizeNow() * Math.exp(-step), pointOf(event));
    },
    { passive: false },
  );

  // Safari has events of its own for a pinch, and would zoom the whole page.
  let pinch = null;
  const onPinch = (type, work) =>
    root.addEventListener(
      type,
      (event) => {
        if (!frameAt(event)) return;
        event.preventDefault();
        if (!held.size) work(event); // fingers on a screen are followed one by one, below
      },
      { passive: false },
    );
  onPinch('gesturestart', (event) => {
    pinch = { size: sizeNow(), at: pointOf(event), spot: spotAt(pointOf(event)) };
  });
  onPinch('gesturechange', ({ scale }) => {
    if (!pinch) return;
    draw(pinch.size * scale);
    put(pinch.spot, pinch.at);
  });
  onPinch('gestureend', () => (pinch = null));

  /* ---------- fingers, and the mouse ---------- */

  const held = new Map(); // what is down on the map: where each of them is
  let grip = null; // how they hold it: at which point, by which spot of it, and in what size
  let isMoved = false; // whether the map went along. Then letting go of a device is not a click
  let isStretching = false; // a second tap that is not let go: up and down is smaller and larger
  let trail = []; // where they were in the last moments, for the speed that the map goes on with
  let gliding = 0; // the next step of that
  let lastTap = null;

  const between = () => {
    const all = [...held.values()];
    const sum = (key) => all.reduce((total, one) => total + one[key], 0) / all.length;
    return { x: sum('x'), y: sum('y') };
  };
  const apart = () => {
    const [a, b] = held.values();
    return b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
  };

  /** Take hold of the map, when there is a finger more or less than before. */
  function take() {
    const at = between();
    grip = { at, spot: spotAt(at), size: sizeNow(), apart: apart() };
    trail = [];
  }

  /** @returns {boolean} whether the map was still moving by itself */
  function stop() {
    const growing = svgOf().getAnimations();
    const isOn = gliding > 0 || growing.length > 0;
    for (const one of growing) one.finish();
    cancelAnimationFrame(gliding);
    gliding = 0;
    return isOn;
  }

  /** Where the fingers were in the last moments before a time, and not what came earlier. */
  const lately = (now) => trail.filter(({ time }) => now - time < 100);

  /** Let go of the map while it moves, and it moves on for a little, slower and slower. */
  function glide(now) {
    const [first, ...rest] = lately(now);
    const last = rest.at(-1);
    if (!last || !canGlide()) return; // it was at rest before it was let go
    const frame = frameOf();
    const time = Math.max(16, now - first.time);
    const speed = [(first.at.x - last.at.x) / time, (first.at.y - last.at.y) / time];
    const at = [frame.scrollLeft, frame.scrollTop];
    let before = performance.now();
    const step = (time) => {
      const passed = time - before;
      before = time;
      at.forEach((from, i) => (at[i] = from + speed[i] * passed));
      frame.scrollTo({ left: at[0], top: at[1], behavior: 'instant' });
      // At an edge there is no more to come that way.
      [frame.scrollLeft, frame.scrollTop].forEach((is, i) => {
        speed[i] = Math.abs(is - at[i]) > 1 ? 0 : speed[i] * Math.exp(-passed / 325);
      });
      const isOn = frame.isConnected && Math.hypot(...speed) > 0.02;
      gliding = isOn ? requestAnimationFrame(step) : 0;
    };
    gliding = requestAnimationFrame(step);
  }

  /**
   * One finger tapped. On a map that is too small to hit anything, that brings it closer, and
   * so does a second tap anywhere.
   */
  function tap(event) {
    const isSmall = sizeNow() < TOUCHABLE;
    if (!isStretching && !isSmall) {
      lastTap = { ...pointOf(event), time: event.timeStamp };
      return;
    }
    isMoved = true; // so the device under it does not open
    smoothly(() => resize(isSmall ? 1 : sizeNow() * 2, pointOf(event)));
  }

  root.addEventListener('pointerdown', (event) => {
    const frame = frameAt(event);
    if (!frame) return;
    const at = pointOf(event);
    const isMouse = event.pointerType === 'mouse';
    const { left, top } = boxOf(frame);
    const isOnBar = at.x - left > frame.clientWidth || at.y - top > frame.clientHeight;
    if (isMouse && (event.button !== 0 || isOnBar)) return;
    if (event.isPrimary) held.clear(); // the first of them, so no other can be down
    if (!held.size) isMoved = stop(); // what stops the map is not a click either
    const isSoon = !held.size && lastTap && event.timeStamp - lastTap.time < TWICE.time;
    isStretching = isSoon && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) < TWICE.near;
    lastTap = null;
    held.set(event.pointerId, at);
    take();
  });

  document.addEventListener('pointermove', (event) => {
    if (!held.has(event.pointerId)) return;
    // Let go of outside the window, or another page came while it was held.
    if (!event.buttons || !frameOf()) return letGo(event);
    held.set(event.pointerId, pointOf(event));
    const at = between();
    const down = at.y - grip.at.y;
    if (!isMoved) {
      if (held.size < 2 && Math.hypot(at.x - grip.at.x, down) < SLACK) return;
      isMoved = true;
      frameOf().classList.add('dragging');
      if (held.size < 2) return take(); // it goes along from here, without a jump
    }
    if (isStretching) {
      draw(grip.size * Math.exp(down / 150));
      return put(grip.spot, grip.at);
    }
    if (held.size > 1) draw((grip.size * apart()) / grip.apart);
    put(grip.spot, at);
    trail = [...lately(event.timeStamp), { at, time: event.timeStamp }];
  });

  function letGo(event) {
    if (!held.delete(event.pointerId) || !frameOf()) return;
    if (held.size) return take();
    frameOf().classList.remove('dragging');
    if (event.pointerType === 'mouse' || event.type !== 'pointerup') return;
    if (!isMoved) tap(event);
    else if (!isStretching) glide(event.timeStamp);
  }
  document.addEventListener('pointerup', letGo);
  document.addEventListener('pointercancel', letGo);

  root.addEventListener('dragstart', (event) => frameAt(event) && event.preventDefault());
  // The click that ends a move opens nothing. One from the keyboard counts no clicks.
  document.addEventListener(
    'click',
    (event) => {
      if (!isMoved || !event.detail || !frameAt(event)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );

  window.addEventListener('resize', () => placeDots()); // how the map opens goes by the window
  return { center, fit, hold, jump, placeDots, show, zoom };
}
