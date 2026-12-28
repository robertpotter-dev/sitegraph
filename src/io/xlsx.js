/**
 * Tables as an Excel workbook (.xlsx), which is a zip of XML parts. This is the smallest one
 * that Excel, Numbers and LibreOffice all open: one sheet per table, a bold header row that
 * stays in view, and text as inline strings.
 */

import { zipStore } from './zip.js';

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const TYPE_PREFIX = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

/**
 * Text made safe for XML. Characters XML cannot carry at all are written the way Excel
 * writes them, as _xHHHH_, and a literal that already looks like such an escape has its
 * underscore escaped so it survives the round trip.
 */
function escapeXml(value) {
  return String(value)
    .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) =>
      m.length === 2 ? m : '\uFFFD',
    )
    .replace(/[&<>"\u0000-\u0008\u000B\u000C\u000E-\u001F\r\uFFFE\uFFFF]/g, (ch) => {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      // A bare carriage return would be read back as a line feed.
      if (ch === '\r') return '&#13;';
      return `_x${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`;
    });
}

/** Column number (0-based) to letters: 0 → A, 25 → Z, 26 → AA. */
function columnLetters(index) {
  let letters = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

/**
 * Names Excel accepts for the given sheets: at most 31 characters, none of []:*?/\,
 * no apostrophe at either end, not empty, and no two alike.
 * @param {string[]} names
 * @returns {string[]}
 */
export function sheetNames(names) {
  const taken = new Set();
  return names.map((name) => {
    const base =
      String(name ?? '')
        .replace(/[[\]:*?/\\\u0000-\u001F]/g, ' ')
        .trim()
        .slice(0, 31)
        .replace(/^'+|'+$/g, '')
        .trim() || 'Sheet';
    let unique = base;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) {
      const suffix = ` (${n})`;
      unique = base.slice(0, 31 - suffix.length).trimEnd() + suffix;
    }
    taken.add(unique.toLowerCase());
    return unique;
  });
}

function cellXml(ref, value, style) {
  const s = style ? ` s="${style}"` : '';
  if (typeof value === 'number')
    return Number.isFinite(value) ? `<c r="${ref}"${s}><v>${value}</v></c>` : '';
  const text = value === undefined || value === null ? '' : String(value);
  if (text === '') return ''; // an empty cell is simply absent
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

function sheetXml(table) {
  const header = table.columns.map((column) => column.label);
  const body = table.rows.map((row) => table.columns.map((column) => row[column.key]));
  const grid = [header, ...body];

  // Widths follow the longest line in each column, within sensible bounds.
  const widths = table.columns.map((_, c) => {
    let longest = 0;
    for (const row of grid)
      for (const line of String(row[c] ?? '').split('\n')) longest = Math.max(longest, line.length);
    return Math.min(Math.max(longest + 2, 8), 60);
  });
  const cols = widths.length
    ? `<cols>${widths
        .map((width, c) => `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`)
        .join('')}</cols>`
    : '';

  const rows = grid
    .map((row, r) => {
      const cells = row.map((value, c) => cellXml(`${columnLetters(c)}${r + 1}`, value, r ? 0 : 1));
      return `<row r="${r + 1}">${cells.join('')}</row>`;
    })
    .join('');

  return (
    `${XML_HEADER}<worksheet xmlns="${NS_MAIN}">` +
    '<sheetViews><sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>' +
    `${cols}<sheetData>${rows}</sheetData></worksheet>`
  );
}

const STYLES_XML =
  `${XML_HEADER}<styleSheet xmlns="${NS_MAIN}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '</styleSheet>';

/**
 * A workbook with one sheet per table.
 * @param {import('./tables.js').Table[]} tables
 * @returns {Uint8Array} the bytes of an .xlsx file; the same tables give the same bytes
 */
export function toXlsx(tables) {
  // A workbook must have a sheet, so no tables still yields one empty sheet.
  const list = tables.length ? tables : [{ name: 'Sheet1', columns: [], rows: [] }];
  const names = sheetNames(list.map((table) => table.name));
  const each = (build) => list.map((_, i) => build(i + 1, names[i])).join('');

  const contentTypes =
    `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    `<Override PartName="/xl/workbook.xml" ContentType="${TYPE_PREFIX}.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="${TYPE_PREFIX}.styles+xml"/>` +
    each(
      (n) =>
        `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE_PREFIX}.worksheet+xml"/>`,
    ) +
    '</Types>';

  const rootRels =
    `${XML_HEADER}<Relationships xmlns="${NS_PKG_REL}">` +
    `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
    '</Relationships>';

  const workbook =
    `${XML_HEADER}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>` +
    each((n, name) => `<sheet name="${escapeXml(name)}" sheetId="${n}" r:id="rId${n}"/>`) +
    '</sheets></workbook>';

  const workbookRels =
    `${XML_HEADER}<Relationships xmlns="${NS_PKG_REL}">` +
    each(
      (n) =>
        `<Relationship Id="rId${n}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`,
    ) +
    `<Relationship Id="rId${list.length + 1}" Type="${NS_REL}/styles" Target="styles.xml"/>` +
    '</Relationships>';

  return zipStore([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    { name: 'xl/styles.xml', data: STYLES_XML },
    ...list.map((table, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(table) })),
  ]);
}
