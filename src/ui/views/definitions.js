/** Fields and roles: what a site defines for itself, and where it is used. */

import { html } from '../html.js';
import { lower, pageHead } from '../parts.js';
import { titleOf } from '../sections.js';
import { definedIn, recordsWith } from '../../core/definitions.js';
import { roleLabel } from '../../core/roles.js';
import { CUSTOM_FIELD_TARGETS, valueLabel } from '../../core/schema.js';
import { countOf, listed, namesOf } from '../../core/words.js';

const CARDS = [
  {
    kind: 'fields',
    title: 'Custom fields',
    add: 'Add field',
    none: 'None yet. Add one for what the forms have no place for, such as a lease number.',
  },
  {
    kind: 'roles',
    title: 'Roles',
    add: 'Add role',
    none: 'None of your own yet. Add one for a device that no built-in role describes, such as a badge reader.',
  },
  {
    kind: 'locationTypes',
    title: 'Kinds of location',
    add: 'Add kind',
    none: 'None of your own yet. Add one for a place that no built-in kind describes, such as a workshop.',
  },
];

const times = (count) =>
  ({ 0: 'Not filled in yet', 1: 'Filled in once' })[count] ?? `Filled in ${count} times`;

/** What a field holds, with the choices there are. */
const holds = ({ valueType, choices }) =>
  `${valueLabel(valueType)}${choices ? ` (${choices.join(', ')})` : ''}`;

/** What a field is for, in words: "devices and racks", or "everything". */
const places = (types) =>
  types.length === CUSTOM_FIELD_TARGETS.length
    ? 'everything'
    : listed(types.map((type) => lower(namesOf(type).many)));

/** A definition in a few words: what it is, then how much it is used. */
const ABOUT = {
  fields: (doc, field, records) => [
    `${holds(field)}, on ${places(field.appliesTo)}`,
    times(records.length),
  ],
  roles: (doc, role, records) => [
    `Based on ${roleLabel(doc, role.extends)}`,
    records.length ? countOf(records.length, 'device') : 'Not used yet',
  ],
  locationTypes: (doc, kind, records) => [
    records.length ? countOf(records.length, 'location') : 'Not used yet',
  ],
};

function card(doc, { kind, title, add, none }) {
  const entries = Object.entries(definedIn(doc, kind)).sort(([, a], [, b]) =>
    a.label.localeCompare(b.label),
  );
  return html`<section class="sheet" id="part-${kind}" tabindex="-1" aria-label="${title}">
    <header class="sheet-head">
      <h2 class="eyebrow">${title}</h2>
      <button type="button" class="btn" data-action="define" data-kind="${kind}">${add}</button>
    </header>
    ${
      entries.length
        ? html`<ul class="entry-list">
            ${entries.map(([id, value]) => {
              const about = ABOUT[kind](doc, value, recordsWith(doc, kind, id));
              return html`<li>
                <div>
                  <strong>${value.label}</strong>
                  <p class="muted">${about.join('. ')}. ${value.description}</p>
                </div>
                <button
                  type="button"
                  class="btn"
                  data-action="define"
                  data-kind="${kind}"
                  data-id="${id}"
                  aria-label="Edit ${value.label}"
                >
                  Edit
                </button>
              </li>`;
            })}
          </ul>`
        : html`<p class="muted">${none}</p>`
    }
  </section>`;
}

export const definitionsPage = ({ idx }) =>
  html`<div class="page">
    ${pageHead(titleOf('fields'))} ${CARDS.map((part) => card(idx.doc, part))}
  </div>`;
