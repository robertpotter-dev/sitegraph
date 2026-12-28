import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toCsv } from '../src/io/csv.js';

const table = (labels, rows) => ({
  name: 'Test',
  columns: labels.map((label, i) => ({ key: `c${i}`, label })),
  rows: rows.map((cells) => Object.fromEntries(cells.map((cell, i) => [`c${i}`, cell]))),
});

test('toCsv quotes only when needed and ends lines with CRLF', () => {
  const rows = [
    ['Front desk', 'plain'],
    ['a,b', 'say "hi"'],
    ['Line\nbreak', 'CR\r\nLF'],
    ['  padded  ', ''],
    ['ünïcode ✓', undefined],
  ];
  assert.equal(
    toCsv(table(['Name', 'Note'], rows)),
    'Name,Note\r\n' +
      'Front desk,plain\r\n' +
      '"a,b","say ""hi"""\r\n' +
      '"Line\nbreak","CR\r\nLF"\r\n' +
      '  padded  ,\r\n' +
      'ünïcode ✓,\r\n',
  );
});

test('text that a spreadsheet would take for a formula is made safe, and numbers are left alone', () => {
  const rows = [
    ['=1+1', '+44 20', '-5', '@cmd', '\tTab', '\rreturn'],
    [-5, 12, 0, 1.5, NaN, 'ok=fine'],
  ];
  assert.equal(
    toCsv(table(['=A', 'B', 'C', 'D', 'E', 'F'], rows)),
    `'=A,B,C,D,E,F\r\n'=1+1,'+44 20,'-5,'@cmd,'\tTab,"'\rreturn"\r\n-5,12,0,1.5,,ok=fine\r\n`,
  );
});
