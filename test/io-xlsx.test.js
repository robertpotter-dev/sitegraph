import assert from 'node:assert/strict';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { tables } from '../src/io/tables.js';
import { sheetNames, toXlsx } from '../src/io/xlsx.js';
import { everything, filesIn, sample } from './helpers.js';

const table = (name, labels, rows) => ({
  name,
  columns: labels.map((label, i) => ({ key: `c${i}`, label })),
  rows: rows.map((cells) => Object.fromEntries(cells.map((cell, i) => [`c${i}`, cell]))),
});

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#13;': '\r' };

/** Text as Excel reads it: without the entities, and without its own _x0007_ for a character. */
const plain = (xml) =>
  xml
    .replace(/&[^;]*;/g, (entity) => ENTITIES[entity])
    .replace(/_x([0-9A-F]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

/** "AB" → 27: how many columns there are before this one. */
const before = (letters) =>
  [...letters].reduce((count, letter) => count * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The sheets of a workbook, with the text of every cell where its reference says it is. */
function sheetsIn(workbook) {
  const files = filesIn(workbook);
  const part = (name) => new TextDecoder().decode(files.get(name));
  return [...part('xl/workbook.xml').matchAll(/<sheet name="(.*?)" sheetId="(\d+)"/g)].map(
    ([, name, number]) => {
      const cells = part(`xl/worksheets/sheet${number}.xml`).matchAll(
        /<c r="([A-Z]+)(\d+)"[^>]*>(?:<v>|<is><t [^>]*>)([^<]*)</g,
      );
      const rows = [];
      for (const [, letters, row, text] of cells)
        (rows[row - 1] ??= [])[before(letters)] = plain(text);
      return { name: plain(name), rows };
    },
  );
}

/** A table the same way: an empty cell is not in the file at all. */
const asRead = ({ name, columns, rows }) => ({
  name,
  rows: [
    columns.map(({ label }) => label),
    ...rows.map((row) => columns.map(({ key }) => row[key])),
  ].map((cells) => {
    const filled = [];
    cells.forEach((cell, i) => {
      if (String(cell) !== '') filled[i] = String(cell);
    });
    return filled;
  }),
});

test('a workbook has every table of a site, sheet for sheet and cell for cell', () => {
  for (const doc of [sample(), everything()]) {
    const all = tables(index(doc));
    assert.deepEqual(sheetsIn(toXlsx(all)), all.map(asRead));
  }
  assert.ok(tables(index(everything()))[0].columns.length > 26, 'also in columns after Z');
});

test('toXlsx is deterministic and contains the parts a workbook needs', () => {
  const all = tables(index(sample()));
  const bytes = toXlsx(all);
  assert.deepEqual(bytes, toXlsx(all));
  const files = filesIn(bytes);
  for (const part of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
  ])
    assert.ok(files.has(part), part);
  const sheet = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
  assert.match(sheet, /<pane ySplit="1"[^>]*state="frozen"/);
  assert.match(sheet, /<cols><col min="1" max="1" width="\d+" customWidth="1"\/>/);
  assert.match(sheet, /<c r="A1" s="1" t="inlineStr">/); // bold header
  assert.match(sheet, /<c r="H2"><v>\d+<\/v><\/c>/); // port count is a number
});

test('text that is hard for XML, and a long number, are in a workbook as they are', () => {
  const hard = table(
    'Hard',
    ['A', 'B'],
    [
      ['<b>&amp;</b> "quoted" \'single\'', 'line one\nline two\ttabbed'],
      ['carriage\r\nreturn', 'bell\u0007 and escape\u001b'],
      ['literal _x0041_ stays', '  leading and trailing  '],
      ['emoji 🖧 ünïcode', '=SUM(A1:A2)'],
      ['000123', '1e5'],
      ['123456789012345', 123456789012345],
    ],
  );
  assert.deepEqual(sheetsIn(toXlsx([hard])), [asRead(hard)]);
});

test('sheet names are made acceptable to Excel', () => {
  assert.deepEqual(sheetNames(['Ports [A/B]: *all*?', 'x'.repeat(40), '', "'quoted'"]), [
    'Ports  A B    all',
    'x'.repeat(31),
    'Sheet',
    'quoted',
  ]);
  const twins = sheetNames(['Devices', 'devices', 'y'.repeat(31), 'y'.repeat(31)]);
  assert.deepEqual(twins, ['Devices', 'devices (2)', 'y'.repeat(31), `${'y'.repeat(27)} (2)`]);
});

test('a sheet name with markup is escaped, and no tables still gives a workbook', () => {
  const [sheet] = sheetsIn(toXlsx([table('R&D <lab>', ['A'], [['x']])]));
  assert.equal(sheet.name, 'R&D <lab>');
  assert.deepEqual(sheetsIn(toXlsx([])), [{ name: 'Sheet1', rows: [] }]);
});
