/**
 * The way out: how each device reaches the internet, and what is cut off when one fails.
 *
 * A site file records cables and circuits. It does not say where the internet comes in or
 * which way traffic flows, so that is decided here, and nowhere else:
 *
 * 1. Where the internet comes in. Each part of the site that is cabled together is looked
 *    at on its own. The internet comes in on the devices its internet circuits land on. When
 *    none is recorded there, the best guess is its modems, then its firewalls, then its
 *    routers.
 * 2. The way out from a device. It is the shortest one, but through a firewall wherever
 *    there is one to go through, even if the cabling also offers a way around it (a modem
 *    and a firewall plugged into the same switch look like that). What stands between the
 *    firewall and the internet goes straight out, and so does anything plugged into the
 *    modem and nothing else. A router is a stop like any other.
 * 3. What fails with a device. Every device that has a way out, and has none without it.
 * 4. A device that is wireless is on one of the access points, and a file does not say which.
 *    So its way out goes on where theirs meet, and it fails only when they all do. Where no
 *    access point is recorded, it is taken to be on the gateway of its network.
 */

/**
 * @typedef {object} Line   an internet circuit that lands on a port
 * @property {any} circuit
 * @property {any} port     the port recorded for it
 * @property {any} device   the device it comes in on, which is not always the port's own
 *
 * @typedef {object} Part   devices that are cabled together, directly or through others
 * @property {string[]} ends      ids of the devices the internet comes in on
 * @property {boolean} recorded   true when circuits say so, false when it is a guess
 * @property {boolean} unsure     true when the guess is between several devices. Each of them
 *   then stands in for the others, so more can fail with a device than it seems.
 *
 * @typedef {object} Hop
 * @property {any} device
 * @property {any} [inPort]    the port the path arrives on
 * @property {any} [outPort]   the port it leaves by
 * @property {any} [cable]     the cable on that port
 * @property {number} [points] for a wireless device, how many access points it can be on
 */

/** @param {any} idx  the questions that index() in graph.js answers */
export function findWayOut(idx) {
  const devices = idx.ofType('device');
  const links = new Map(devices.map((device) => [device.id, idx.neighbors(device.id)]));
  const having = (test) => new Set(devices.filter(test).map((device) => device.id));
  const modems = having((device) => idx.role(device).chain.includes('modem'));
  const firewalls = having((device) => idx.role(device).chain.includes('firewall'));
  const routers = having((device) => idx.isGateway(device) && !firewalls.has(device.id));

  /* ---------- where the internet comes in ---------- */

  const isInternet = (circuit) => circuit.attrs.circuitType === 'internet';
  /** @type {Map<string, Line[]>} */
  const lines = new Map(); // device id → the internet circuits that come in on it
  for (const { id } of devices)
    for (const { circuit, port } of idx.circuitsAt(id)) {
      if (!isInternet(circuit)) continue;
      // A port takes one plug, so a circuit recorded on a port that is cabled to a modem or
      // a router comes in through that.
      const far = idx.linkOf(port.id)?.device?.id;
      const at = !modems.has(id) && (modems.has(far) || routers.has(far)) ? far : id;
      const line = { circuit, port, device: idx.byId.get(at) };
      lines.set(at, [...(lines.get(at) ?? []), line]);
    }
  const unplaced = idx
    .ofType('circuit')
    .filter((circuit) => isInternet(circuit) && !idx.target(circuit.id, 'terminated_at'));

  /** @type {Map<string, Part>} */
  const parts = new Map(); // device id → the part of the site it is in
  for (const { id: first } of devices) {
    if (parts.has(first)) continue;
    const part = { ends: [], recorded: false, unsure: false };
    parts.set(first, part);
    const ids = [first];
    for (const id of ids)
      for (const { device } of links.get(id)) {
        if (parts.has(device.id)) continue;
        parts.set(device.id, part);
        ids.push(device.id); // the loop above goes on to it
      }
    const on = [lines, modems, firewalls, routers].find((kind) => ids.some((id) => kind.has(id)));
    part.ends = ids.filter((id) => on?.has(id));
    part.recorded = on === lines;
    part.unsure = !part.recorded && part.ends.length > 1;
  }
  const ends = having((device) => parts.get(device.id).ends.includes(device.id));

  /* ---------- walking in from there ---------- */

  // Nothing goes back in through a modem or router that the internet comes in on.
  const closed = having(({ id }) => ends.has(id) && (modems.has(id) || routers.has(id)));

  /**
   * How many cables away each device is, nearest first. There are two counts: outside, with
   * no firewall on the way, and inside, with one. A switch that a modem and a firewall share
   * has both.
   */
  function walk({ from = ends, without = '' } = {}) {
    const outside = new Map();
    const inside = new Map();
    const queue = [];
    const meet = (id, side, cables) => {
      if (id === without || side.has(id)) return;
      side.set(id, cables);
      queue.push({ id, side, cables });
    };
    for (const id of from) meet(id, firewalls.has(id) ? inside : outside, 0);
    for (const { id, side, cables } of queue)
      for (const { device } of links.get(id))
        if (side === outside || !closed.has(device.id))
          meet(device.id, firewalls.has(device.id) ? inside : side, cables + 1);
    return { outside, inside };
  }
  const now = walk();

  /** What stands between a firewall and the internet, on any of its shortest ways there. */
  const standing = ({ outside, inside }) => {
    const found = new Set();
    const front = [...firewalls].map((id) => ({ id, cables: inside.get(id) }));
    for (const { id, cables } of front)
      for (const { device } of links.get(id)) {
        if (outside.get(device.id) !== cables - 1 || found.has(device.id)) continue;
        found.add(device.id);
        front.push({ id: device.id, cables: cables - 1 });
      }
    return found;
  };
  const between = standing(now);

  // The same goes for the way to each of the other lines, but only where nothing else is plugged
  // in. A switch with more on it could just as well be inside, with a backup modem plugged in.
  const isAlone = (id) => {
    const isKnown = (near) => firewalls.has(near) || ends.has(near) || between.has(near);
    const along = new Map([[id, 0]]); // device id → how many others it is cabled to
    for (const at of along.keys()) {
      const near = new Set(links.get(at).map(({ device }) => device.id));
      along.set(at, near.size);
      for (const other of near) if (!along.has(other) && !isKnown(other)) along.set(other, 0);
    }
    return [...along.values()].every((count) => count > 1);
  };
  for (const end of ends)
    for (const id of standing(walk({ from: new Set([end]) }))) if (isAlone(id)) between.add(id);

  /** Whether the way out from a device starts behind a firewall. */
  const behind = (id) =>
    firewalls.has(id) || (now.inside.has(id) && !ends.has(id) && !between.has(id));
  /** A modem with no circuit, where circuits are recorded on something else: not a way out. */
  const spare = (id) => modems.has(id) && !ends.has(id);
  const connected = (id, { outside, inside }) =>
    !spare(id) && (behind(id) ? inside : outside).has(id);

  /* ---------- the answers ---------- */

  const sideOf = (id) => (behind(id) ? now.inside : now.outside);
  /** The side a way out goes on, from a device on the given side to one next to it, if it does. */
  const onward = (id, side, to) => {
    // Only a firewall has cables on both sides.
    const sides = firewalls.has(id) ? [now.outside, now.inside] : [side];
    return sides.find((met) => met.get(to) === side.get(id) - 1);
  };

  /**
   * The way out from a device, start first, or null when there is none. Of two that are
   * equally short it is the one on the lower port, whatever order the file lists things in.
   * @param {string} deviceId
   * @returns {Hop[]|null}
   */
  function path(deviceId) {
    const device = idx.byId.get(deviceId);
    if (wireless.has(deviceId)) return overTheAir(device, wireless.get(deviceId).map(path));
    if (!connected(deviceId, now)) return null;
    /** @type {Hop[]} */
    const hops = [{ device }];
    let side = sideOf(deviceId);
    for (let here = hops[0]; side.get(here.device.id) > 0; here = hops.at(-1)) {
      const { id } = here.device;
      const link = links.get(id).find(({ device }) => onward(id, side, device.id));
      side = onward(id, side, link.device.id);
      here.outPort = link.port;
      here.cable = link.edge;
      hops.push({ device: link.device, inPort: link.farPort });
    }
    return hops;
  }

  /** The way out of a wireless device, from those of the access points: the end they all share. */
  function overTheAir(device, ways) {
    const [first] = ways;
    const isShared = (stop) =>
      ways.every((way) => way.at(-stop)?.device === first.at(-stop)?.device);
    let stops = 0;
    while (stops < first.length && isShared(stops + 1)) stops++;
    if (!stops) return null;
    const [next, ...rest] = first.slice(-stops);
    // It is not known which port this comes in on, unless there is only one access point.
    const start = ways.length > 1 ? { ...next, inPort: undefined } : next;
    return [{ device, points: ways.length }, start, ...rest];
  }

  const reached = [...new Set([...now.outside.keys(), ...now.inside.keys()])].filter((id) =>
    connected(id, now),
  );

  /** @type {Map<string, string[]>} */
  const wireless = new Map(); // device id → the ids of the access points it can be on
  const accessPoints = reached.filter((id) =>
    ['ap', 'wifi-router'].some((role) => idx.role(idx.byId.get(id)).chain.includes(role)),
  );
  for (const device of devices) {
    if (idx.connectionOf(device) !== 'wireless' || reached.includes(device.id)) continue;
    const gateway = idx
      .networksOf(device.id)
      .map((network) => idx.gatewayOf(network)?.id)
      .find((id) => reached.includes(id));
    // Two buildings can each have a firewall and access points of their own.
    const isBehind = (id) => path(id).some((hop) => hop.device.id === gateway);
    const near = accessPoints.filter((id) => !gateway || isBehind(id));
    if (near.length || gateway) wireless.set(device.id, near.length ? near : [gateway]);
  }

  /** The devices that are cut off when one fails, nearest to the internet first. */
  function lost(deviceId) {
    const after = walk({ without: deviceId });
    const isCut = (id) => !connected(id, after); // which the one that fails is as well
    return [
      ...reached.filter((id) => id !== deviceId && isCut(id)),
      ...[...wireless.keys()].filter((id) => wireless.get(id).every(isCut)),
    ].map((id) => idx.byId.get(id));
  }

  return {
    lines,
    unplaced,
    ends,
    spare,
    path,
    lost,
    partOf: (id) => parts.get(id),
    /** Whether a way out from a device goes to this neighbor of it next. */
    isNext: (id, neighbor) => Boolean(onward(id, sideOf(id), neighbor)),
    /** The firewalls and routers with no other firewall between them and the internet. */
    outermost: new Set(
      reached.filter(
        (id) =>
          (firewalls.has(id) || routers.has(id)) &&
          !path(id)
            .slice(1)
            .some((hop) => firewalls.has(hop.device.id)),
      ),
    ),
    /** Internet circuits that come in on other devices of the same part of the site. */
    others: (id) =>
      parts
        .get(id)
        .ends.filter((end) => end !== id)
        .flatMap((end) => lines.get(end) ?? []),
    /** Whether a device is of the kind that brings the internet in or guards it. */
    isEdge: (id) => [lines, modems, firewalls, routers].some((kind) => kind.has(id)),
  };
}
