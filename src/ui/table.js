/**
 * Tables: which columns there are, which of them are shown, what the rows are sorted by, and
 * how that is drawn. What a person chose is kept in this browser, and holds for every site.
 */

import { fieldsFor, isMono, textIn, valueIn } from '../core/fields.js';
import { inOrder } from '../core/graph.js';
import { html } from './html.js';
import { ago, icon, mid } from './parts.js';

/**
 * @typedef {object} Column
 * @property {string} key
 * @property {string} label
 * @property {(row: any) => any} cell   what is in the table
 * @property {(row: any) => string|number|undefined} value
 *   what it is sorted by; undefined or '' when there is nothing in it
 * @property {(row: any) => string} [text]
 *   what can be read in it, when that is not the value: the filter of a list goes by this
 * @property {string} [class]
 * @property {keyof typeof WIDTHS} [w]  without one it shares what is left with others like it
 * @property {number} [min]      the narrowest table it is in, in rem, until someone asks for it
 * @property {boolean} [fixed]   always there: without it nobody knows what a row is about
 * @property {boolean} [extra]   only there when someone asks for it
 * @property {number} [least]    how narrow a column without a width can get, in rem
 * @property {boolean} [down]    starts with the highest or the latest when it is sorted by
 *
 * What someone chose for a list.
 * @typedef {{columns?: string[], sort?: {key: string, down: boolean}|null}} Choice
 */

/** How wide a column is, in rem. */
const WIDTHS = { num: 5.5, short: 6, jack: 6, tag: 8.75, addr: 8.75, name: 9.5, id: 11 };
/**
 * What a column without a width has at the least: a little more when someone has chosen the
 * columns, and enough to read it when not all of them fit and the table scrolls sideways.
 */
const SHARED = { usual: 6.5, chosen: 7.5, scrolled: 10 };

const isBlank = (value) => value === undefined || value === null || value === '';

/* ---------- what there is to choose from ---------- */

/**
 * A column for every field of a type of record, or of a cable, that has none of its own yet.
 * @param {object} doc
 * @param {string} type
 * @param {Column[]} own         the columns that were made by hand, by the key of their field
 * @param {(row: any) => any} [of]  the record that a row is about
 * @returns {Column[]}
 */
export function fieldColumns(doc, type, own, of = (row) => row) {
  const taken = new Set(own.map(({ key }) => key));
  return fieldsFor(doc, type)
    .map((slot) => ({ slot, key: slot.definition ? `custom.${slot.key}` : slot.key }))
    .filter(({ key }) => !taken.has(key))
    .map(({ slot, key }) => {
      const text = (row) => textIn(doc, of(row), slot);
      return {
        key,
        label: slot.label,
        extra: true,
        class: isMono(slot) ? 'mono' : '',
        w: /** @type {keyof typeof WIDTHS|undefined} */ (
          slot.field?.long ? undefined : isMono(slot) ? 'id' : 'name'
        ),
        value: (row) => {
          const value = valueIn(of(row), slot);
          return typeof value === 'number' ? value : text(row);
        },
        text,
        cell: (row) =>
          slot.field?.long ? html`<span title="${text(row)}">${text(row)}</span>` : mid(text(row)),
      };
    });
}

/** @returns {Column} */
export const updatedColumn = (of = (row) => row) => ({
  key: 'updated',
  label: 'Updated',
  extra: true,
  down: true,
  w: 'name',
  value: (row) => of(row).updatedAt,
  text: (row) => ago(of(row).updatedAt),
  cell: (row) =>
    html`<span title="${of(row).updatedAt?.slice(0, 10)}">${ago(of(row).updatedAt)}</span>`,
});

/* ---------- what someone chose ---------- */

const KEPT = 'sitegraph-lists';

/**
 * What was chosen on earlier visits, by the name of the list. Anything else that is found
 * under that name is left out.
 * @returns {Record<string, Choice>}
 */
export function readLists() {
  let kept;
  try {
    kept = JSON.parse(localStorage.getItem(KEPT) ?? '{}');
  } catch {
    return {}; // switched off, or not ours
  }
  const lists = {};
  for (const [name, { columns, sort } = {}] of Object.entries(kept ?? {}).filter(([, it]) => it))
    lists[name] = {
      ...(Array.isArray(columns)
        ? { columns: columns.filter((key) => typeof key === 'string') }
        : {}),
      ...(typeof sort?.key === 'string'
        ? { sort: { key: sort.key, down: sort.down === true } }
        : {}),
    };
  return lists;
}

/** Keep one of them. The others are read again first: another tab may have changed those. */
export function keepList(name, choice) {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ ...readLists(), [name]: choice }));
  } catch {
    // It holds until this page is closed.
  }
}

/** A heading was clicked: one way, then the other, then back to the usual order. */
export function nextSort(sort, key, down = false) {
  if (sort?.key !== key) return { key, down };
  return sort.down === down ? { key, down: !down } : null;
}

/**
 * What is ticked in the menu of a list, when someone has just changed one of the boxes in it.
 * @param {HTMLElement} control
 * @returns {{list: string, ticks: [string, boolean][]}|null}  null for any other control
 */
export function ticksAround(control) {
  const menu = /** @type {HTMLElement|null} */ (control.closest('[data-list]'));
  if (!menu || !control.dataset.column) return null;
  const boxes = /** @type {HTMLInputElement[]} */ ([...menu.querySelectorAll('input')]);
  return {
    list: menu.dataset.list,
    ticks: boxes.map(({ dataset, checked }) => [dataset.column, checked]),
  };
}

/**
 * The columns that are ticked, along with those that this site has nothing for. They come back
 * on a site that does.
 * @param {[string, boolean][]} ticks  every column in the menu, and whether it is ticked
 * @param {string[]} [before]
 */
export function chosenColumns(ticks, before = []) {
  const offered = new Map(ticks);
  return [
    ...ticks.filter(([, on]) => on).map(([key]) => key),
    ...before.filter((key) => !offered.has(key)),
  ];
}

/* ---------- the list that comes of it ---------- */

const compare = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : inOrder(a, b));

/** Rows by one column. Those that have nothing in it are last, whichever way it goes. */
export function sorted(rows, column, down = false) {
  return rows
    .map((row) => ({ row, value: column.value(row) }))
    .sort((a, b) => {
      const blank = Number(isBlank(a.value)) - Number(isBlank(b.value));
      if (blank || isBlank(a.value)) return blank;
      return down ? compare(b.value, a.value) : compare(a.value, b.value);
    })
    .map(({ row }) => row);
}

/**
 * Which columns a list has. One that no record has anything in is not offered. Columns step
 * aside in a narrow window, but not once someone has chosen what they want to see.
 * @param {Column[]} columns
 * @param {any[]} all  every row there is, also those that a filter hides
 * @param {Choice} [choice]
 */
export function arrange(columns, all, { columns: chosen, sort } = {}) {
  const offered = columns.filter(
    ({ fixed, value }) => fixed || all.some((row) => !isBlank(value(row))),
  );
  const shown = offered.filter(({ key, fixed, extra }) =>
    fixed ? true : chosen ? chosen.includes(key) : !extra,
  );
  const by = shown.find(({ key }) => key === sort?.key);
  return {
    offered,
    shown: shown.map((column) => ({
      ...column,
      ...(chosen || column === by ? { min: 0 } : {}),
      least: chosen ? SHARED.chosen : SHARED.usual,
    })),
    by,
    down: Boolean(by && sort.down),
  };
}

/**
 * A list the way someone wants it: the table, and the menu with the columns for it.
 * @param {{lists?: Record<string, Choice>}} ui
 * @param {string} name
 * @param {Column[]} columns
 * @param {any[]} all
 */
export function listOf(ui, name, columns, all) {
  const choice = ui.lists?.[name] ?? {};
  const { offered, shown, by, down } = arrange(columns, all, choice);
  return {
    shown,
    table: (rows, options = {}) =>
      table(shown, by ? sorted(rows, by, down) : rows, { ...options, list: name, by, down }),
    menu: html`<button
        type="button"
        class="btn icon-btn"
        popovertarget="columns-menu"
        title="Columns"
        aria-label="Columns"
      >
        ${icon('columns')}
      </button>
      <div
        id="columns-menu"
        class="menu"
        popover
        role="group"
        aria-label="Columns"
        data-list="${name}"
      >
        <div class="ticks">
          ${offered
            .filter(({ fixed }) => !fixed)
            .map(
              ({ key, label }) =>
                html`<label
                  ><input
                    type="checkbox"
                    data-column="${key}"
                    ${shown.some((column) => column.key === key) ? 'checked' : ''}
                  />${label}</label
                >`,
            )}
        </div>
        <button type="button" data-action="list-reset" data-list="${name}">
          Reset columns and sorting
        </button>
      </div>`,
  };
}

/**
 * A table whose rows are always one line tall. Text that does not fit is shortened, and a
 * table that asks for more than the space it has can be scrolled sideways.
 * @param {(Omit<Column, 'key'|'value'> & Partial<Column>)[]} columns
 * @param {any[]} rows
 * @param {{rowHref?: (row: any) => string, list?: string, by?: Column, down?: boolean}} [options]
 *   with a list, a click on a heading sorts it
 */
export function table(columns, rows, { rowHref, list, by, down } = {}) {
  const classes = (column) =>
    [column.class, column.min && `min-${column.min}`].filter(Boolean).join(' ');
  const always = columns.filter(({ min }) => !min);
  const width = (shared) =>
    always.reduce((sum, { w, least = SHARED.usual }) => sum + (WIDTHS[w] ?? shared ?? least), 0);
  const sorts = (column) => list && column.value;
  const heading = (column) => {
    if (!sorts(column)) return column.label;
    const isBy = column.key === by?.key;
    const next = !isBy
      ? `Sort by ${column.label}`
      : down === Boolean(column.down)
        ? 'Sort the other way'
        : 'Back to the usual order';
    return html`<button
      type="button"
      class="sort"
      data-action="sort"
      data-list="${list}"
      data-key="${column.key}"
      data-down="${column.down ? 'yes' : 'no'}"
      title="${next}"
    >
      <span>${column.label}</span>${icon(!isBy ? 'sort' : down ? 'down' : 'up')}
    </button>`;
  };
  // The font size of the box is the least width that the table asks for: the stylesheet
  // compares the two, and has no other way to know.
  return html`<div class="table-wrap table-fit" style="font-size:${width()}rem">
    <div class="table-scroll">
      <table class="table" style="--scrolled:${width(SHARED.scrolled)}rem">
        <thead>
          <tr>
            ${columns.map(
              (column) =>
                html`<th
                  scope="col"
                  class="${classes(column)}"
                  ${column.w ? html`style="width:${WIDTHS[column.w]}rem"` : ''}
                  ${sorts(column) ? html`data-label="${column.label}"` : ''}
                  ${column.key ? html`data-col="${column.key}"` : ''}
                  ${by && column.key === by.key ? html`aria-sort="${down ? 'descending' : 'ascending'}"` : ''}
                >
                  ${heading(column)}
                </th>`,
            )}
          </tr>
        </thead>
        <tbody>
          ${rows.map(
            (row) =>
              html`<tr ${rowHref ? html`data-href="${rowHref(row)}"` : ''}>
                ${columns.map(
                  (column, i) =>
                    html`<td class="${classes(column)}">
                      ${
                        i === 0 && rowHref
                          ? html`<a class="row-link" href="${rowHref(row)}">${column.cell(row)}</a>`
                          : column.cell(row)
                      }
                    </td>`,
                )}
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
  </div>`;
}
