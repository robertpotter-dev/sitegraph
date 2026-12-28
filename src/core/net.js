/**
 * IPv4 and MAC address arithmetic. Pure functions, no state. They are asked about values
 * from files nobody has checked yet, so anything that is not text is simply no address.
 */

const text = (value) => (typeof value === 'string' ? value.trim() : '');

const IP_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** @returns {number|null} the address as an unsigned 32-bit integer, or null if malformed */
export function ipToInt(value) {
  const m = IP_RE.exec(text(value));
  if (!m) return null;
  let out = 0;
  for (let i = 1; i <= 4; i++) {
    const octet = Number(m[i]);
    if (octet > 255 || (m[i].length > 1 && m[i][0] === '0')) return null;
    out = out * 256 + octet;
  }
  return out;
}

export const isIp = (value) => ipToInt(value) !== null;

export function intToIp(int) {
  return [(int >>> 24) & 255, (int >>> 16) & 255, (int >>> 8) & 255, int & 255].join('.');
}

/**
 * @typedef {object} Cidr
 * @property {number} ip      the address as written
 * @property {number} bits    prefix length
 * @property {number} net     network address
 * @property {number} bcast   broadcast address
 * @property {number} size    addresses in the block
 * @property {boolean} isNetworkAddr  false when host bits are set
 */

/** @returns {Cidr|null} */
export function parseCidr(value) {
  const m = /^([\d.]+)\/(\d{1,2})$/.exec(text(value));
  if (!m) return null;
  const ip = ipToInt(m[1]);
  const bits = Number(m[2]);
  if (ip === null || bits > 32) return null;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  const net = (ip & mask) >>> 0;
  const bcast = (net | (~mask >>> 0)) >>> 0;
  return { ip, bits, net, bcast, size: bcast - net + 1, isNetworkAddr: ip === net };
}

/** True when the address is anywhere in the block, its network and broadcast address included. */
export const cidrHas = (cidr, ipInt) => ipInt !== null && ipInt >= cidr.net && ipInt <= cidr.bcast;

/** True when the address is a usable host inside the block (network and broadcast excluded below /31). */
export const cidrHasHost = (cidr, ipInt) =>
  cidrHas(cidr, ipInt) && (cidr.bits >= 31 || (ipInt !== cidr.net && ipInt !== cidr.bcast));

/** Number of usable host addresses in a block. */
export function cidrHostCount(cidr) {
  return cidr.bits >= 31 ? cidr.size : cidr.size - 2;
}

/** @returns {[number, number]|null} a "start - end" DHCP range as integers */
export function parseRange(value) {
  const parts = text(value)
    .split('-')
    .map((part) => part.trim());
  if (parts.length !== 2) return null;
  const start = ipToInt(parts[0]);
  const end = ipToInt(parts[1]);
  return start === null || end === null ? null : [start, end];
}

/** @returns {string|null} AA:BB:CC:DD:EE:FF, or null if the value is not one MAC address */
export function normalizeMac(value) {
  const raw = text(value);
  const hex = raw.replace(/[:.-]/g, '');
  if (!/^[0-9a-f]{12}$/i.test(hex)) return null;
  const shaped =
    /^[0-9a-f]{12}$/i.test(raw) ||
    /^(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(raw) ||
    /^[0-9a-f]{4}(?:\.[0-9a-f]{4}){2}$/i.test(raw);
  return shaped ? hex.toUpperCase().match(/.{2}/g).join(':') : null;
}

/** What each part of a free-text MAC field is: a normalized address, or null for other text. */
const macParts = (value) =>
  text(value)
    .split(/[;,/\s]+/)
    .filter(Boolean)
    .map(normalizeMac);

/** Every valid MAC in a free-text field, normalized and de-duplicated. */
export function splitMacs(value) {
  return [...new Set(macParts(value).filter(Boolean))];
}

/** True when a MAC field holds addresses and nothing else. */
function isMacs(value) {
  const parts = macParts(value);
  return parts.length > 0 && parts.every(Boolean);
}

/**
 * The stored form of a MAC field: normalized and comma separated. When there is anything
 * else in it ("… (wireless)"), it is kept as it was written, so that nothing is lost.
 */
export function canonicalMacs(value) {
  return isMacs(value) ? splitMacs(value).join(', ') : text(value);
}

/**
 * The VLANs that a trunk allows, as people write them: "10,20,30-40", or "all".
 * @param {unknown} value
 * @returns {{all: boolean, ranges: [number, number][]}|null}  null when it is no such list
 */
export function parseVlans(value) {
  const text = String(value ?? '')
    .trim()
    .replace(/\s*[-–]\s*/g, '-');
  if (!text) return null;
  if (/^(all|any)$/i.test(text)) return { all: true, ranges: [] };
  /** @type {[number, number][]} */
  const ranges = [];
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    const found = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(part);
    if (!found) return null;
    const low = Number(found[1]);
    const high = Number(found[2] ?? found[1]);
    if (low < 1 || high > 4094 || low > high) return null;
    ranges.push([low, high]);
  }
  return { all: false, ranges };
}

/** Whether a list from `parseVlans` has a VLAN in it. */
export const vlansHave = (vlans, id) =>
  vlans.all || vlans.ranges.some(([low, high]) => id >= low && id <= high);
