/**
 * The sections of the app: what the menu lists and in which order, the address of each, and
 * the types of record that belong to it. Their pages are called what the menu calls them.
 */

/** Key, address, name, and what the menu counts beside it. */
export const NAV = [
  ['overview', '#/', 'Overview', null],
  ['devices', '#/devices', 'Devices', 'device'],
  ['places', '#/places', 'Places', 'location'],
  ['networks', '#/networks', 'Networks', 'prefix'],
  ['cabling', '#/cabling', 'Cabling', 'cable'],
  ['people', '#/people', 'People', 'person'],
  ['map', '#/map', 'Map', null],
];
export const TOOLS = [
  ['checks', '#/checks', 'Checks'],
  ['history', '#/history', 'History'],
  ['export', '#/export', 'Export'],
  ['fields', '#/fields', 'Fields and roles'],
];

/** Which section the page of a record belongs under. */
export const HOME = {
  device: 'devices',
  interface: 'devices',
  location: 'places',
  rack: 'places',
  patch_panel: 'places',
  prefix: 'networks',
  ip_address: 'networks',
  circuit: 'networks',
  person: 'people',
};

/** What a section is called. */
export const titleOf = (section) => [...NAV, ...TOOLS].find(([key]) => key === section)[2];

/** The list page a record type belongs to, for the way back and where to go after a delete. */
export function sectionOf(type) {
  const [, href, label] = NAV.find(([key]) => key === HOME[type]) ?? NAV[0];
  return { href, label };
}

/**
 * What an address asks for: one of the pages, or a record by its id.
 * @param {string} hash  as in location.hash
 * @returns {{view: string, id?: string}}  on a page the id names a part of it
 */
export function routeOf(hash) {
  const [view = '', id] = hash.replace(/^#\/?/, '').split('/');
  if (view === 'r' && id) return { view: 'record', id };
  if (![...NAV, ...TOOLS].some(([key]) => key === view)) return { view: 'overview' };
  return id ? { view, id } : { view };
}
