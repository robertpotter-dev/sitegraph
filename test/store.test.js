import assert from 'node:assert/strict';
import { test } from 'node:test';

import { writeDocument } from '../src/core/document.js';
import { edgeKey } from '../src/core/graph.js';
import * as plans from '../src/core/plans.js';
import { createStore } from '../src/store/store.js';
import { sample } from './helpers.js';

const opened = () => {
  const store = createStore();
  store.open(sample(), { saved: true });
  return store;
};
const named = (store, name) => store.doc.nodes.find((node) => node.name === name);

test('a commit changes the site, marks it unsaved, and tells listeners once', () => {
  const store = opened();
  let calls = 0;
  store.subscribe(() => calls++);
  const sw = named(store, 'Core Switch');
  const result = store.commit(plans.updateRecord(store.idx, sw.id, { name: 'Core A', attrs: {} }));
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 1);
  assert.equal(store.dirty, true);
  assert.equal(named(store, 'Core A').history.at(-1).summary, store.undoLabel);
});

test('a commit that would break a rule is rolled back and explained', () => {
  const store = opened();
  const before = writeDocument(store.doc);
  const ip = store.doc.nodes.find((node) => node.type === 'ip_address');
  const sw = named(store, 'Core Switch');
  const { from, type, to } = store.doc.edges.find(
    (edge) => edge.type === 'connected_to' && edge.attrs,
  );
  const impostor = { ...sw, name: 'Impostor', attrs: { role: 'other', ipAssignment: 'static' } };
  /** @type {Record<string, import('../src/core/ops.js').Op[]>} */
  const refused = {
    'a value the rules forbid': [{ op: 'setNode', id: ip.id, name: '192.0.2.256' }],
    'a record that is already there': [{ op: 'addNode', node: impostor }],
    'a cable that is already there': [{ op: 'addEdge', edge: { from, type, to } }],
    'the same cable, named from its other end': [
      { op: 'addEdge', edge: { from: to, type, to: from } },
    ],
    'good changes followed by a bad one': [
      { op: 'setNode', id: sw.id, name: 'Renamed', attrs: { notes: 'gone again' } },
      { op: 'removeEdge', key: edgeKey({ from, type, to }) },
      { op: 'addNode', node: impostor },
    ],
  };
  for (const [what, ops] of Object.entries(refused)) {
    const result = store.commit({ summary: what, ops });
    assert.equal(result.ok, false, what);
    assert.ok('issues' in result && result.issues.length > 0, what);
    assert.equal(writeDocument(store.doc), before, `${what}: nothing is left behind`);
    assert.equal(store.dirty, false, what);
    assert.equal(store.undoLabel, null, what);
  }
});

test('undo and redo walk the session in both directions', () => {
  const store = opened();
  const start = writeDocument(store.doc);
  const sw = named(store, 'Core Switch');
  store.commit(plans.updateRecord(store.idx, sw.id, { name: 'One', attrs: {} }));
  store.commit(plans.removeRecord(store.idx, named(store, 'Main PoE Switch').id));
  const end = writeDocument(store.doc);
  store.undo();
  store.undo();
  assert.equal(writeDocument(store.doc), start);
  assert.equal(store.dirty, false, 'back at the saved state is not unsaved');
  store.redo();
  store.redo();
  assert.equal(writeDocument(store.doc), end);
  assert.equal(store.redoLabel, null);
});

test('one failing listener does not stop the others', () => {
  const store = opened();
  let reached = false;
  store.subscribe(() => {
    throw new Error('listener bug');
  });
  store.subscribe(() => (reached = true));
  const original = console.error;
  console.error = () => {};
  try {
    store.commit(
      plans.updateRecord(store.idx, named(store, 'Core Switch').id, { name: 'X', attrs: {} }),
    );
  } finally {
    console.error = original;
  }
  assert.ok(reached);
});
