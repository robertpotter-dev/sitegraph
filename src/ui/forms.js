/**
 * Forms for records, cables and the site, and how to read them back.
 *
 * Every form is drawn from a list of fields and read back by the same list, so adding a
 * field to the schema, or defining a custom one, is enough to make it editable.
 *
 * A browser does not hand every value back as it was drawn: a one-line field drops line
 * breaks, a number becomes text, a list without the current value shows its first entry.
 * So an edit is read by comparing the form with `drawn`, the same form before anyone
 * touched it. Only what differs is read; everything else in the record stays as it is.
 */

import { html } from './html.js';
import { asText, asTyped } from './parts.js';
import { askedOf } from '../core/advisories.js';
import { fieldsFor, valueIn } from '../core/fields.js';
import { byName, byRange } from '../core/graph.js';
import { canonicalMacs } from '../core/net.js';
import { hasOwnAddress, onDhcp } from '../core/plans.js';
import {
  locationTypeOptions,
  roleBehavior,
  roleExtends,
  roleLabel,
  roleOptions,
} from '../core/roles.js';
import { EDGE_TYPES, ENUMS, nodeType, SITE_FIELDS, valueLabel } from '../core/schema.js';

/** @typedef {import('../core/fields.js').Slot} Slot */

/* ---------- one field ---------- */

/** What a new record starts as, for the choices that have no empty entry. */
const FIRST = { role: 'desktop', locationType: 'room' };
const firstOf = (doc, kind) =>
  kind === 'locationType' && !doc.nodes.some(({ type }) => type === 'location')
    ? 'building'
    : FIRST[kind];

/**
 * The name of a field's control. A custom field may have the id of one of the schema's.
 * @param {Slot} slot
 */
const nameOf = ({ key, definition }) => `${definition ? 'c' : 'f'}.${key}`;

const option = (value, label, current) =>
  html`<option value="${value}" ${String(current ?? '') === String(value) ? 'selected' : ''}>
    ${label}
  </option>`;

export const choice = (name, options, value, { required, empty, extra } = {}) =>
  html`<select id="${name}" name="${name}" ${required ? 'required' : ''} ${extra}>
    ${empty ? option('', '—', value) : ''}
    ${options.map(({ id, label }) => option(id, label, value))}
  </select>`;

export const line = (name, value, { type = 'text', mono, required, extra } = {}) =>
  html`<input
    id="${name}"
    name="${name}"
    type="${type}"
    class="${mono ? 'mono' : ''}"
    value="${asText(value)}"
    ${mono ? asTyped : html`autocomplete="off" autocorrect="off" spellcheck="false"`}
    ${required ? 'required' : ''}
    ${extra}
  />`;

/** Several lines. A browser drops a line break right after the tag, so there is one to drop. */
export const lines = (name, value, { rows, mono } = {}) =>
  html`<textarea
    id="${name}"
    name="${name}"
    rows="${rows}"
    class="${mono ? 'mono' : ''}"
    ${mono ? asTyped : ''}
  >
${asText(value)}</textarea>`;

/** A number the browser holds to the same limits as the rules do. */
const count = (name, value, { min, max, whole = true, mono, required, extra }) =>
  line(name, value, {
    type: 'number',
    mono,
    required,
    extra: html`step="${whole ? 1 : 'any'}" inputmode="${whole ? 'numeric' : 'decimal'}"
    ${min === undefined ? '' : html`min="${min}"`} ${max === undefined ? '' : html`max="${max}"`}
    ${extra}`,
  });

const asOptions = (values, labelOf = (value) => value) =>
  values.map((value) => ({ id: value, label: labelOf(value) }));

/**
 * What the last entry of a list holds that asks for one it does not have yet. No id has a +.
 * The list says what that is: data-kind for a role or a kind of location, data-adds for a record.
 */
export const NEW = '+';

/** A list of what a site can add to: its roles, or its kinds of location. */
const growing = (name, kind, options, value, { label, required }) =>
  choice(name, [...options, { id: NEW, label }], value, {
    required,
    extra: html`data-kind="${kind}"`,
  });

/** The control for one of the schema's fields. */
function schemaControl(doc, name, field, value, extra) {
  const { mono, required } = field;
  switch (field.kind) {
    case 'enum':
      return choice(name, asOptions(ENUMS[field.options], valueLabel), value, {
        required,
        empty: !required,
        extra,
      });
    case 'role': {
      const roles = roleOptions(doc);
      // A device can have a role that is only meant for others to build on. Show it as it is.
      if (!roles.some((role) => role.id === value))
        roles.unshift({ id: value, label: roleLabel(doc, value) });
      return growing(name, 'roles', roles, value, { label: 'New role…', required });
    }
    case 'locationType':
      return growing(name, 'locationTypes', locationTypeOptions(doc), value, {
        label: 'New kind…',
        required,
      });
    case 'int':
      return count(name, value, field);
    case 'list':
      return lines(name, (value || []).join('\n'), { rows: 2, mono });
    default:
      return field.long
        ? lines(name, value, { rows: 3, mono })
        : line(name, value, { mono, required });
  }
}

const YES_NO = [
  { id: 'true', label: 'Yes' },
  { id: 'false', label: 'No' },
];

/** The control for a field that the document defines. */
function customControl(name, { valueType, choices }, value) {
  switch (valueType) {
    case 'boolean':
      return choice(name, YES_NO, value, { empty: true });
    case 'choice':
      return choice(name, asOptions(choices), value, { empty: true });
    case 'integer':
    case 'number':
      return count(name, value, { whole: valueType === 'integer', mono: true });
    case 'date':
      return line(name, value, { type: 'date', mono: true });
    default:
      return line(name, value, { mono: valueType === 'identifier' });
  }
}

/**
 * A control with its label. `when` says in which case it applies, in the words applies()
 * takes; left out, it always does.
 */
export const labelled = (forId, label, body, hint, when) =>
  html`<div class="field" ${when ? html`data-when="${when}"` : ''}>
    <label for="${forId}">${label}</label>
    ${body} ${hint ? html`<p class="hint">${hint}</p>` : ''}
  </div>`;

/**
 * Where to find what a field is for, while it is blank. Of a device that is only said of what
 * Checks asks for, so it also shows which of the many fields matter for one of its kind.
 */
const whereTo = ({ key, field: { where } }, value) =>
  where && !value?.length && html`<p class="hint" data-when="asked:${key}">${where}</p>`;

/** The heading that the fields of the site itself go under. */
const CUSTOM = 'Custom fields';

/**
 * The controls for some fields of a record or a cable, each with the heading it goes under.
 * @param {object} doc
 * @param {Slot[]} slots
 * @param {object} [record]  what holds the present values; left out for something new
 */
function controls(doc, slots, record) {
  return slots.map((slot) => {
    const { field, definition, label } = slot;
    const name = nameOf(slot);
    if (definition)
      return {
        group: CUSTOM,
        control: labelled(
          name,
          label,
          customControl(name, definition, valueIn(record, slot)),
          definition.description,
        ),
      };
    let value = record ? valueIn(record, slot) : firstOf(doc, field.kind);
    let extra;
    if (!record && field.byRole) {
      value = roleBehavior(doc, FIRST.role)[field.byRole];
      extra = html`data-by-role="${field.byRole}"`;
    }
    return {
      group: field.group || 'Details',
      control: labelled(
        name,
        label,
        html`${schemaControl(doc, name, field, value, extra)} ${whereTo(slot, value)}`,
        field.hint,
        (field.only && `role:${field.only}`) || (field.mode && `mode:${field.mode}`),
      ),
    };
  });
}

/** What a control holds, as the value to record. Empty text stands for none. */
function parse({ key, field, definition }, text) {
  const kind = field ? field.kind : definition.valueType;
  if (text === '') return '';
  if (['int', 'integer', 'number'].includes(kind)) return Number(text);
  if (kind === 'boolean') return text === 'true';
  if (kind === 'list') {
    const items = text.split('\n').map((item) => item.trim());
    return items.filter(Boolean);
  }
  return field && key === 'mac' ? canonicalMacs(text) : text;
}

/** Whether a control holds something to read: when editing, only what was changed. */
const entered = (data, drawn) => (name) =>
  data.has(name) && (!drawn || data.get(name) !== drawn.get(name));

/**
 * What the controls for some fields hold, as a patch for attrs.
 * @param {FormData} data
 * @param {Slot[]} slots
 * @param {{record?: object, drawn?: FormData}} [form]
 */
function readControls(data, slots, { record, drawn } = {}) {
  const has = entered(data, drawn);
  /** @type {Record<string, any>} */
  const patch = {};
  const custom = { ...record?.attrs?.custom };
  for (const slot of slots) {
    const name = nameOf(slot);
    if (!has(name)) continue;
    const value = parse(slot, String(data.get(name)).trim());
    if (!slot.definition) patch[slot.key] = value;
    else {
      if (value === '') delete custom[slot.key];
      else custom[slot.key] = value;
      patch.custom = Object.keys(custom).length ? custom : '';
    }
  }
  return patch;
}

/* ---------- parts that come and go ---------- */

/**
 * Whether a part of a form applies, given what is chosen in the rest of it.
 * @param {string} when                       as in data-when
 * @param {(name: string) => string} chosen   what a control holds
 * @param {object} doc
 */
export function applies(when, chosen, doc) {
  const [what, which] = when.split(':');
  const role = chosen('f.role');
  if (what === 'role') return roleExtends(doc, role, which);
  if (what === 'mode') return chosen('f.portMode') === which;
  if (what === 'asked')
    return (
      !role ||
      askedOf(roleBehavior(doc, role), { ipAssignment: chosen('f.ipAssignment') }).includes(which)
    );
  if (what === 'dhcp') return onDhcp({ ipAssignment: chosen('f.ipAssignment') });
  if (what === 'address') return hasOwnAddress({ ipAssignment: chosen('f.ipAssignment') });
  if (what === 'rack') return chosen('r.place').startsWith('rack:');
  if (what === 'far-end') return chosen('device') !== '';
  if (what === 'type') return chosen('def.valueType') === which;
  if (what === 'new-port') return chosen('device') !== '' && chosen('port') === '';
  throw new Error(`Nothing says when "${when}" applies`);
}

/**
 * Bring a form in line with what is chosen in it. A part that does not apply is hidden, and
 * its controls are switched off: something nobody can see must not stop the form, nor be
 * read. What a new record takes from its role follows the role until someone sets it.
 * @param {HTMLFormElement} form
 * @param {object} doc
 * @param {HTMLElement} [changed]  the control that was just changed
 */
export function syncForm(form, doc, changed) {
  const control = (name) => /** @type {any} */ (form.elements)[name];
  const chosen = (name) => control(name)?.value ?? '';
  if (changed?.dataset.byRole) delete changed.dataset.byRole;
  for (const follower of form.querySelectorAll('[data-by-role]')) {
    const { byRole } = /** @type {HTMLElement} */ (follower).dataset;
    /** @type {HTMLSelectElement} */ (follower).value =
      roleBehavior(doc, chosen('f.role'))[byRole] ?? '';
  }
  for (const part of form.querySelectorAll('[data-when]')) {
    const { dataset } = /** @type {HTMLElement} */ (part);
    const off = !applies(dataset.when, chosen, doc);
    /** @type {HTMLElement} */ (part).hidden = off;
    for (const inside of part.querySelectorAll('input, select, textarea'))
      /** @type {HTMLInputElement} */ (inside).disabled = off;
  }
  // What is chosen now, for when "New role…" is chosen next and nothing comes of it.
  for (const select of form.querySelectorAll('select[data-kind], select[data-adds]'))
    /** @type {HTMLSelectElement} */ (select).dataset.chosen = /** @type {HTMLSelectElement} */ (
      select
    ).value;
}

/* ---------- records ---------- */

/** Locations as an indented list, each with its full path. */
function locationOptions(idx, current, exclude) {
  const roots = idx.ofType('location').filter((location) => !idx.target(location.id, 'located_in'));
  const out = [];
  const walk = (location, depth) => {
    if (location.id === exclude) return; // a location cannot be placed inside itself
    out.push(option(`loc:${location.id}`, `${'\u2003'.repeat(depth)}${location.name}`, current));
    idx
      .childrenOf(location.id)
      .filter((child) => child.type === 'location')
      .sort(byName)
      .forEach((child) => walk(child, depth + 1));
  };
  roots.sort(byName).forEach((root) => walk(root, 0));
  return out;
}

/** What something new starts with where there is only one to choose from, so nobody has to. */
const onlyOne = (records) => (records.length === 1 ? records[0] : undefined);

/** Which relationships a record type's form edits. */
const RELATIONS = {
  device: { place: 'rack', user: true, ports: true },
  patch_panel: { place: 'rack' },
  rack: { place: 'location' },
  location: { place: 'location' },
  person: { place: 'location' },
  circuit: { termination: true },
};

function relationControls(idx, type, node, copy) {
  const relations = RELATIONS[type];
  if (!relations) return '';
  const parts = [];
  if (relations.place) {
    const place = node
      ? idx.placeOf(node.id)
      : copy
        ? { rack: idx.byId.get(copy.place.rackId), location: idx.byId.get(copy.place.locationId) }
        : { location: type === 'location' ? undefined : onlyOne(idx.ofType('location')) };
    const current = place.rack
      ? `rack:${place.rack.id}`
      : place.location
        ? `loc:${place.location.id}`
        : '';
    const racks = relations.place === 'rack' ? idx.ofType('rack') : [];
    parts.push(
      labelled(
        'r.place',
        type === 'location' ? 'Inside' : 'Location',
        html`<select id="r.place" name="r.place" data-adds="location">
          ${option('', type === 'location' ? 'Top level' : 'Not placed', current)}
          ${locationOptions(idx, current, node?.type === 'location' ? node.id : null)}
          ${
            racks.length
              ? html`<optgroup label="Racks">
                  ${racks.map((rack) => option(`rack:${rack.id}`, rack.name, current))}
                </optgroup>`
              : ''
          }
          ${type !== 'location' && option(NEW, 'New location…')}
        </select>`,
      ),
    );
    if (racks.length)
      parts.push(
        labelled(
          'r.rackU',
          'Rack unit',
          count('r.rackU', place.rackU, { ...EDGE_TYPES.mounted_in.fields.rackU, mono: true }),
          'Counted from the bottom of the rack.',
          'rack',
        ),
      );
  }
  if (relations.user) {
    const user = node ? idx.userOf(node.id) : null;
    const people = idx.ofType('person').sort(byName);
    parts.push(
      labelled(
        'r.user',
        'Used by',
        html`<select id="r.user" name="r.user" data-adds="person">
          ${option('', 'Nobody in particular', user?.id)}
          ${people.map((person) => option(person.id, person.name, user?.id))}
          ${option(NEW, 'New person…')}
        </select>`,
      ),
    );
  }
  if (relations.ports && !node && !copy)
    parts.push(
      labelled(
        'r.portCount',
        'Ports to create',
        count('r.portCount', roleBehavior(idx.doc, FIRST.role).defaultPorts, {
          ...{ min: 0, max: 96, mono: true },
          extra: html`data-by-role="defaultPorts"`,
        }),
        'They are named p1, p2 and so on. A device on Wi-Fi needs none.',
      ),
    );
  if (relations.termination) {
    const current = node ? idx.target(node.id, 'terminated_at') : null;
    const tier = (device) => idx.role(device).behavior.tier;
    // What a circuit usually lands on comes first: a modem or the firewall, before any switch.
    const devices = idx
      .ofType('device')
      .filter((device) => idx.role(device).class === 'infrastructure')
      .sort((a, b) => tier(a) - tier(b) || byName(a, b));
    // A circuit can already land on some other kind of device. Show where it does.
    const holder = current && idx.ownerOf(current.id);
    if (holder && !devices.includes(holder)) devices.unshift(holder);
    parts.push(
      labelled(
        'r.termination',
        'Terminates at',
        html`<select id="r.termination" name="r.termination">
          ${option('', 'Not recorded', current?.id)}
          ${devices.map((device) => landings(idx, device, current))}
        </select>`,
        'What the line is plugged into, usually the modem or the firewall.',
      ),
    );
  }
  return html`<fieldset>
    <legend>Where it is</legend>
    ${parts}
  </fieldset>`;
}

/**
 * The ports of a device that a circuit can land on, in the order of portChoices(): the free ones,
 * a new one, then those with something in them.
 */
function landings(idx, device, current) {
  const ports = idx.portsOf(device.id).sort(byName);
  const isTaken = (port) => port !== current && idx.inUse(port.id);
  const entry = (id, text) => option(id, `${device.name} · ${text}`, current?.id);
  const wan = unusedName(idx, device.id, (n) => (n ? `WAN ${n + 1}` : 'WAN'));
  return [
    ...ports.filter((port) => !isTaken(port)).map(({ id, name }) => entry(id, name)),
    entry(`${NEW}:${device.id}:${wan}`, `new port ${wan}`),
    ...ports
      .filter(isTaken)
      .map(({ id, name }) => entry(id, `${name} (${idx.linkOf(id) ? 'cabled' : 'has a circuit'})`)),
  ];
}

/** The port that is chosen in such a list: its id, or what to make a new one from. */
function chosenLanding(value) {
  const [kind, deviceId, name] = value.split(':');
  return kind === NEW ? { deviceId, name } : value;
}

/** The first address of a device that always has the same one. Its page has them all. */
const addressControl = () =>
  labelled(
    'r.address',
    'IP address',
    line('r.address', '', { mono: true }),
    'If it has more than one, the others can be added on its page.',
    'address',
  );

/** The network that a device on DHCP leases from. It goes with how the device gets its address. */
function leaseControl(idx, current) {
  const networks = idx.ofType('prefix').sort(byRange);
  return labelled(
    'r.network',
    'DHCP network',
    html`<select id="r.network" name="r.network" data-adds="prefix">
      ${option('', 'Not recorded', current)}
      ${networks.map(({ id, name, attrs }) =>
        option(id, [name, attrs.description].filter(Boolean).join(' · '), current),
      )}
      ${option(NEW, 'New network…')}
    </select>`,
    'The network it leases its address from.',
    'dhcp',
  );
}

/** What to know about the name of a record that is known by it. */
const NAMING = {
  cidr: {
    adding: 'For example 10.50.0.0/24.',
    editing: 'Every address in this range belongs to it. Changing the range deletes none of them.',
  },
  ipv4: { editing: 'It stays with the device that holds it.' },
};

/**
 * The inputs for creating (node omitted) or editing a record.
 * @param {import('../core/graph.js').Index} idx
 * @param {string} type
 * @param {object} [node]
 * @param {ReturnType<typeof import('../core/plans.js').copyOf>} [copy]  what a new one starts from
 */
export function recordForm(idx, type, node, copy) {
  const { doc } = idx;
  const spec = nodeType(type);
  const groups = new Map([['Details', []]]);
  for (const { group, control } of controls(doc, fieldsFor(doc, type), node ?? copy)) {
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(control);
  }
  const added = groups.get(CUSTOM);
  groups.delete(CUSTOM);
  const from = node ? idx.target(node.id, 'leases_from') : onlyOne(idx.ofType('prefix'));
  const leased = copy ? copy.networkId : from?.id;
  const [[, details], ...others] = groups;
  const hasAddress = node && idx.ipsOf(node.id).length > 0;
  return html`
    <fieldset>
      <legend>${spec.label}</legend>
      ${labelled(
        'name',
        spec.nameLabel,
        line('name', (node ?? copy)?.name, {
          mono: spec.nameRule || type === 'interface',
          required: true,
        }),
        NAMING[spec.nameRule]?.[node ? 'editing' : 'adding'],
      )}
      ${details} ${type === 'device' && !hasAddress && addressControl()}
      ${type === 'device' && leaseControl(idx, leased)}
    </fieldset>
    ${relationControls(idx, type, node, copy)}
    ${others.map(
      ([group, fields]) =>
        html`<fieldset>
          <legend>${group}</legend>
          ${fields}
        </fieldset>`,
    )}
    <fieldset aria-label="${CUSTOM}">
      <div class="sheet-head">
        <h3 class="eyebrow">${CUSTOM}</h3>
        <button type="button" class="btn" data-action="add-field" data-type="${type}">
          Add field
        </button>
      </div>
      ${added}
    </fieldset>
  `;
}

/** The control for something, by the name a plan has for it: "place", "address", "serial". */
export const controlFor = ({ elements }, field) =>
  elements[`r.${field}`] ?? elements[`f.${field}`] ?? elements[field];

/** Choose a record that was added for a list, where the list has the entry that asks for one. */
export function chooseNew(list, { id, name, type }) {
  const value = type === 'location' ? `loc:${id}` : id;
  list.add(new Option(name, value), list.querySelector(`[value="${NEW}"]`));
  list.value = value;
}

/**
 * The inputs for giving an address to a device. What a network goes out by comes first, and is
 * chosen for the address of a gateway when there is only one.
 */
export function holderForm(idx, address) {
  const rank = (device) => (idx.isGateway(device) ? 0 : 1 + idx.role(device).behavior.tier);
  const devices = idx.ofType('device').sort((a, b) => rank(a) - rank(b) || byName(a, b));
  const isGateway = idx.ofType('prefix').some(({ attrs }) => attrs.gatewayIp === address);
  const likely = isGateway ? onlyOne(devices.filter(idx.isGateway)) : undefined;
  return html`<fieldset>
    ${labelled(
      'holder',
      'Device',
      html`<select id="holder" name="holder" required>
        ${option('', 'Choose a device', likely?.id)}
        ${devices.map(({ id, name }) => option(id, name, likely?.id))}
      </select>`,
      isGateway ? 'The router, firewall or core switch that this network goes out by.' : '',
    )}
  </fieldset>`;
}

/** The control for a field that a site has only just got, when it is for this type of record. */
export const newFieldControl = (doc, type, id) =>
  controls(
    doc,
    fieldsFor(doc, type).filter(({ definition }) => definition?.id === id),
  ).map(({ control }) => control);

/** What a copy of a device takes along that its form does not show, and what it leaves. */
export const comesAlong = (ports) =>
  ports
    ? `${ports === 1 ? 'Its port comes along with its settings' : `Its ${ports} ports come along with their settings`}. Its notes, addresses, cables and user do not.`
    : 'Its notes, addresses, cables and user do not come along.';

/**
 * What a record form holds, as input for a plan.
 * @param {FormData} data
 * @param {object} doc
 * @param {string} type
 * @param {{node?: object, drawn?: FormData}} [editing]  the record being edited, or the copy
 *   that a new one starts from, and its form as it was drawn; without them everything in the
 *   form is read, for a new record
 * @returns {{name?: string, attrs: Record<string, any>, place?: object, userId?: string,
 *   networkId?: string, address?: string, portCount?: number,
 *   termination?: string | import('../core/plans.js').NewPort}}
 */
export function readRecordForm(data, doc, type, { node, drawn } = {}) {
  const has = entered(data, drawn);
  const text = (name) => String(data.get(name) ?? '').trim();
  const attrs = readControls(data, fieldsFor(doc, type), { record: node, drawn });
  // A phone-only field left behind after a role change would make the record invalid.
  const role = attrs.role ?? node?.attrs.role;
  for (const [key, field] of Object.entries(nodeType(type).fields))
    if (field.only && !roleExtends(doc, role, field.only)) attrs[key] = '';
  // A port that changes its mode gives up what it had in the other one. What a file already
  // has from the other mode is left alone here: Checks points it out.
  const mode = attrs.portMode;
  if (mode && mode !== node?.attrs.portMode)
    for (const [key, field] of Object.entries(nodeType(type).fields))
      if (field.mode && field.mode !== mode) attrs[key] = '';

  /** @type {ReturnType<typeof readRecordForm>} */
  const out = { attrs };
  if (has('name')) out.name = text('name');
  if (has('r.place') || has('r.rackU')) {
    const [kind, id] = text('r.place').split(':');
    const unit = text('r.rackU');
    out.place =
      kind === 'rack'
        ? { rackId: id, rackU: unit === '' ? undefined : Number(unit) }
        : kind === 'loc'
          ? { locationId: id }
          : {};
  }
  if (has('r.user')) out.userId = text('r.user');
  if (has('r.network')) out.networkId = text('r.network');
  if (has('r.address')) out.address = text('r.address');
  if (has('r.portCount')) out.portCount = Number(text('r.portCount')) || 0;
  if (has('r.termination')) out.termination = chosenLanding(text('r.termination'));
  return out;
}

/* ---------- cables ---------- */

/** The ports of a device that have nothing in them. */
export const freePorts = (idx, deviceId) =>
  idx.portsOf(deviceId).filter((port) => !idx.inUse(port.id));

/**
 * The ports of a device that a cable can go to: the free ones, then a new one. Ports that a
 * circuit lands on can take one too, but are seldom what is meant, so they come last. The
 * first free port is chosen to begin with, and a new one only when none is free.
 */
export function portChoices(idx, deviceId) {
  const free = freePorts(idx, deviceId);
  const first = free[0]?.id;
  const circuitOnly = idx
    .portsOf(deviceId)
    .filter((port) => idx.inUse(port.id) && !idx.linkOf(port.id));
  return html`${free.map((port) => option(port.id, port.name, first))}
  ${option('', 'New port…', first)}
  ${circuitOnly.map((port) => option(port.id, `${port.name} (has a circuit)`, first))}`;
}

/** The first name in a row that no port of a device has yet. */
function unusedName(idx, deviceId, nameOf) {
  const used = new Set(idx.portsOf(deviceId).map((port) => port.name.trim().toLowerCase()));
  let n = 0;
  while (used.has(nameOf(n).toLowerCase())) n++;
  return nameOf(n);
}

/** A name for a new port at the other end of a cable: eth0, or else the next one. */
export const newPortName = (idx, deviceId) => unusedName(idx, deviceId, (n) => `eth${n}`);

/**
 * The devices a cable can go to. Most cables go to network equipment, or to something that has
 * none yet, so those come before the rest.
 */
function otherDevices(idx, own) {
  const groups = { 'Network equipment': [], 'Not cabled yet': [], 'Everything else': [] };
  for (const device of idx.ofType('device').sort(byName)) {
    if (device.id === own.id) continue;
    const free = freePorts(idx, device.id).length;
    const isInPlace = ['cable', 'wireless'].includes(idx.connectionOf(device));
    const group =
      idx.role(device).class === 'infrastructure'
        ? 'Network equipment'
        : isInPlace
          ? 'Everything else'
          : 'Not cabled yet';
    groups[group].push(option(device.id, free ? `${device.name} (${free} free)` : device.name));
  }
  return Object.entries(groups).map(([label, options]) =>
    options.length ? html`<optgroup label="${label}">${options}</optgroup>` : '',
  );
}

/**
 * The inputs for a new cable from one of these ports of a device. No device is chosen at the
 * other end to begin with: the first one in the list would be a guess, and pressing Connect
 * would cable to it.
 */
export const connectForm = (idx, own, ports) =>
  html`${
      ports.length > 1 &&
      html`<fieldset>
        <legend>This end</legend>
        ${labelled(
          'connect-own',
          `Port of ${own.name}`,
          html`<select id="connect-own" name="own">
            ${ports.map(({ id, name }) => option(id, name))}
          </select>`,
        )}
      </fieldset>`
    }
    <fieldset>
      <legend>Other end</legend>
      ${labelled(
        'connect-device',
        'Device',
        html`<select id="connect-device" name="device" required>
          <option value="" selected>Choose a device</option>
          ${otherDevices(idx, own)}
        </select>`,
      )}
      ${labelled('connect-port', 'Port', html`<select id="connect-port" name="port"></select>`, '', 'far-end')}
      ${labelled(
        'connect-new',
        'New port name',
        html`<input id="connect-new" name="newPort" class="mono" required ${asTyped} />`,
        '',
        'new-port',
      )}
    </fieldset>
    <fieldset>
      <legend>Cable</legend>
      ${cableForm(idx.doc)}
    </fieldset>`;

const CABLE = 'connected_to';

/** The inputs for a cable: the one given, or a new one. */
export const cableForm = (doc, cable) =>
  html`${controls(doc, fieldsFor(doc, CABLE), cable).map(({ control }) => control)}`;

/**
 * A cable's details as a patch: all of them for a new cable, what was changed for another.
 * @param {FormData} data
 * @param {object} doc
 * @param {{cable?: object, drawn?: FormData}} [editing]
 */
export const readCableForm = (data, doc, { cable, drawn } = {}) =>
  readControls(data, fieldsFor(doc, CABLE), { record: cable, drawn });

/* ---------- the site ---------- */

/** @type {Slot[]} */
const SITE = Object.entries(SITE_FIELDS).map(([key, field]) => ({
  key,
  label: field.label,
  field,
}));

export const siteForm = (doc) =>
  html`<fieldset>
    ${controls(doc, SITE, { attrs: doc.meta.site }).map(({ control }) => control)}
  </fieldset>`;

/** What was changed in the site's details, as a patch. */
export const readSiteForm = (data, drawn) => readControls(data, SITE, { drawn });
