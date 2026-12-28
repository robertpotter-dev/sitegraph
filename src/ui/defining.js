/** The forms for what a site defines for itself: custom fields, roles and kinds of location. */

import { choice, labelled, line, lines } from './forms.js';
import { html } from './html.js';
import {
  FIELD_TYPES,
  basesFor,
  definedIn,
  insteadOf,
  recordsWith,
  rolesBasedOn,
} from '../core/definitions.js';
import { locationTypeOptions, roleLabel, roleOptions } from '../core/roles.js';
import { CUSTOM_VALUE_TYPES, DEFINITION_KEYS, valueLabel } from '../core/schema.js';
import { countEach, countOf, listed } from '../core/words.js';

/** @typedef {import('../core/definitions.js').Kind} Kind */

const nameControl = (value) =>
  labelled('def.label', 'Name', line('def.label', value.label, { required: true }));

const descriptionControl = (value, hint) =>
  labelled(
    'def.description',
    'Description',
    lines('def.description', value.description, { rows: 2 }),
    hint,
  );

const VALUE_TYPES = CUSTOM_VALUE_TYPES.map((type) => ({ id: type, label: valueLabel(type) }));

const FORMS = {
  fields: (doc, id, value) =>
    html`<fieldset>
        ${nameControl(value)}
        ${labelled(
          'def.valueType',
          'Holds',
          html`${choice('def.valueType', VALUE_TYPES, value.valueType, { required: true })}
            <p class="hint" data-when="type:identifier">
              What only one of them has, such as a lease number. A copy starts without it.
            </p>`,
        )}
        ${labelled(
          'def.choices',
          'Choices',
          lines('def.choices', (value.choices ?? []).join('\n'), { rows: 4 }),
          'One on each line.',
          'type:choice',
        )}
        ${descriptionControl(value, 'Shown under the field in a form.')}
      </fieldset>
      <fieldset class="checks">
        <legend>Filled in on</legend>
        ${FIELD_TYPES.map(
          ({ type, label }) =>
            html`<label class="check"
              ><input
                type="checkbox"
                name="def.appliesTo"
                value="${type}"
                ${value.appliesTo.includes(type) ? 'checked' : ''}
              />${label}</label
            >`,
        )}
      </fieldset>`,
  roles: (doc, id, value) =>
    html`<fieldset>
      ${nameControl(value)}
      ${labelled(
        'def.extends',
        'Based on',
        choice('def.extends', basesFor(doc, id), value.extends, { required: true }),
        'The map, the checks and the forms treat it like that one.',
      )}
      ${descriptionControl(value)}
    </fieldset>`,
  locationTypes: (doc, id, value) => html`<fieldset>${nameControl(value)}</fieldset>`,
};

/**
 * The inputs for a definition.
 * @param {object} doc
 * @param {Kind} kind
 * @param {string|null} id    null for a new one
 * @param {string} [type]     the type of record that a new field is for to begin with
 */
export const definitionForm = (doc, kind, id, type = 'device') =>
  FORMS[kind](
    doc,
    id,
    id === null
      ? { valueType: 'text', appliesTo: [type], extends: 'endpoint' }
      : definedIn(doc, kind)[id],
  );

/**
 * What a form for a definition holds, as input for define(): what was changed in it, or all
 * of it for a new one.
 * @param {FormData} data
 * @param {Kind} kind
 * @param {FormData} [drawn]  what the form held before anyone touched it, unless it is new
 */
export function readDefinition(data, kind, drawn) {
  /** @type {Record<string, any>} */
  const input = {};
  for (const key of DEFINITION_KEYS[kind]) {
    const [now, before] = [data, drawn].map((form) => form?.getAll(`def.${key}`).map(String));
    if (drawn ? now.join('\n') === before.join('\n') : !now.length) continue;
    const entries = now.flatMap((text) => text.split('\n')).map((text) => text.trim());
    input[key] = ['choices', 'appliesTo'].includes(key)
      ? [...new Set(entries.filter(Boolean))]
      : now.join('').trim();
  }
  return input;
}

/** Whether something in the site changes when a definition goes, so that it is asked first. */
export const isUsed = (doc, kind, id) =>
  recordsWith(doc, kind, id).length > 0 || (kind === 'roles' && rolesBasedOn(doc, id).length > 0);

/** What deleting a definition does to the rest of the site, and what its records get instead. */
export function undefiningForm(doc, kind, id) {
  const records = recordsWith(doc, kind, id);
  const said = [];
  if (kind === 'fields') said.push(`Deletes what is filled in on ${countEach(records)}.`);
  const based = kind === 'roles' ? rolesBasedOn(doc, id).map((other) => roleLabel(doc, other)) : [];
  if (based.length)
    said.push(
      `Bases ${listed(based)} on ${roleLabel(doc, definedIn(doc, kind)[id].extends)} instead.`,
    );
  const [word, options] =
    kind === 'roles' ? ['Role', roleOptions(doc)] : ['Kind', locationTypeOptions(doc)];
  const many = records.length;
  return html`${
      kind !== 'fields' && many
        ? html`<fieldset>
            ${labelled(
              'def.instead',
              many === 1
                ? `${word} for the ${records[0].type} that has it`
                : `${word} for the ${countOf(many, records[0].type)} that have it`,
              choice(
                'def.instead',
                options.filter((option) => option.id !== id),
                insteadOf(doc, kind, id),
                { required: true },
              ),
            )}
          </fieldset>`
        : ''
    }
    ${
      said.length
        ? html`<ul class="issue-list">
            ${said.map((sentence) => html`<li>${sentence}</li>`)}
          </ul>`
        : ''
    }
    <p class="hint">You can undo this.</p>`;
}
