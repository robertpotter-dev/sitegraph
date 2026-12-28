/**
 * What someone is looking at, beside the address: what they typed in a filter, the port they
 * opened, how far the map is zoomed. None of it is part of the site, so it is not saved, and
 * it does not go along to the next site: a filter would hide the records of that one.
 */

import { LISTS } from './views/search.js';

/** How things are when a site has just been opened. */
export const freshView = () => ({
  /** What is typed or chosen above the lists, by the name of the filter. */
  filters: {},
  /** The port that was chosen on the page of a device; see portShown(). */
  port: undefined,
  /** Whether the menu lies over the page. */
  rail: false,
  /** How large the map is: so many times its own size, 'fit', or null for how it opens. */
  mapZoom: null,
  /** An open search: what was typed, and which section it was narrowed to (null: this page). */
  search: null,
  lastQuery: '',
});

/**
 * The port whose details are open on the page of a device: the one that was chosen there, or
 * else the one that the address names, or else the only one there is.
 * @param {import('../core/graph.js').Index} idx
 * @param {string} id  the record in the address
 * @param {string|null} [chosen]  null when the details were closed, undefined when nothing
 *   was chosen
 * @returns {string|null}
 */
export function portShown(idx, id, chosen) {
  const isPort = idx.byId.get(id)?.type === 'interface';
  const ports = idx.portsOf(isPort ? idx.ownerOf(id)?.id : id);
  if (chosen === null || ports.some((port) => port.id === chosen)) return chosen;
  if (isPort) return id;
  return ports.length === 1 ? ports[0].id : null;
}

/** Put the search away, remembering what was typed for the next time it opens. */
export function closeSearch(ui) {
  if (!ui.search) return;
  ui.lastQuery = ui.search.query;
  ui.search = null;
}

/**
 * An address was followed: put away what belonged to the page before it. A page that someone
 * goes back to has the search and the port that were open on it.
 * @param {ReturnType<typeof freshView>} ui
 * @param {{view: string}} route
 * @param {Pick<ReturnType<typeof freshView>, 'search'|'port'>|null} [left]
 *   how the page was left, if it was there before
 */
export function arriveAt(ui, { view }, left = null) {
  // A search follows you between lists. A record or any other page puts it away.
  if (left || !LISTS.has(view)) closeSearch(ui);
  if (left) ui.search = left.search;
  else if (ui.search) ui.search.scope = null;
  ui.port = left?.port;
}
