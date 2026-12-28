/**
 * Zip archives: just enough of the format to write .xlsx files and a set of CSV files.
 *
 * Nothing in them is compressed (the STORE method), so the output is the same bytes for the
 * same input and needs no compressor.
 */

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const END_SIG = 0x06054b50;
const UTF8_FLAG = 0x0800;
const VERSION = 20;

/** The earliest date a zip can hold. Used by default so archives are reproducible. */
const DOS_EPOCH = new Date(1980, 0, 1);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * CRC-32 as used by zip, gzip and PNG.
 * @param {Uint8Array} bytes
 * @returns {number} unsigned 32-bit checksum
 */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A date as the two 16-bit fields zip stores: [time, date], local time, 2-second steps. */
function dosDateTime(date) {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return [time, day];
}

function concat(chunks) {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/**
 * Build an uncompressed zip archive.
 * @param {{name: string, data: Uint8Array|string}[]} files  strings are stored as UTF-8
 * @param {Date} [date]  timestamp for every entry; defaults to a constant so that the
 *   same files always produce the same bytes
 * @returns {Uint8Array}
 */
export function zipStore(files, date = DOS_EPOCH) {
  const encoder = new TextEncoder();
  const [time, day] = dosDateTime(date);
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.data === 'string' ? encoder.encode(file.data) : file.data;
    if (data.length >= 0xffffffff || name.length > 0xffff)
      throw new Error(`${file.name} is too large for a zip archive.`);
    const crc = crc32(data);

    // The fields shared by the local header and the central directory entry.
    const shared = new DataView(new ArrayBuffer(26));
    shared.setUint16(0, VERSION, true);
    shared.setUint16(2, UTF8_FLAG, true);
    shared.setUint16(4, 0, true); // method: STORE
    shared.setUint16(6, time, true);
    shared.setUint16(8, day, true);
    shared.setUint32(10, crc, true);
    shared.setUint32(14, data.length, true);
    shared.setUint32(18, data.length, true);
    shared.setUint16(22, name.length, true);
    shared.setUint16(24, 0, true); // extra field length
    const sharedBytes = new Uint8Array(shared.buffer);

    const local = new DataView(new ArrayBuffer(4));
    local.setUint32(0, LOCAL_SIG, true);
    chunks.push(new Uint8Array(local.buffer), sharedBytes, name, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, CENTRAL_SIG, true);
    entry.setUint16(4, VERSION, true); // version made by
    new Uint8Array(entry.buffer).set(sharedBytes, 6);
    // comment length, disk number, internal and external attributes stay zero
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);

    offset += 4 + sharedBytes.length + name.length + data.length;
  }
  if (files.length >= 0xffff || offset >= 0xffffffff)
    throw new Error('Too much data for a zip archive.');

  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END_SIG, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return concat([...chunks, ...central, new Uint8Array(end.buffer)]);
}
