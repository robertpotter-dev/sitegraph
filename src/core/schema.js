/**
 * The SiteGraph schema.
 *
 * This file is the single owner of what a site document may contain: node types, their
 * fields, edge types, enums and built-in device roles. The validator, the forms, the
 * tables and the exports all read it. Nothing else restates these facts.
 *
 * Every file says which version of this it is in. The number goes up with a change that
 * older files do not fit, and a file with another number is not opened.
 */

export const FORMAT_VERSION = 5;
export const HISTORY_CAP = 30;
export const LOG_CAP = 100;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
export const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const ENUMS = Object.freeze({
  locationType: [
    'organization',
    'department',
    'building',
    'showroom',
    'office',
    'room',
    'closet',
    'IDF',
    'MDF',
    'outdoor',
    'other',
  ],
  poeType: ['PoE', 'PoE+', 'PoE++'],
  ipAssignment: ['static', 'dhcp', 'dhcp-reservation', 'none'],
  portMode: ['access', 'trunk'],
  media: ['copper', 'fiber', 'sfp', 'sfp+', 'wireless', 'other'],
  circuitType: ['internet', 'mpls', 'p2p', 'sip', 'pots', 'other'],
});

/** The values above that are not written as one word with a capital. */
const WRITTEN = {
  dhcp: 'DHCP',
  'dhcp-reservation': 'DHCP reservation',
  sfp: 'SFP',
  'sfp+': 'SFP+',
  mpls: 'MPLS',
  p2p: 'Point to point',
  sip: 'SIP',
  pots: 'POTS',
  integer: 'Whole number',
  boolean: 'Yes or no',
  choice: 'One of a list',
};

/** One of the values above, the way people write it: "Static", "DHCP reservation", "Office". */
export const valueLabel = (value) =>
  own(WRITTEN, value) ?? `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

/** Value types a document-defined custom field may have. */
export const CUSTOM_VALUE_TYPES = Object.freeze([
  'text',
  'integer',
  'number',
  'boolean',
  'choice',
  'date',
  'identifier',
]);

/**
 * Built-in device roles. A role is a name plus behaviour; behaviour is inherited from
 * the nearest ancestor, so a document-defined role ("badge reader extends endpoint")
 * stays meaningful to any reader.
 *
 * tier orders the topology map: 0 is the edge of the site, higher numbers sit further in.
 * defaultPorts is how many ports a new device starts with. One without any is taken to be
 * wireless, so whatever usually has a cable starts with one. A switch has too many to guess.
 * asksFor is which fields Checks asks for while they are blank: what someone will need to reach
 * a device of that kind, or to get help with it. The rest of its form may stay blank for good.
 * isCarried is for what has no fixed place: who uses it will do as well as where it is.
 */
export const BUILTIN_ROLES = Object.freeze({
  infrastructure: {
    label: 'Infrastructure',
    abstract: true,
    class: 'infrastructure',
    behavior: {
      defaultIpAssignment: 'none',
      expectsManagementIp: false,
      generatesPorts: false,
      gateway: false,
      warnUnconnected: true,
      asksFor: ['hostname', 'serial', 'model'],
      tier: 2,
    },
  },
  endpoint: {
    label: 'Endpoint',
    abstract: true,
    class: 'endpoint',
    behavior: {
      defaultIpAssignment: 'none',
      expectsManagementIp: false,
      generatesPorts: false,
      gateway: false,
      warnUnconnected: true,
      asksFor: ['mac'],
      defaultPorts: 1,
      tier: 4,
    },
  },
  firewall: {
    label: 'Firewall',
    extends: 'infrastructure',
    behavior: { defaultIpAssignment: 'static', expectsManagementIp: true, gateway: true, tier: 1 },
  },
  router: {
    label: 'Router',
    extends: 'infrastructure',
    behavior: { defaultIpAssignment: 'static', expectsManagementIp: true, gateway: true, tier: 1 },
  },
  'wifi-router': { label: 'Wi-Fi router', extends: 'router' },
  modem: {
    label: 'Modem', // which is the provider's, most of the time
    extends: 'infrastructure',
    behavior: { asksFor: [], defaultPorts: 1, tier: 0 },
  },
  'core-switch': {
    label: 'Core switch',
    extends: 'infrastructure',
    behavior: {
      defaultIpAssignment: 'static',
      expectsManagementIp: true,
      generatesPorts: true,
      tier: 2,
    },
  },
  switch: {
    label: 'Switch',
    extends: 'infrastructure',
    behavior: {
      defaultIpAssignment: 'static',
      expectsManagementIp: true,
      generatesPorts: true,
      tier: 3,
    },
  },
  server: {
    label: 'Server',
    extends: 'infrastructure',
    behavior: {
      defaultIpAssignment: 'static',
      expectsManagementIp: true,
      defaultPorts: 1,
      tier: 4,
    },
  },
  pbx: {
    label: 'PBX',
    extends: 'infrastructure',
    behavior: {
      defaultIpAssignment: 'static',
      expectsManagementIp: true,
      defaultPorts: 1,
      tier: 4,
    },
  },
  nvr: {
    label: 'NVR',
    extends: 'infrastructure',
    behavior: {
      defaultIpAssignment: 'static',
      expectsManagementIp: true,
      defaultPorts: 1,
      tier: 4,
    },
  },
  ap: {
    label: 'Access point',
    extends: 'endpoint',
    behavior: { defaultIpAssignment: 'dhcp-reservation', asksFor: ['mac', 'serial', 'model'] },
  },
  ups: {
    label: 'UPS',
    extends: 'endpoint',
    behavior: { defaultIpAssignment: 'dhcp-reservation', asksFor: ['mac', 'serial', 'model'] },
  },
  desktop: {
    label: 'Desktop',
    extends: 'endpoint',
    behavior: { defaultIpAssignment: 'dhcp', asksFor: ['mac', 'hostname'] },
  },
  // Most of what people carry around is on Wi-Fi: nobody has forgotten to record a cable.
  laptop: {
    label: 'Laptop',
    extends: 'endpoint',
    behavior: {
      defaultIpAssignment: 'dhcp',
      warnUnconnected: false,
      isCarried: true,
      asksFor: ['mac', 'hostname'],
      defaultPorts: 0,
    },
  },
  mobile: {
    label: 'Mobile phone',
    extends: 'endpoint',
    behavior: {
      defaultIpAssignment: 'dhcp',
      warnUnconnected: false,
      isCarried: true,
      asksFor: [], // most of them make up a new MAC address for each Wi-Fi network
      defaultPorts: 0,
    },
  },
  phone: {
    label: 'Desk phone',
    extends: 'endpoint',
    behavior: { defaultIpAssignment: 'dhcp', asksFor: ['mac', 'extension'] },
  },
  printer: {
    label: 'Printer',
    extends: 'endpoint',
    behavior: { defaultIpAssignment: 'dhcp', asksFor: ['mac', 'serial', 'model'] },
  },
  mfp: {
    label: 'MFP',
    extends: 'endpoint',
    behavior: { defaultIpAssignment: 'dhcp', asksFor: ['mac', 'serial', 'model'] },
  },
  camera: { label: 'Camera', extends: 'endpoint', behavior: { defaultIpAssignment: 'dhcp' } },
  tablet: {
    label: 'Tablet',
    extends: 'endpoint',
    behavior: {
      defaultIpAssignment: 'dhcp',
      warnUnconnected: false,
      isCarried: true,
      asksFor: [], // most of them make up a new MAC address for each Wi-Fi network
      defaultPorts: 0,
    },
  },
  tv: { label: 'TV', extends: 'endpoint', behavior: { defaultIpAssignment: 'dhcp' } },
  iot: {
    label: 'IoT device',
    extends: 'endpoint',
    behavior: { defaultIpAssignment: 'dhcp', defaultPorts: 0 },
  },
  other: {
    label: 'Other',
    extends: 'endpoint',
    behavior: { warnUnconnected: false, defaultPorts: 0 },
  },
});

/**
 * @typedef {'text'|'int'|'enum'|'role'|'locationType'|'ip'|'list'|'custom'} FieldKind
 * @typedef {object} Field
 * @property {FieldKind} kind
 * @property {string} label
 * @property {boolean} [required]
 * @property {keyof typeof ENUMS} [options]  enum name, for kind 'enum'
 * @property {number} [min]
 * @property {number} [max]
 * @property {boolean} [long]    multi-line text
 * @property {boolean} [mono]    identifier-like value, shown in the monospace face
 * @property {string} [group]    heading the field sits under in a form
 * @property {string} [hint]     how to fill it in
 * @property {string} [where]    where someone finds it, for as long as it is blank
 * @property {string} [only]     role this field is limited to (role or an ancestor)
 * @property {string} [mode]     the mode of a port that this field belongs to
 * @property {string} [byRole]   behaviour of the role that a new record starts with here
 * @property {boolean} [own]     is about that one record alone, so a copy starts without it
 */

/** @type {Record<string, Field>} */
const COMMON = {
  notes: { kind: 'text', label: 'Notes', long: true, group: 'Notes', own: true },
  custom: { kind: 'custom', label: 'Custom fields' },
};

const vlan = (label, mode) =>
  /** @type {Field} */ ({ kind: 'int', label, min: 1, max: 4094, mono: true, mode });

/**
 * @typedef {object} NodeType
 * @property {string} label
 * @property {string} plural
 * @property {string} idPrefix
 * @property {string} nameLabel            what "name" means for this type
 * @property {'cidr'|'ipv4'} [nameRule]    names that are identities, unique within the type
 * @property {Record<string, Field>} fields
 */

/** @type {Readonly<Record<string, NodeType>>} */
export const NODE_TYPES = Object.freeze({
  location: {
    label: 'Location',
    plural: 'Locations',
    idPrefix: 'loc',
    nameLabel: 'Name',
    fields: {
      locationType: { kind: 'locationType', label: 'Kind', required: true },
      ...COMMON,
    },
  },
  rack: {
    label: 'Rack',
    plural: 'Racks',
    idPrefix: 'rack',
    nameLabel: 'Name',
    fields: {
      heightU: { kind: 'int', label: 'Height (U)', required: true, min: 1, max: 99 },
      ...COMMON,
    },
  },
  patch_panel: {
    label: 'Patch panel',
    plural: 'Patch panels',
    idPrefix: 'pp',
    nameLabel: 'Name',
    fields: {
      jackCount: { kind: 'int', label: 'Jacks', required: true, min: 1, max: 999 },
      ...COMMON,
    },
  },
  device: {
    label: 'Device',
    plural: 'Devices',
    idPrefix: 'dev',
    nameLabel: 'Name',
    fields: {
      role: { kind: 'role', label: 'Role', required: true },
      ipAssignment: {
        kind: 'enum',
        label: 'IP assignment',
        required: true,
        options: 'ipAssignment',
        byRole: 'defaultIpAssignment',
        hint: 'None is for what has no address, such as an unmanaged switch or a spare.',
      },
      hostname: {
        kind: 'text',
        label: 'Hostname',
        mono: true,
        group: 'Identity',
        own: true,
        where: 'What it is called on the network. If it has no name there, write none.',
      },
      mac: {
        kind: 'text',
        label: 'MAC',
        mono: true,
        group: 'Identity',
        own: true,
        hint: 'Separate several with commas.',
        where: 'On the label, or in the list of clients of the router.',
      },
      assetTag: { kind: 'text', label: 'Asset tag', mono: true, group: 'Identity', own: true },
      serial: {
        kind: 'text',
        label: 'Serial',
        mono: true,
        group: 'Identity',
        own: true,
        where: 'On the label. Support asks for it first.',
      },
      manufacturer: { kind: 'text', label: 'Manufacturer', group: 'Hardware' },
      model: {
        kind: 'text',
        label: 'Model',
        group: 'Hardware',
        where: 'On the label, near the serial number.',
      },
      poe: { kind: 'enum', label: 'PoE', options: 'poeType', group: 'Hardware' },
      department: { kind: 'text', label: 'Department', group: 'Use' },
      extension: {
        kind: 'text',
        label: 'Extension',
        mono: true,
        group: 'Phone',
        only: 'phone',
        own: true,
        where: 'Most phones show it on their display.',
      },
      did: { kind: 'text', label: 'DID', mono: true, group: 'Phone', only: 'phone', own: true },
      ...COMMON,
    },
  },
  interface: {
    label: 'Port',
    plural: 'Ports',
    idPrefix: 'if',
    nameLabel: 'Port name',
    fields: {
      portMode: { kind: 'enum', label: 'Mode', required: true, options: 'portMode' },
      stdName: { kind: 'text', label: 'Standard name', mono: true, hint: 'For example Gi1/0/12.' },
      accessVlan: vlan('Access VLAN', 'access'),
      nativeVlan: vlan('Native VLAN', 'trunk'),
      allowedVlans: {
        kind: 'text',
        label: 'Allowed VLANs',
        mono: true,
        hint: 'For example 10,20,30-40, or all.',
        mode: 'trunk',
      },
      media: { kind: 'enum', label: 'Media', options: 'media' },
      poe: { kind: 'enum', label: 'PoE', options: 'poeType' },
      ...COMMON,
    },
  },
  circuit: {
    label: 'Circuit',
    plural: 'Circuits',
    idPrefix: 'ckt',
    nameLabel: 'Name',
    fields: {
      provider: { kind: 'text', label: 'Provider' },
      circuitType: { kind: 'enum', label: 'Type', required: true, options: 'circuitType' },
      bandwidth: { kind: 'text', label: 'Bandwidth' },
      circuitId: {
        kind: 'text',
        label: 'Circuit ID',
        mono: true,
        where: 'On the bill. The provider asks for it, and an account number will do.',
      },
      wanIp: { kind: 'text', label: 'WAN IP', mono: true },
      staticBlock: { kind: 'text', label: 'Static block', mono: true },
      ispGateway: { kind: 'text', label: 'ISP gateway', mono: true },
      ...COMMON,
    },
  },
  prefix: {
    label: 'Network',
    plural: 'Networks',
    idPrefix: 'pfx',
    nameLabel: 'CIDR',
    nameRule: 'cidr',
    fields: {
      description: { kind: 'text', label: 'Description' },
      vlanId: vlan('VLAN'),
      gatewayIp: {
        kind: 'ip',
        label: 'Gateway',
        mono: true,
        where: 'The address of the router in this network, often the first one.',
      },
      dhcpRanges: {
        kind: 'list',
        label: 'DHCP ranges',
        mono: true,
        hint: 'One range per line, written as 10.0.0.100 - 10.0.0.200.',
        where: 'The router shows it, or the server that hands out the addresses.',
      },
      ...COMMON,
    },
  },
  ip_address: {
    label: 'IP address',
    plural: 'IP addresses',
    idPrefix: 'ip',
    nameLabel: 'Address',
    nameRule: 'ipv4',
    fields: { ...COMMON },
  },
  person: {
    label: 'Person',
    plural: 'People',
    idPrefix: 'per',
    nameLabel: 'Name',
    fields: {
      title: { kind: 'text', label: 'Title' },
      department: { kind: 'text', label: 'Department' },
      email: { kind: 'text', label: 'Email', mono: true },
      ...COMMON,
    },
  },
});

/**
 * What only a phone has: its numbers. They are kept with the phone, and shown with whoever
 * uses it.
 * @type {readonly {key: string, label: string}[]}
 */
export const PHONE_NUMBERS = Object.freeze(
  Object.entries(NODE_TYPES.device.fields)
    .filter(([, field]) => field.only === 'phone')
    .map(([key, { label }]) => ({ key, label })),
);

/**
 * @typedef {object} EdgeType
 * @property {string} label          reads as "<from> <label> <to>"
 * @property {string[]} from
 * @property {string[]} to
 * @property {number} [maxPerFrom]
 * @property {boolean} [undirected]
 * @property {{label: string, plural: string}} [names]  what people call one, and several
 * @property {Record<string, Field>} fields
 */

/** @type {Readonly<Record<string, EdgeType>>} */
export const EDGE_TYPES = Object.freeze({
  located_in: {
    label: 'is in',
    from: ['rack', 'device', 'person', 'location', 'patch_panel'],
    to: ['location'],
    maxPerFrom: 1,
    fields: {},
  },
  mounted_in: {
    label: 'is mounted in',
    from: ['device', 'patch_panel'],
    to: ['rack'],
    maxPerFrom: 1,
    fields: { rackU: { kind: 'int', label: 'Rack unit', min: 1, max: 99 } },
  },
  has_interface: { label: 'has port', from: ['device'], to: ['interface'], fields: {} },
  connected_to: {
    label: 'is cabled to',
    from: ['interface'],
    to: ['interface'],
    undirected: true,
    names: { label: 'Cable', plural: 'Cables' },
    fields: {
      jack: { kind: 'text', label: 'Wall jack', mono: true },
      category: { kind: 'text', label: 'Cable category' },
      cableColor: { kind: 'text', label: 'Cable color' },
      length: { kind: 'text', label: 'Length' },
      notes: { kind: 'text', label: 'Notes', long: true },
      custom: { kind: 'custom', label: 'Custom fields' },
    },
  },
  terminated_at: {
    label: 'terminates at',
    from: ['circuit'],
    to: ['interface'],
    maxPerFrom: 1,
    fields: {},
  },
  assigned_to: {
    label: 'is assigned to',
    from: ['ip_address'],
    to: ['device', 'interface'],
    maxPerFrom: 1,
    fields: {},
  },
  leases_from: {
    label: 'leases from',
    from: ['device'],
    to: ['prefix'],
    maxPerFrom: 1,
    fields: {},
  },
  used_by: { label: 'is used by', from: ['device'], to: ['person'], maxPerFrom: 1, fields: {} },
});

/**
 * What a file says about the site itself, kept under meta.site.
 * @type {Readonly<Record<string, Field>>}
 */
export const SITE_FIELDS = Object.freeze({
  name: { kind: 'text', label: 'Site name', required: true },
  address: { kind: 'text', label: 'Address', where: 'Where to send a technician, or a part.' },
  notes: { kind: 'text', label: 'Notes', long: true },
});

/** What a file may say about each role, custom field and location kind it defines. */
export const DEFINITION_KEYS = Object.freeze({
  roles: ['label', 'extends', 'description'],
  fields: ['label', 'valueType', 'appliesTo', 'description', 'choices'],
  locationTypes: ['label'],
});

/** Record types a custom field may apply to. */
export const CUSTOM_FIELD_TARGETS = Object.freeze([...Object.keys(NODE_TYPES), 'connected_to']);

/** Own-property lookup, so a document can never reach Object.prototype through a key. */
export const own = (table, key) =>
  typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;

export const nodeType = (type) => own(NODE_TYPES, type);
export const edgeType = (type) => own(EDGE_TYPES, type);
