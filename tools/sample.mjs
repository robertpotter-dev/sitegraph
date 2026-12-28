/**
 * Build the sample site, src/sample/prairie-marsh-motors.json.
 *
 * Prairie Marsh Motors is a made-up car dealership: two buildings, three racks, seven
 * networks and a little over a hundred devices, documented the way a careful technician
 * would. It exists to show every part of SiteGraph with believable data, including the
 * awkward parts: desk phones with a PC plugged into the back, laptops nobody cabled, a
 * camera nobody wrote a location for.
 *
 * The file is generated so that it can be regenerated: nothing here is random at run
 * time, so the same script always writes the same bytes. Run `npm run sample`.
 */

import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { writeDocument } from '../src/core/document.js';
import { FORMAT_VERSION } from '../src/core/schema.js';
import { validate } from '../src/core/validate.js';

const DAY = 86_400_000;
const START = Date.parse('2026-03-02T14:00:00.000Z'); // the week the site was documented

/** A small repeatable number source, so MACs and serials look assigned, not patterned. */
function sequence(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSample() {
  const next = sequence(404);
  const hex = (length) =>
    Array.from({ length }, () =>
      Math.floor(next() * 16)
        .toString(16)
        .toUpperCase(),
    ).join('');
  const mac = (oui) => `${oui}:${hex(2)}:${hex(2)}:${hex(2)}`;
  const serial = (prefix) => `${prefix}${hex(8)}`;
  const pick = (list) => list[Math.floor(next() * list.length)];

  const nodes = [];
  const edges = [];
  let clock = 0;
  /** Each record is stamped a few minutes after the last, like a real documentation pass. */
  const stamp = (day) => new Date(START + day * DAY + clock++ * 90_000).toISOString();

  const tidy = (attrs) =>
    Object.fromEntries(
      Object.entries(attrs).filter(([, value]) => value !== undefined && value !== ''),
    );

  function node(id, type, name, attrs = {}, day = 0) {
    const ts = stamp(day);
    nodes.push({
      id,
      type,
      name,
      attrs: tidy(attrs),
      updatedAt: ts,
      history: [{ ts, summary: 'Created' }],
    });
    return id;
  }
  const edge = (from, type, to, attrs) =>
    edges.push(attrs ? { from, type, to, attrs: tidy(attrs) } : { from, type, to });
  /** Add a later history entry to a record, as an edit would. */
  function later(id, day, summary) {
    const record = nodes.find((candidate) => candidate.id === id);
    const ts = stamp(day);
    record.history.push({ ts, summary });
    record.updatedAt = ts;
  }

  /** Leave out what nobody has written down yet, and say why. Checks will point it out. */
  function unknown(id, field, why) {
    const { attrs } = nodes.find((candidate) => candidate.id === id);
    delete attrs[field];
    attrs.notes = attrs.notes ? `${attrs.notes} ${why}` : why;
  }

  /* ---------- places ---------- */

  const place = (id, name, locationType, inside, notes) => {
    node(`loc-${id}`, 'location', name, { locationType, notes });
    if (inside) edge(`loc-${id}`, 'located_in', `loc-${inside}`);
  };
  place(
    'main',
    'Main Building',
    'building',
    null,
    'Built 1998, showroom addition 2011. Drop ceiling throughout except the service bays.',
  );
  place(
    'showroom',
    'Showroom',
    'showroom',
    'main',
    'Floor boxes under the display cars. Jacks SH-01 to SH-16.',
  );
  place(
    'sales',
    'Sales Offices',
    'office',
    'main',
    'Six glass offices along the north wall. Jacks SA-01 to SA-12.',
  );
  place('finance', 'Finance Office', 'office', 'main', 'Locked after hours. Jacks FI-01 to FI-06.');
  place(
    'admin',
    'Admin Office',
    'office',
    'main',
    'Upstairs, above the parts counter. Jacks AD-01 to AD-12.',
  );
  place(
    'lounge',
    'Customer Lounge',
    'room',
    'main',
    'Guest Wi-Fi only. The coffee machine must never be plugged into a network jack again.',
  );
  place(
    'mdf',
    'Server Room',
    'MDF',
    'main',
    'Behind the parts counter. Key is with the office manager.',
  );
  place(
    'drive',
    'Service Drive',
    'department',
    'main',
    'Four advisor desks beside the drive-through lane. Jacks SD-01 to SD-10.',
  );
  place(
    'bays',
    'Service Bays',
    'department',
    'main',
    'Twelve bays. Diagnostic carts are on Wi-Fi; the bay PCs are wired.',
  );
  place(
    'svc-idf',
    'Service IDF',
    'IDF',
    'bays',
    'Wall cabinet above the tool crib. Bring a ladder.',
  );
  place(
    'parts',
    'Parts Department',
    'department',
    'main',
    'Counter, back office and warehouse. Jacks PA-01 to PA-08.',
  );
  place(
    'collision',
    'Collision Center',
    'building',
    null,
    'Separate building across the lot, fed by fiber in underground conduit.',
  );
  place(
    'body',
    'Body Shop',
    'department',
    'collision',
    'Dusty. Everything here is in a sealed enclosure for a reason.',
  );
  place('body-office', 'Estimating Office', 'office', 'collision');
  place('body-idf', 'Body Shop IDF', 'IDF', 'collision', 'Closet beside the paint booth controls.');
  place(
    'lot',
    'Vehicle Lot',
    'outdoor',
    null,
    'Pole-mounted cameras and one outdoor access point.',
  );

  const rack = (id, name, heightU, where, notes) => {
    node(`rack-${id}`, 'rack', name, { heightU, notes });
    edge(`rack-${id}`, 'located_in', `loc-${where}`);
  };
  rack(
    'main',
    'Main Rack',
    42,
    'mdf',
    'Four-post, rear door removed. Patch cables are colour coded: blue data, yellow uplink, green voice.',
  );
  rack(
    'svc',
    'Service Wall Rack',
    9,
    'svc-idf',
    'Hinged wall cabinet. Fan filter needs cleaning every quarter.',
  );
  rack('body', 'Body Shop Wall Rack', 12, 'body-idf', 'Sealed cabinet with its own filter.');

  const panel = (id, name, jackCount, rackId, rackU, notes) => {
    node(`pp-${id}`, 'patch_panel', name, { jackCount, notes });
    edge(`pp-${id}`, 'mounted_in', `rack-${rackId}`, { rackU });
  };
  panel('a', 'Patch Panel A', 48, 'main', 40, 'Showroom, sales and finance jacks.');
  panel('b', 'Patch Panel B', 48, 'main', 39, 'Admin, parts, lounge and service drive jacks.');
  panel('svc', 'Service Patch Panel', 24, 'svc', 8, 'Bay jacks SB-01 to SB-18.');
  panel('body', 'Body Shop Patch Panel', 24, 'body', 11, 'Jacks BS-01 to BS-12.');

  /* ---------- networks ---------- */

  const networks = {};
  const network = (key, third, description, vlanId, dhcpRanges, notes) => {
    const cidr = `10.50.${third}.0/24`;
    networks[key] = { id: `pfx-${key}`, base: `10.50.${third}.`, vlanId };
    node(`pfx-${key}`, 'prefix', cidr, {
      description,
      vlanId,
      gatewayIp: `10.50.${third}.1`,
      dhcpRanges,
      notes,
    });
  };
  network(
    'mgmt',
    0,
    'Management',
    10,
    undefined,
    'Switches, firewall, servers and UPS cards. Static only.',
  );
  network('staff', 20, 'Staff workstations', 20, ['10.50.20.50 - 10.50.20.220']);
  network(
    'voice',
    30,
    'Voice',
    30,
    ['10.50.30.50 - 10.50.30.200'],
    'Phones learn this VLAN from the switch and pass the staff VLAN through to the PC behind them.',
  );
  network('print', 40, 'Printers', 40, undefined, 'Static, so the print server never loses them.');
  network('cam', 50, 'Cameras', 50, undefined, 'No route to the internet. Recorder only.');
  network(
    'shop',
    60,
    'Shop equipment',
    60,
    ['10.50.60.100 - 10.50.60.180'],
    'Diagnostic tools, alignment rack, paint mixing PC.',
  );
  network(
    'guest',
    99,
    'Guest Wi-Fi',
    99,
    ['10.50.99.20 - 10.50.99.250'],
    'Isolated. Customers only.',
  );

  const used = new Set();
  /** Record an address on a device (or one of its ports). */
  function address(holder, key, host, notes) {
    const name = `${networks[key].base}${host}`;
    if (used.has(name)) throw new Error(`${name} used twice`);
    used.add(name);
    const id = `ip-${name.replaceAll('.', '-')}`;
    node(id, 'ip_address', name, { notes });
    edge(id, 'assigned_to', holder);
  }

  /* ---------- devices, ports and cables ---------- */

  const hostnames = new Set();
  let assets = 1000;
  function device(id, name, role, attrs, where, day = 1) {
    if (attrs.hostname) hostnames.add(attrs.hostname);
    const { custom, leases, ...rest } = attrs;
    node(
      `dev-${id}`,
      'device',
      name,
      {
        role,
        ipAssignment: 'dhcp',
        assetTag: `PMM-${assets++}`,
        ...rest,
        custom: custom && Object.keys(tidy(custom)).length ? tidy(custom) : undefined,
      },
      day,
    );
    if (where?.rack) edge(`dev-${id}`, 'mounted_in', `rack-${where.rack}`, { rackU: where.u });
    else if (where) edge(`dev-${id}`, 'located_in', `loc-${where}`);
    if (leases) edge(`dev-${id}`, 'leases_from', networks[leases].id);
    return `dev-${id}`;
  }
  function port(deviceId, name, attrs = {}) {
    const id = `if-${deviceId.slice(4)}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    node(id, 'interface', name, { portMode: 'access', ...attrs });
    edge(deviceId, 'has_interface', id);
    return id;
  }
  const cable = (a, b, attrs) => edge(a, 'connected_to', b, attrs);

  /** A switch with numbered copper ports and SFP uplinks. Returns a function that hands out ports. */
  function switchPorts(deviceId, copper, uplinks, poe) {
    const ids = [];
    for (let i = 1; i <= copper; i++)
      ids.push(port(deviceId, `p${i}`, { stdName: `Gi1/0/${i}`, media: 'copper', poe }));
    const sfp = [];
    for (let i = 1; i <= uplinks; i++)
      sfp.push(
        port(deviceId, `SFP${i}`, {
          stdName: `Te1/1/${i}`,
          media: 'sfp+',
          portMode: 'trunk',
          nativeVlan: 10,
          allowedVlans: '10,20,30,40,50,60,99',
        }),
      );
    let cursor = 0;
    return {
      sfp,
      /** Take the next free copper port and set what it carries. */
      take(attrs = {}) {
        const id = ids[cursor++];
        if (!id) throw new Error(`${deviceId} is out of ports`);
        Object.assign(nodes.find((candidate) => candidate.id === id).attrs, tidy(attrs));
        return id;
      },
    };
  }

  // The edge: two circuits into one firewall.
  const firewall = device(
    'fw',
    'Edge Firewall',
    'firewall',
    {
      ipAssignment: 'static',
      hostname: 'PMM-FW-01',
      manufacturer: 'Fortinet',
      model: 'FortiGate 100F',
      serial: serial('FG100F'),
      mac: mac('00:09:0F'),
      notes:
        'Routes between every VLAN. Config backup is in the office safe on a USB stick, and in the password manager.',
      custom: { 'warranty-end': '2029-03-31', 'support-contract': 'FC-10-F100F-247' },
    },
    { rack: 'main', u: 42 },
    0,
  );
  const wan1 = port(firewall, 'wan1', { media: 'fiber', notes: 'Primary internet.' });
  const wan2 = port(firewall, 'wan2', {
    media: 'copper',
    notes: 'Backup internet. Fails over automatically.',
  });
  const fwLan = port(firewall, 'lan1', {
    portMode: 'trunk',
    nativeVlan: 10,
    allowedVlans: '10,20,30,40,50,60,99',
    media: 'copper',
  });
  port(firewall, 'mgmt', { notes: 'Unused. Manage over lan1.' });
  for (const [key, { base }] of Object.entries(networks)) {
    const name = `${base}1`;
    used.add(name);
    const id = `ip-${name.replaceAll('.', '-')}`;
    node(id, 'ip_address', name, { notes: `Gateway for ${key}.` });
    edge(id, 'assigned_to', fwLan);
  }

  node(
    'ckt-fiber',
    'circuit',
    'Fiber Internet',
    {
      circuitType: 'internet',
      provider: 'Prairie Fiber Co-op',
      bandwidth: '1 Gbps symmetric',
      circuitId: 'PFC-88-204417',
      wanIp: '203.0.113.10',
      staticBlock: '203.0.113.8/29',
      ispGateway: '203.0.113.9',
      notes: 'Handoff is the grey ONT on the server room wall. Support line is on the sticker.',
    },
    0,
  );
  edge('ckt-fiber', 'terminated_at', wan1);
  node(
    'ckt-cable',
    'circuit',
    'Cable Backup',
    {
      circuitType: 'internet',
      provider: 'Marshland Cable',
      bandwidth: '300 / 20 Mbps',
      circuitId: 'MC-0071-5530-02',
      wanIp: '198.51.100.44',
      ispGateway: '198.51.100.1',
      notes: 'Modem sits on the shelf at U2. Billed to the service department.',
    },
    0,
  );
  edge('ckt-cable', 'terminated_at', wan2);
  node(
    'ckt-sip',
    'circuit',
    'SIP Trunk',
    {
      circuitType: 'sip',
      provider: 'Plains Voice',
      bandwidth: '24 channels',
      circuitId: 'PV-SIP-31077',
      notes:
        'Delivered over the internet circuits, so it has no port of its own. Main number 555-0100.',
    },
    0,
  );

  // Core and distribution.
  const core = device(
    'sw-core',
    'Core Switch',
    'core-switch',
    {
      ipAssignment: 'static',
      hostname: 'PMM-SW-CORE',
      manufacturer: 'Aruba',
      model: '6300M 24G',
      serial: serial('SG3'),
      mac: mac('94:60:D5'),
      notes:
        'Everything meets here. Do not reboot during business hours: the phones take four minutes to come back.',
      custom: { 'warranty-end': '2031-06-30' },
    },
    { rack: 'main', u: 37 },
    0,
  );
  const corePorts = switchPorts(core, 24, 4);
  address(core, 'mgmt', 2);
  cable(
    corePorts.take({
      portMode: 'trunk',
      nativeVlan: 10,
      allowedVlans: '10,20,30,40,50,60,99',
      notes: 'To the firewall.',
    }),
    fwLan,
    { category: 'Cat6', cableColor: 'yellow', length: '1 m' },
  );

  const access = {};
  function accessSwitch(key, name, hostname, model, copper, where, host, uplink, notes) {
    const id = device(
      `sw-${key}`,
      name,
      'switch',
      {
        ipAssignment: 'static',
        hostname,
        manufacturer: 'Aruba',
        model,
        serial: serial('SG4'),
        mac: mac('94:60:D5'),
        notes,
        custom: { 'warranty-end': '2031-06-30' },
      },
      where,
      0,
    );
    access[key] = switchPorts(id, copper, 4, 'PoE+');
    address(id, 'mgmt', host);
    cable(corePorts.sfp.shift(), access[key].sfp[0], uplink);
    return id;
  }
  accessSwitch(
    'a',
    'Front Switch',
    'PMM-SW-A',
    '6200F 48G PoE+',
    48,
    { rack: 'main', u: 35 },
    3,
    { category: 'DAC', cableColor: 'black', length: '0.5 m' },
    'Showroom, sales and finance.',
  );
  accessSwitch(
    'b',
    'Back Switch',
    'PMM-SW-B',
    '6200F 48G PoE+',
    48,
    { rack: 'main', u: 33 },
    4,
    { category: 'DAC', cableColor: 'black', length: '0.5 m' },
    'Admin, parts, lounge and service drive.',
  );
  accessSwitch(
    'svc',
    'Service Switch',
    'PMM-SW-SVC',
    '6200F 24G PoE+',
    24,
    { rack: 'svc', u: 6 },
    5,
    {
      category: 'OM4 fiber',
      cableColor: 'aqua',
      length: '62 m',
      notes: 'Runs above the parts warehouse ceiling.',
    },
    'Service bays.',
  );
  accessSwitch(
    'body',
    'Body Shop Switch',
    'PMM-SW-BODY',
    '6200F 24G PoE+',
    24,
    { rack: 'body', u: 9 },
    6,
    {
      category: 'OS2 fiber',
      cableColor: 'yellow',
      length: '140 m',
      notes: 'Underground conduit between the buildings. Spare pair is dark.',
    },
    'The whole collision center hangs off this one uplink.',
  );
  unknown(
    'dev-sw-body',
    'serial',
    'Swapped under warranty. The label of the new one is behind it.',
  );

  /** Something wired straight to the core, in the rack. */
  function rackGear(id, name, role, attrs, u, net, host, portName = 'eth0') {
    const deviceId = device(
      id,
      name,
      role,
      { ipAssignment: 'static', ...attrs },
      { rack: 'main', u },
      0,
    );
    const nic = port(deviceId, portName, { media: 'copper' });
    cable(corePorts.take({ accessVlan: networks[net].vlanId }), nic, {
      category: 'Cat6',
      cableColor: 'blue',
      length: '2 m',
    });
    address(deviceId, net, host);
    return deviceId;
  }
  rackGear(
    'srv-dms',
    'DMS Server',
    'server',
    {
      hostname: 'PMM-DMS-01',
      manufacturer: 'Dell',
      model: 'PowerEdge R360',
      serial: serial('DL'),
      mac: mac('B0:7B:25'),
      notes:
        'Dealer management system and file shares. Backs up nightly to the NAS and weekly off site.',
      custom: { 'warranty-end': '2030-01-15', 'support-contract': 'ProSupport NBD' },
    },
    30,
    'mgmt',
    10,
  );
  rackGear(
    'nas',
    'Backup NAS',
    'server',
    {
      hostname: 'PMM-NAS-01',
      manufacturer: 'Synology',
      model: 'RS1221+',
      serial: serial('SY'),
      mac: mac('00:11:32'),
      notes: 'Eight bays, six in use. Drive 4 was replaced in May.',
    },
    28,
    'mgmt',
    11,
  );
  const nvr = rackGear(
    'nvr',
    'Camera Recorder',
    'nvr',
    {
      hostname: 'PMM-NVR-01',
      manufacturer: 'Axis',
      model: 'S1232 Rack',
      serial: serial('AX'),
      mac: mac('AC:CC:8E'),
      notes: 'Keeps 30 days. The lot cameras record on motion only.',
    },
    26,
    'cam',
    5,
  );
  rackGear(
    'pbx',
    'Phone System',
    'pbx',
    {
      hostname: 'PMM-PBX-01',
      manufacturer: 'Yeastar',
      model: 'P570',
      serial: serial('YS'),
      mac: mac('F4:B5:49'),
      notes:
        'Registers to the SIP trunk. Auto attendant greeting was last recorded by the office manager.',
    },
    25,
    'voice',
    5,
  );
  rackGear(
    'ups-main',
    'Main UPS',
    'ups',
    {
      hostname: 'PMM-UPS-01',
      manufacturer: 'APC',
      model: 'SMT2200RM2UC',
      serial: serial('AS'),
      mac: mac('28:29:86'),
      notes: 'About 25 minutes at current load. Batteries due 2028.',
      custom: { 'warranty-end': '2028-09-30' },
    },
    1,
    'mgmt',
    20,
    'network card',
  );
  later('dev-nas', 71, 'Replaced drive 4');

  /* ---------- people and their desks ---------- */

  const people = [];
  function person(id, name, title, department, where, notes) {
    const first = name.split(' ')[0].toLowerCase();
    const last = name.split(' ').at(-1).toLowerCase();
    node(
      `per-${id}`,
      'person',
      name,
      { title, department, email: `${first}.${last}@prairiemarsh.example`, notes },
      2,
    );
    edge(`per-${id}`, 'located_in', `loc-${where}`);
    people.push({ id: `per-${id}`, name, department });
    return `per-${id}`;
  }

  const PC_MODELS = [
    ['Dell', 'OptiPlex 7020 Micro', 'B0:7B:25'],
    ['Dell', 'OptiPlex 7010 SFF', 'B0:7B:25'],
    ['HP', 'EliteDesk 800 G9 Mini', '5C:60:BA'],
    ['Lenovo', 'ThinkCentre M70q', '6C:24:08'],
  ];
  const LAPTOPS = [
    ['Dell', 'Latitude 7450', 'B0:7B:25'],
    ['Lenovo', 'ThinkPad T14 Gen 5', '6C:24:08'],
  ];
  let extension = 200;
  const jackNumber = {};
  const jack = (prefix) => {
    jackNumber[prefix] = (jackNumber[prefix] || 0) + 1;
    return `${prefix}-${String(jackNumber[prefix]).padStart(2, '0')}`;
  };
  const run = () => `${12 + Math.floor(next() * 50)} m`;

  /**
   * A desk: a phone on the wall jack with the PC plugged into the back of the phone.
   * This is how most offices are wired, and it means the PC goes down with the phone.
   */
  function desk({
    code,
    owner,
    ownerName,
    where,
    sw,
    jacks,
    department,
    did,
    pcNotes,
    phoneNotes,
    chained = true,
  }) {
    const ext = String(extension++);
    const phone = device(
      `phone-${code}`,
      `${ownerName || code} Phone`,
      'phone',
      {
        hostname: `PMM-PH-${ext}`,
        manufacturer: 'Yealink',
        model: 'T54W',
        serial: serial('YL'),
        mac: mac('80:5E:C0'),
        poe: 'PoE',
        leases: 'voice',
        department,
        extension: ext,
        did,
        notes: phoneNotes,
      },
      where,
      3,
    );
    const phoneLan = port(phone, 'lan', { media: 'copper', notes: 'To the wall.' });
    const phonePc = port(phone, 'pc', {
      media: 'copper',
      accessVlan: 20,
      notes: 'Pass-through for the computer.',
    });
    cable(
      access[sw].take({ accessVlan: 20, notes: 'Voice VLAN 30 tagged for the phone.' }),
      phoneLan,
      { jack: jack(jacks), category: 'Cat6', cableColor: 'green', length: run() },
    );
    if (owner) edge(phone, 'used_by', owner);

    const [manufacturer, model, oui] = pick(PC_MODELS);
    const pc = device(
      `pc-${code}`,
      `${ownerName || code} PC`,
      'desktop',
      {
        hostname: `PMM-${code.toUpperCase()}`,
        manufacturer,
        model,
        serial: serial('PC'),
        mac: mac(oui),
        leases: 'staff',
        department,
        notes: pcNotes,
        custom: {
          'purchase-date': pick(['2023-04-18', '2024-02-06', '2024-09-23', '2025-05-12']),
          'dms-terminal': `T${100 + Number(ext) - 200}`,
        },
      },
      where,
      3,
    );
    const nic = port(pc, 'eth0', { media: 'copper' });
    if (chained)
      cable(phonePc, nic, {
        category: 'Cat5e',
        cableColor: 'grey',
        length: '2 m',
        notes: 'Patch cord from the back of the phone.',
      });
    else
      cable(access[sw].take({ accessVlan: 20 }), nic, {
        jack: jack(jacks),
        category: 'Cat6',
        cableColor: 'blue',
        length: run(),
      });
    if (owner) edge(pc, 'used_by', owner);
    return { phone, pc };
  }

  const staff = [
    // code, name, title, department, place, switch, jack prefix, notes
    [
      'gm',
      'Tom Higgins',
      'General Manager',
      'Management',
      'admin',
      'b',
      'AD',
      'Still prints emails to read them.',
    ],
    [
      'om',
      'Marisol Vega',
      'Office Manager',
      'Administration',
      'admin',
      'b',
      'AD',
      'Holds the server room key and the alarm codes.',
    ],
    [
      'ctrl',
      'Priya Raman',
      'Controller',
      'Accounting',
      'admin',
      'b',
      'AD',
      'Month end is the first three business days. Do not touch her PC then.',
    ],
    ['ap1', 'Dennis Okafor', 'Accounts Payable', 'Accounting', 'admin', 'b', 'AD'],
    [
      'title',
      'Joan Whitlock',
      'Title Clerk',
      'Accounting',
      'admin',
      'b',
      'AD',
      'Needs the check printer in the Finance Office.',
    ],
    ['hr', 'Caleb Stroud', 'HR and Payroll', 'Administration', 'admin', 'b', 'AD'],
    [
      'bdc1',
      'Renee Duval',
      'BDC Lead',
      'Sales',
      'admin',
      'b',
      'AD',
      'Headset user. The phone is only there for the PC.',
    ],
    ['bdc2', 'Marcus Bell', 'BDC Agent', 'Sales', 'admin', 'b', 'AD'],
    [
      'gsm',
      'Wayne Anderson',
      'General Sales Manager',
      'Sales',
      'sales',
      'a',
      'SA',
      'Desk faces the showroom. Wants a second monitor.',
    ],
    ['sm1', 'Lauren Kessler', 'New Car Manager', 'Sales', 'sales', 'a', 'SA'],
    ['sm2', 'Omar Haddad', 'Used Car Manager', 'Sales', 'sales', 'a', 'SA'],
    ['s1', 'Tyler Brandt', 'Sales Consultant', 'Sales', 'showroom', 'a', 'SH'],
    ['s2', 'Nadia Petrov', 'Sales Consultant', 'Sales', 'showroom', 'a', 'SH'],
    [
      's3',
      'Greg Molina',
      'Sales Consultant',
      'Sales',
      'showroom',
      'a',
      'SH',
      'Unplugs things to charge his phone.',
    ],
    ['s4', 'Ashley Tran', 'Sales Consultant', 'Sales', 'showroom', 'a', 'SH'],
    ['s5', 'Devon Clarke', 'Sales Consultant', 'Sales', 'showroom', 'a', 'SH'],
    ['s6', 'Ines Marchetti', 'Internet Sales', 'Sales', 'showroom', 'a', 'SH'],
    [
      'fi1',
      'Howard Lin',
      'Finance Manager',
      'Finance',
      'finance',
      'a',
      'FI',
      'Signature pad and check printer on this desk.',
    ],
    ['fi2', 'Bianca Rossi', 'Finance Manager', 'Finance', 'finance', 'a', 'FI'],
    ['svm', 'Ray Dombrowski', 'Service Manager', 'Service', 'drive', 'b', 'SD'],
    ['sa1', 'Kim Nakamura', 'Service Advisor', 'Service', 'drive', 'b', 'SD'],
    ['sa2', 'Luis Ortega', 'Service Advisor', 'Service', 'drive', 'b', 'SD'],
    ['sa3', 'Hannah Becker', 'Service Advisor', 'Service', 'drive', 'b', 'SD'],
    ['war', 'Pete Lindqvist', 'Warranty Administrator', 'Service', 'drive', 'b', 'SD'],
    [
      'cash',
      'Dana Whitfield',
      'Cashier',
      'Service',
      'drive',
      'b',
      'SD',
      'Card terminal on the counter beside this PC.',
    ],
    ['pm', 'Vince Carbone', 'Parts Manager', 'Parts', 'parts', 'b', 'PA'],
    ['pc1', 'Shonda Reyes', 'Parts Counter', 'Parts', 'parts', 'b', 'PA'],
    ['pc2', 'Eli Thornton', 'Parts Counter', 'Parts', 'parts', 'b', 'PA'],
    ['bsm', 'Frank Novak', 'Body Shop Manager', 'Collision', 'body-office', 'body', 'BS'],
    [
      'est1',
      'Carla Jimenez',
      'Estimator',
      'Collision',
      'body-office',
      'body',
      'BS',
      'Uploads photos all day. First to notice a slow uplink.',
    ],
    ['est2', 'Scott Abernathy', 'Estimator', 'Collision', 'body-office', 'body', 'BS'],
  ];
  const DIRECT_LINES = ['gm', 'gsm', 'svm', 'pm', 'bsm', 'fi1'];
  const desks = {};
  for (const [code, name, title, department, where, sw, jacks, notes] of staff) {
    const owner = person(code, name, title, department, where, notes);
    desks[code] = desk({
      code,
      owner,
      ownerName: name.split(' ')[0] + ' ' + name.split(' ').at(-1)[0] + '.',
      where,
      sw,
      jacks,
      department,
      did: DIRECT_LINES.includes(code)
        ? `555-01${String(10 + DIRECT_LINES.indexOf(code))}`
        : undefined,
      // A few desks have their own data jack, so not every PC rides on a phone.
      chained: !['ctrl', 'fi1', 'est1'].includes(code),
    });
  }
  // Shared desks with no one person.
  desk({
    code: 'recept',
    ownerName: 'Reception',
    where: 'showroom',
    sw: 'a',
    jacks: 'SH',
    department: 'Sales',
    did: '555-0100',
    phoneNotes: 'Main line rings here first, then the BDC.',
  });
  desk({
    code: 'kiosk',
    ownerName: 'Parts Will-Call',
    where: 'parts',
    sw: 'b',
    jacks: 'PA',
    department: 'Parts',
  });
  later(desks.gm.pc, 40, 'Replaced failed power supply');
  later(desks.s3.phone, 55, 'Moved to jack SH-06 after the desk shuffle');

  // Laptops and tablets live on Wi-Fi, so there is no cable to record.
  function wireless(id, name, role, [manufacturer, model, oui], owner, where, notes, custom) {
    const deviceId = device(
      id,
      name,
      role,
      {
        hostname: `PMM-${id.toUpperCase()}`,
        manufacturer,
        model,
        serial: serial('LT'),
        mac: mac(oui),
        leases: role === 'tablet' ? 'shop' : 'staff',
        notes,
        custom,
      },
      where,
      4,
    );
    if (owner) edge(deviceId, 'used_by', `per-${owner}`);
    return deviceId;
  }
  wireless(
    'lt-gm',
    'Tom H. Laptop',
    'laptop',
    LAPTOPS[0],
    'gm',
    'admin',
    'Docked at his desk most days; the dock is on Wi-Fi too.',
    { 'purchase-date': '2025-01-20' },
  );
  wireless(
    'lt-gsm',
    'Wayne A. Laptop',
    'laptop',
    LAPTOPS[1],
    'gsm',
    'sales',
    'Goes to auctions on Tuesdays.',
    { 'purchase-date': '2024-08-05' },
  );
  wireless('lt-svm', 'Ray D. Laptop', 'laptop', LAPTOPS[0], 'svm', 'drive', undefined, {
    'purchase-date': '2024-08-05',
  });
  for (let i = 1; i <= 4; i++)
    wireless(
      `tab-sa${i}`,
      `Service Tablet ${i}`,
      'tablet',
      ['Apple', 'iPad 10th gen', 'F0:18:98'],
      null,
      'drive',
      i === 3 ? 'Cracked corner. Still works; replacement is budgeted.' : 'Walk-around check-in.',
    );

  /* ---------- shared equipment ---------- */

  /** A wired device with one port on an access switch. */
  function wired(
    id,
    name,
    role,
    attrs,
    where,
    sw,
    { vlan, jacks, net, host, poe, cableColor = 'blue', portName = 'eth0', day = 3 } = {},
  ) {
    const deviceId = device(
      id,
      name,
      role,
      { ipAssignment: host ? 'static' : 'dhcp', poe, ...attrs },
      where,
      day,
    );
    const nic = port(deviceId, portName, { media: 'copper' });
    cable(access[sw].take({ accessVlan: vlan }), nic, {
      jack: jacks ? jack(jacks) : undefined,
      category: 'Cat6',
      cableColor,
      length: run(),
    });
    if (host) address(deviceId, net, host);
    return deviceId;
  }

  const printer = (id, name, model, where, sw, jacks, host, notes, role = 'mfp') =>
    wired(
      `prt-${id}`,
      name,
      role,
      {
        hostname: `PMM-PRT-${id.toUpperCase()}`,
        manufacturer: model.split(' ')[0],
        model: model.split(' ').slice(1).join(' '),
        serial: serial('PR'),
        mac: mac('00:21:B7'),
        notes,
      },
      where,
      sw,
      { vlan: 40, jacks, net: 'print', host },
    );
  printer(
    'admin',
    'Admin Copier',
    'Lexmark CX735adse',
    'admin',
    'b',
    'AD',
    10,
    'Leased. Meter reads go to the copier vendor on the 1st.',
  );
  printer(
    'sales',
    'Sales Copier',
    'Lexmark CX735adse',
    'sales',
    'a',
    'SA',
    11,
    'Jams on letterhead. Use tray 2.',
  );
  printer(
    'fi',
    'Finance Contract Printer',
    'Lexmark MS826de',
    'finance',
    'a',
    'FI',
    12,
    'Tray 3 holds contract stock. Do not load plain paper.',
    'printer',
  );
  printer(
    'check',
    'Check Printer',
    'Lexmark MS521dn',
    'finance',
    'a',
    'FI',
    13,
    'MICR toner only.',
    'printer',
  );
  printer(
    'svc',
    'Service Drive Printer',
    'Lexmark MX532adwe',
    'drive',
    'b',
    'SD',
    14,
    'Prints every repair order. Keep a spare toner in the cashier drawer.',
  );
  printer(
    'parts',
    'Parts Printer',
    'Lexmark MS531dw',
    'parts',
    'b',
    'PA',
    15,
    undefined,
    'printer',
  );
  printer(
    'label',
    'Parts Label Printer',
    'Zebra ZD421',
    'parts',
    'b',
    'PA',
    16,
    'Bin labels. Drivers are on the DMS server share.',
    'printer',
  );
  printer('body', 'Body Shop Copier', 'Lexmark CX532adwe', 'body-office', 'body', 'BS', 17);
  later('dev-prt-sales', 63, 'Replaced fuser');

  const ap = (id, name, where, sw, host, notes) =>
    wired(
      `ap-${id}`,
      name,
      'ap',
      {
        hostname: `PMM-AP-${id.toUpperCase()}`,
        manufacturer: 'Aruba',
        model: 'AP-635',
        serial: serial('CN'),
        mac: mac('94:60:D5'),
        notes,
      },
      where,
      sw,
      { vlan: 10, net: 'mgmt', host, poe: 'PoE+', cableColor: 'white', day: 1 },
    );
  ap('show', 'Showroom AP', 'showroom', 'a', 31, 'Ceiling, centre of the floor.');
  ap('sales', 'Sales AP', 'sales', 'a', 32);
  ap('admin', 'Admin AP', 'admin', 'b', 33);
  ap('lounge', 'Lounge AP', 'lounge', 'b', 34, 'Busiest AP in the building on Saturdays.');
  ap('parts', 'Parts AP', 'parts', 'b', 35, 'Covers the warehouse for the scanners.');
  ap('bay1', 'Service Bays AP East', 'bays', 'svc', 36);
  ap('bay2', 'Service Bays AP West', 'bays', 'svc', 37, 'Mounted high. Needs the lift to reach.');
  ap('body', 'Body Shop AP', 'body', 'body', 38, 'In a dust enclosure.');
  ap(
    'lot',
    'Lot AP',
    'lot',
    'a',
    39,
    'Outdoor unit on the front canopy. Surge protector at the patch panel.',
  );

  let cameraHost = 10;
  const camera = (id, name, where, sw, model, notes) =>
    wired(
      `cam-${id}`,
      name,
      'camera',
      {
        hostname: `PMM-CAM-${id.toUpperCase()}`,
        manufacturer: 'Axis',
        model,
        serial: serial('AC'),
        mac: mac('AC:CC:8E'),
        notes,
      },
      where,
      sw,
      { vlan: 50, net: 'cam', host: cameraHost++, poe: 'PoE', cableColor: 'orange', day: 1 },
    );
  camera('show1', 'Showroom Camera North', 'showroom', 'a', 'P3265-LV', 'Faces the front doors.');
  camera('show2', 'Showroom Camera South', 'showroom', 'a', 'P3265-LV');
  camera('fi', 'Finance Hall Camera', 'finance', 'a', 'M3085-V');
  camera(
    'lot1',
    'Lot Camera Front',
    'lot',
    'a',
    'Q1798-LE',
    'Pole 1. Reads plates at the entrance.',
  );
  camera('lot2', 'Lot Camera East', 'lot', 'a', 'P1468-LE', 'Pole 3.');
  camera(
    'lot3',
    'Lot Camera Used Cars',
    'lot',
    'a',
    'P1468-LE',
    'Pole 5. Spider webs trigger motion alerts every autumn.',
  );
  camera('parts', 'Parts Counter Camera', 'parts', 'b', 'M3085-V');
  camera('cash', 'Cashier Camera', 'drive', 'b', 'M3085-V', 'Over the cash drawer.');
  camera(
    'drive',
    'Service Drive Camera',
    'drive',
    'b',
    'P3265-LV',
    'Records vehicle condition at write-up.',
  );
  camera('bay1', 'Service Bays Camera East', 'bays', 'svc', 'P3265-LVE');
  camera('bay2', 'Service Bays Camera West', 'bays', 'svc', 'P3265-LVE');
  camera('body1', 'Body Shop Camera', 'body', 'body', 'P3265-LVE', 'Lens needs wiping monthly.');
  camera('body2', 'Paint Booth Camera', 'body', 'body', 'P3265-LVE');
  // One camera was installed but nobody wrote down where. Checks will point it out.
  wired(
    'cam-spare',
    'New Camera',
    'camera',
    {
      hostname: 'PMM-CAM-NEW',
      manufacturer: 'Axis',
      model: 'P3265-LVE',
      serial: serial('AC'),
      mac: mac('AC:CC:8E'),
      notes: 'Installed by the alarm company in June. Location and name still to be confirmed.',
    },
    null,
    'svc',
    { vlan: 50, net: 'cam', host: cameraHost++, poe: 'PoE', cableColor: 'orange', day: 96 },
  );

  const tv = (id, name, where, sw, jacks, notes) =>
    wired(
      `tv-${id}`,
      name,
      'tv',
      {
        hostname: `PMM-TV-${id.toUpperCase()}`,
        manufacturer: 'Samsung',
        model: 'QM55C',
        serial: serial('SS'),
        mac: mac('8C:79:F5'),
        notes,
      },
      where,
      sw,
      { vlan: 99, jacks },
    );
  tv('show1', 'Showroom Display Left', 'showroom', 'a', 'SH', 'Plays the manufacturer promo loop.');
  tv('show2', 'Showroom Display Right', 'showroom', 'a', 'SH');
  tv(
    'lounge',
    'Lounge TV',
    'lounge',
    'b',
    undefined,
    'Customers change the channel. That is fine.',
  );
  tv('drive', 'Service Status Board', 'drive', 'b', 'SD', 'Shows the service queue from the DMS.');

  // Service bays: shared PCs and shop equipment, wired straight to the service switch.
  for (let bay = 1; bay <= 8; bay++) {
    const [manufacturer, model, oui] = PC_MODELS[bay % PC_MODELS.length];
    wired(
      `bay-${bay}`,
      `Bay ${bay} PC`,
      'desktop',
      {
        hostname: `PMM-BAY-${String(bay).padStart(2, '0')}`,
        manufacturer,
        model,
        serial: serial('PC'),
        mac: mac(oui),
        leases: 'shop',
        department: 'Service',
        notes:
          bay === 5
            ? 'Keyboard is replaced about twice a year. Brake cleaner.'
            : 'Shared by the technicians in this bay.',
        custom: { 'purchase-date': bay <= 4 ? '2023-04-18' : '2024-09-23' },
      },
      'bays',
      'svc',
      { vlan: 60, jacks: 'SB' },
    );
  }
  wired(
    'align',
    'Alignment Rack PC',
    'desktop',
    {
      hostname: 'PMM-ALIGN',
      manufacturer: 'Hunter',
      model: 'HawkEye Elite console',
      serial: serial('HE'),
      mac: mac('00:E0:4C'),
      department: 'Service',
      notes: 'Vendor-managed. Do not install updates; call Hunter. They set its address by hand.',
    },
    'bays',
    'svc',
    // Right where DHCP hands them out. Checks will say that this looks wrong.
    { vlan: 60, jacks: 'SB', net: 'shop', host: 120 },
  );
  wired(
    'paint',
    'Paint Mixing PC',
    'desktop',
    {
      hostname: 'PMM-PAINT',
      manufacturer: 'Dell',
      model: 'OptiPlex 7010 SFF',
      serial: serial('PC'),
      mac: mac('B0:7B:25'),
      leases: 'shop',
      department: 'Collision',
      notes: 'Runs the paint formula software. Needs internet for colour updates only.',
    },
    'body',
    'body',
    { vlan: 60, jacks: 'BS' },
  );

  const other = (id, name, attrs, where, sw, options) =>
    wired(id, name, 'other', attrs, where, sw, options);
  other(
    'clock-main',
    'Time Clock Main',
    {
      hostname: 'PMM-CLOCK-01',
      manufacturer: 'UKG',
      model: 'InTouch DX',
      serial: serial('UK'),
      mac: mac('00:40:58'),
      notes: 'By the employee entrance.',
    },
    'parts',
    'b',
    { vlan: 20, jacks: 'PA' },
  );
  other(
    'clock-body',
    'Time Clock Body Shop',
    {
      hostname: 'PMM-CLOCK-02',
      manufacturer: 'UKG',
      model: 'InTouch DX',
      serial: serial('UK'),
      mac: mac('00:40:58'),
    },
    'body',
    'body',
    { vlan: 20, jacks: 'BS' },
  );
  other(
    'pay-cash',
    'Card Terminal Cashier',
    {
      hostname: 'PMM-PAY-01',
      manufacturer: 'Verifone',
      model: 'P400',
      serial: serial('VF'),
      mac: mac('00:0B:4F'),
      notes: 'Managed by the payment processor. Report faults to them, not to IT.',
    },
    'drive',
    'b',
    { vlan: 20, jacks: 'SD' },
  );
  other(
    'pay-parts',
    'Card Terminal Parts',
    {
      hostname: 'PMM-PAY-02',
      manufacturer: 'Verifone',
      model: 'P400',
      serial: serial('VF'),
      mac: mac('00:0B:4F'),
    },
    'parts',
    'b',
    { vlan: 20, jacks: 'PA' },
  );
  other(
    'pay-fi',
    'Card Terminal Finance',
    {
      hostname: 'PMM-PAY-03',
      manufacturer: 'Verifone',
      model: 'P400',
      serial: serial('VF'),
      mac: mac('00:0B:4F'),
    },
    'finance',
    'a',
    { vlan: 20, jacks: 'FI' },
  );
  unknown('dev-pay-fi', 'mac', 'It is bolted down, with the label underneath.');
  other(
    'key',
    'Key Cabinet',
    {
      hostname: 'PMM-KEYS',
      manufacturer: 'KeyTrak',
      model: 'Edge',
      serial: serial('KT'),
      mac: mac('00:1E:C0'),
      notes: 'Every vehicle key. If this is offline nobody can sell a car.',
    },
    'sales',
    'a',
    { vlan: 20, jacks: 'SA' },
  );
  other(
    'door',
    'Door Controller',
    {
      hostname: 'PMM-DOOR',
      manufacturer: 'Verkada',
      model: 'AC41',
      serial: serial('VK'),
      mac: mac('E0:A7:00'),
    },
    'mdf',
    'b',
    { vlan: 10, net: 'mgmt', host: 40 },
  );

  const svcUps = wired(
    'ups-svc',
    'Service IDF UPS',
    'ups',
    {
      hostname: 'PMM-UPS-02',
      manufacturer: 'APC',
      model: 'SMT750RM2UC',
      serial: serial('AS'),
      mac: mac('28:29:86'),
      notes: 'Battery replaced November 2025.',
    },
    { rack: 'svc', u: 1 },
    'svc',
    { vlan: 10, net: 'mgmt', host: 21, portName: 'network card', day: 0 },
  );
  later(svcUps, 20, 'Recorded battery replacement date');
  // The body shop UPS has no network card, so it has no address and no cable. It is still worth a record.
  device(
    'ups-body',
    'Body Shop UPS',
    'ups',
    {
      ipAssignment: 'none',
      manufacturer: 'APC',
      model: 'BR1500MS2',
      serial: serial('AS'),
      notes: 'No network card. Check the front panel on each visit.',
    },
    { rack: 'body', u: 1 },
    0,
  );
  // A tablet that nobody has set up yet. Checks will point it out.
  device(
    'tab-sa5',
    'Service Tablet 5',
    'tablet',
    {
      hostname: 'PMM-TAB-SA5',
      manufacturer: 'Apple',
      model: 'iPad 10th gen',
      serial: serial('LT'),
      mac: mac('F0:18:98'),
      notes: 'Bought for the express lane. Still in its box, so it is not on the Wi-Fi yet.',
    },
    'drive',
    4,
  );
  void nvr;

  /* ---------- the document ---------- */

  const doc = {
    meta: {
      schemaVersion: FORMAT_VERSION,
      site: {
        name: 'Prairie Marsh Motors',
        address: '404 Highway 1, Prairie Marsh',
        notes:
          'Car dealership with a separate collision center. Open Monday to Saturday; plan outages for Sunday. ' +
          'Office manager Marisol Vega is the site contact and has the server room key.',
      },
      log: [
        { ts: new Date(START).toISOString(), summary: 'Started documenting the site' },
        {
          ts: new Date(START + 4 * DAY).toISOString(),
          summary: 'Finished the first walk-through of both buildings',
        },
        {
          ts: new Date(START + 40 * DAY).toISOString(),
          summary: 'Replaced failed power supply in the General Manager PC',
        },
        {
          ts: new Date(START + 71 * DAY).toISOString(),
          summary: 'Replaced drive 4 in the Backup NAS',
        },
        {
          ts: new Date(START + 96 * DAY).toISOString(),
          summary: 'Alarm company added a camera on the service switch',
        },
      ],
    },
    definitions: {
      roles: {},
      fields: {
        'warranty-end': {
          label: 'Warranty ends',
          valueType: 'date',
          appliesTo: ['device'],
          description: 'Last day of manufacturer warranty.',
        },
        'purchase-date': {
          label: 'Purchased',
          valueType: 'date',
          appliesTo: ['device'],
        },
        'support-contract': {
          label: 'Support contract',
          valueType: 'text',
          appliesTo: ['device'],
        },
        'dms-terminal': {
          label: 'DMS terminal',
          valueType: 'identifier',
          appliesTo: ['device'],
          description: 'Terminal id the dealer management system knows this PC by.',
        },
      },
    },
    nodes,
    edges,
  };
  return doc;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const doc = buildSample();
  const issues = validate(doc);
  if (issues.length) {
    for (const issue of issues.slice(0, 20)) console.error(issue.code, issue.message);
    throw new Error(`The sample breaks ${issues.length} rules.`);
  }
  await writeFile(
    new URL('../src/sample/prairie-marsh-motors.json', import.meta.url),
    writeDocument(doc),
  );
  const count = (type) => doc.nodes.filter((candidate) => candidate.type === type).length;
  console.log(
    `sample: ${count('device')} devices, ${count('interface')} ports, ${count('person')} people, ${doc.edges.filter((e) => e.type === 'connected_to').length} cables`,
  );
}
