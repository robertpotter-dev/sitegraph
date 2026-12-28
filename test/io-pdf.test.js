/** The map as a PDF: a file that any reader can open, with everything that is on the map. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { index } from '../src/core/graph.js';
import { toPdf } from '../src/io/pdf.js';
import { drawing } from '../src/ui/views/map.js';
import { campus, sample } from './helpers.js';

const pdfOf = (doc) => {
  const { name, address } = doc.meta.site;
  return toPdf({ title: name, note: address, ...drawing(index(doc)) });
};

/** All the text on the page. */
const wordsIn = (pdf) =>
  [...pdf.matchAll(/<([0-9a-f]*)> Tj/g)].map(([, codes]) =>
    new TextDecoder('windows-1252').decode(Buffer.from(codes, 'hex')),
  );

test('a PDF says rightly where each part of it is, or readers have to repair it', () => {
  for (const doc of [sample(), campus()]) {
    const pdf = pdfOf(doc);
    assert.ok(pdf.startsWith('%PDF-1.4\n'));
    assert.ok(/^[\n\x20-\x7e]*$/.test(pdf), 'a letter is a byte');
    const table = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(pdf)[1]);
    const [, count, rows] = /^xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(pdf.slice(table));
    const entries = rows.match(/[^\n]*\n/g);
    assert.equal(entries.length, Number(count));
    assert.ok(entries.every((entry) => entry.length === 20));
    entries.slice(1).forEach((entry, i) => {
      assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, parseInt(entry, 10)), `object ${i + 1}`);
    });
    const [, length, content] = /\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/.exec(pdf);
    assert.equal(content.length, Number(length));
    const orders = content.replace(/<[0-9a-f]*>/g, '<>');
    assert.equal(/.*(NaN|undefined|null|\de[-+]?\d).*/.exec(orders)?.[0], undefined);
  }
});

test('every device is in the PDF by its name, under the name of the site', () => {
  const doc = campus();
  doc.meta.site.address = '1 Example Road';
  const words = wordsIn(pdfOf(doc));
  assert.deepEqual(words.slice(0, 2), [doc.meta.site.name, '1 Example Road']);
  for (const { type, name } of doc.nodes)
    if (type === 'device') assert.ok(words.includes(name), name);
  assert.ok(words.includes('SWITCH · 2/2'), words.filter((one) => /SWITCH/.test(one)).join());
});

test('the same site always gives the same PDF', () => {
  assert.ok(pdfOf(sample()) === pdfOf(sample()));
});

test('what the fonts of a PDF do not have is written as near to it as they can', () => {
  const words = (text) => wordsIn(toPdf({ title: text, width: 100, height: 100, shapes: [] }))[0];
  assert.equal(words('Café “Größe” – 5 €'), 'Café “Größe” – 5 €');
  assert.equal(words('Cafe\u0301'), 'Café'); // an accent of its own, as a Mac writes file names
  assert.equal(words('Dvořák (Łódź)'), 'Dvorák (?ódz)');
  assert.equal(words('倉庫 📦'), '?? ?');
  assert.equal(words('a (b) \\ <c>'), 'a (b) \\ <c>');
  const pdf = toPdf({ title: '倉庫', width: 100, height: 100, shapes: [] });
  assert.match(pdf, /\/Title <feff5009 ?5eab>/, 'the title has every letter there is');
});

test('a page is never larger than a reader can open', () => {
  const sizeOf = (width, height) =>
    /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/
      .exec(toPdf({ title: 'Site', width, height, shapes: [] }))
      .slice(1)
      .map(Number);
  assert.deepEqual(sizeOf(1000, 436), [750, 375]);
  const [width, height] = sizeOf(60000, 1000);
  assert.equal(width, 14400);
  assert.ok(height > 200);
});
