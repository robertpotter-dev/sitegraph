/**
 * The store: one open site document, and the only code that changes it.
 *
 * Every change is a transaction. commit() applies a plan's operations, stamps history
 * on the records it touched, validates the whole document and, if any hard rule is
 * broken, puts everything back and reports why. The document in memory is therefore
 * always valid. Undo and redo replay the inverse operations a transaction produced.
 *
 * The store knows nothing about the screen or about files. Listeners are told after
 * the change is complete, so a listener that fails cannot leave the document half-changed.
 */

import { index } from '../core/graph.js';
import { applyAll, touchedBy } from '../core/ops.js';
import { HISTORY_CAP, LOG_CAP } from '../core/schema.js';
import { validate } from '../core/validate.js';

/** How many changes back Undo goes. */
export const UNDO_LIMIT = 200;

export function createStore() {
  let doc = null;
  let idx = null;
  // Every state the document passes through has a number, never used twice. "Unsaved"
  // means the current state is not the one its file holds, so undoing back to the saved
  // state is clean again.
  let revision = 0;
  let savedRevision = 0;
  let lastRevision = 0;
  let fileKept = true; // false once the file was changed elsewhere, or is gone
  let undoStack = [];
  let redoStack = [];
  const listeners = new Set();

  function changed() {
    idx = doc ? index(doc) : null;
    tell();
  }

  function tell() {
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        console.error(error); // a broken view must not undo a committed change
      }
    }
  }

  /** History stamps for every record a transaction touched that still exists. */
  function stampOps(ops, summary, addedIds) {
    const ts = new Date().toISOString();
    const stamps = [];
    for (const id of touchedBy(ops)) {
      const node = doc.nodes.find((candidate) => candidate.id === id);
      if (!node || addedIds.has(id)) continue;
      stamps.push({
        op: 'replaceNode',
        node: {
          ...node,
          updatedAt: ts,
          history: [...node.history, { ts, summary }].slice(-HISTORY_CAP),
        },
      });
    }
    return stamps;
  }

  return Object.freeze({
    get doc() {
      return doc;
    },
    get idx() {
      return idx;
    },
    /** Whether what is on screen is in no file, so that closing it would lose something. */
    get dirty() {
      return revision !== savedRevision || !fileKept;
    },
    /** Whether that is because of changes made here, since the site was opened or last saved. */
    get edited() {
      return revision !== savedRevision;
    },
    /** The number of the state the document is in now. */
    get revision() {
      return revision;
    },
    get undoLabel() {
      return undoStack.at(-1)?.summary ?? null;
    },
    get redoLabel() {
      return redoStack.at(-1)?.summary ?? null;
    },
    /** Changes made this session, newest first. */
    get session() {
      return undoStack.map((entry) => entry.summary).reverse();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Replace the open document. The caller has already validated it. */
    open(nextDoc, { saved = true } = {}) {
      doc = nextDoc;
      undoStack = [];
      redoStack = [];
      revision = ++lastRevision;
      savedRevision = saved ? revision : -1;
      fileKept = true;
      changed();
    },

    close() {
      doc = null;
      undoStack = [];
      redoStack = [];
      savedRevision = revision;
      fileKept = true;
      changed();
    },

    /**
     * Note which state the site's file holds. That need not be the current one: people
     * carry on working while a file is being written.
     * @param {number} [state]  what `revision` was when the text for the file was made; left
     *   out, the file holds what it did before
     */
    markSaved(state = savedRevision) {
      savedRevision = state;
      fileKept = true;
      tell();
    },

    /** Note that the site's file holds no state of this document: it was changed or is gone. */
    markUnsaved() {
      fileKept = false;
      tell();
    },

    /**
     * Apply a plan as one transaction.
     * @param {import('../core/plans.js').Plan} plan
     * @returns {{ok: true} | {ok: false, issues: import('../core/validate.js').Issue[]}}
     */
    commit(plan) {
      if (!plan.ops.length) return { ok: true };
      const added = new Set(plan.ops.filter((op) => op.op === 'addNode').map((op) => op.node.id));
      let inverse;
      try {
        inverse = applyAll(doc, plan.ops);
        inverse = [...applyAll(doc, stampOps(plan.ops, plan.summary, added)), ...inverse];
        if (plan.log) {
          const entry = { ts: new Date().toISOString(), summary: plan.summary };
          const log = [...doc.meta.log, entry].slice(-LOG_CAP);
          inverse = [...applyAll(doc, [{ op: 'setLog', log }]), ...inverse];
        }
      } catch (error) {
        if (inverse) applyAll(doc, inverse);
        return { ok: false, issues: [{ code: 'plan.failed', message: error.message }] };
      }
      const issues = validate(doc);
      if (issues.length) {
        applyAll(doc, inverse);
        return { ok: false, issues };
      }
      const entry = { summary: plan.summary, inverse, from: revision, to: ++lastRevision };
      undoStack.push(entry);
      if (undoStack.length > UNDO_LIMIT) undoStack.shift();
      redoStack = [];
      revision = entry.to;
      changed();
      return { ok: true };
    },

    undo() {
      const entry = undoStack.pop();
      if (!entry) return null;
      redoStack.push({ ...entry, inverse: applyAll(doc, entry.inverse) });
      revision = entry.from;
      changed();
      return entry.summary;
    },

    redo() {
      const entry = redoStack.pop();
      if (!entry) return null;
      undoStack.push({ ...entry, inverse: applyAll(doc, entry.inverse) });
      revision = entry.to;
      changed();
      return entry.summary;
    },
  });
}
