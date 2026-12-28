/**
 * Dialogs, built on the browser's own <dialog>: it traps focus, closes on Escape and
 * returns focus to whatever opened it, so none of that is reimplemented here. Only when the
 * page was drawn again in the meantime is what opened it looked up, because it is another
 * element by then.
 */

import { focusOn, spotOf } from './focus.js';
import { html, mount } from './html.js';
import { asTyped, mid, plural } from './parts.js';
import { shortlist } from './views/search.js';

/**
 * Close a dialog on a click beside it. A press that starts in a field and ends out there,
 * as when selecting text, is not one, though the browser reports it as a click on the
 * dialog. So the press and the release both have to land outside the panel.
 * @param {HTMLDialogElement} dialog
 * @param {() => boolean} [isTouched]  whether something was changed in it, which a stray click
 *   must not lose
 */
export function closeOnBackdrop(dialog, isTouched = () => false) {
  const beside = ({ target, clientX, clientY }) => {
    if (target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return clientX < left || clientX > right || clientY < top || clientY > bottom;
  };
  let pressedBeside = false;
  dialog.addEventListener('pointerdown', (event) => (pressedBeside = beside(event)));
  dialog.addEventListener('click', (event) => {
    if (pressedBeside && beside(event) && !isTouched()) dialog.close();
  });
}

/**
 * An empty panel. It closes on Escape, or on a click beside it while nothing in it was changed,
 * and is gone once closed.
 */
function newDialog(className) {
  const dialog = document.createElement('dialog');
  const opener = spotOf(document.activeElement);
  dialog.className = className;
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (!spotOf(document.activeElement)) focusOn(opener);
  });
  closeOnBackdrop(dialog, () => Boolean(forms.get(dialog)?.touched()));
  return dialog;
}

/**
 * Open a panel. With a keyboard the first field is ready to type in. On a touch screen
 * that would bring the keyboard up over the panel before anyone has read it, so the panel
 * itself takes the focus and the keyboard waits for a tap. Returns whether to focus a field.
 */
function show(dialog) {
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch) {
    dialog.tabIndex = -1;
    dialog.setAttribute('autofocus', '');
  }
  dialog.showModal();
  if (touch) dialog.focus({ preventScroll: true });
  return !touch;
}

/**
 * Where the keyboard starts in a form: in its first field, or else on the button that goes
 * ahead. When Undo cannot reverse that, it is on Cancel, so that pressing Return without
 * reading does no harm.
 */
export const startOf = (form, final = false) =>
  form.querySelector('.dialog-body :is(input:not([readonly]), select, textarea):enabled') ??
  form.querySelector(final ? '[data-close]' : '[type=submit]');

/** Whether two readings of a form differ. */
export function readingsDiffer(before, now) {
  const text = (data) => JSON.stringify([...data].map(([name, value]) => [name, String(value)]));
  return text(before) !== text(now);
}

/**
 * The forms on screen, each with a way to say something in it and to tell whether it was
 * touched. A closed one can stay here for a moment, until the browser says it has closed.
 * @type {Map<HTMLDialogElement, {say: (messages: string[]) => void, touched: () => boolean}>}
 */
const forms = new Map();
let opened = 0; // how many there have been
const openForms = () => [...forms].filter(([dialog]) => dialog.open).map(([, form]) => form);

/** Whether a form is open that holds something nobody has confirmed yet. */
export const holdsTyping = () => openForms().some((form) => form.touched());

/**
 * Say something in the form that lies over the page, where a message on the page itself
 * would be behind it. Returns false when no form is open.
 */
export function sayInForm(message) {
  const top = openForms().at(-1);
  top?.say([message]);
  return Boolean(top);
}

/**
 * Open a form dialog.
 *
 * Most of them do something, and `submit` says what. One without it shows what is there: as long
 * as nothing in it is changed there is nothing to call off either, so all it has is Close. After
 * a change that button is Done, with Cancel before it.
 * @param {object} options
 * @param {string} options.title
 * @param {import('./html.js').html} options.body   markup for the inside of the form
 * @param {string} [options.submit]                 label of the button that does it
 * @param {boolean} [options.danger]                style that button as destructive
 * @param {boolean} [options.final]                 true when Undo cannot reverse it
 * @param {{label: string, run: () => void, danger?: boolean}} [options.other]  something else to
 *   do about it, and whether that loses something
 * @param {(form: HTMLFormElement, drawn: FormData) => (string[]|void|Promise<string[]|void>)} [options.onSubmit]
 *   `drawn` is what the form held before anyone touched it. Return messages to keep the
 *   dialog open and show them; return nothing to close
 * @param {(form: HTMLFormElement) => void} [options.onReady]
 * @param {(form: HTMLFormElement) => HTMLElement|undefined} [options.start]  the control that the
 *   form is opened for, when that is not the first one
 */
export function openDialog({
  title,
  body,
  submit,
  danger = false,
  final = false,
  other,
  onSubmit,
  onReady,
  start,
}) {
  const dialog = newDialog('dialog');
  const titleId = `dialog-title-${++opened}`; // one can lie on top of another
  dialog.setAttribute('aria-labelledby', titleId);
  mount(
    dialog,
    html`<form novalidate>
      <header><h2 id="${titleId}">${title}</h2></header>
      <div class="dialog-body">${body}</div>
      <ul class="dialog-errors" role="alert" hidden></ul>
      <footer>
        ${other ? html`<button type="button" class="btn ${other.danger ? 'btn-quiet-danger' : 'btn-quiet'}" data-other>${other.label}</button>` : ''}
        <button type="button" class="btn" data-close>Cancel</button>
        <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">
          ${submit}
        </button>
      </footer>
    </form>`,
  );
  const form = dialog.querySelector('form');
  const errors = dialog.querySelector('.dialog-errors');
  const close = () => dialog.close();
  const say = (messages) => {
    mount(errors, html`${messages.slice(0, 8).map((message) => html`<li>${message}</li>`)}`);
    errors.hidden = false;
  };
  const cancel = /** @type {HTMLButtonElement} */ (form.querySelector('[data-close]'));
  const goOn = /** @type {HTMLButtonElement} */ (form.querySelector('[type=submit]'));
  cancel.addEventListener('click', close);
  form.querySelector('[data-other]')?.addEventListener('click', () => {
    close();
    other.run();
  });
  const touched = () =>
    readingsDiffer(drawn, new FormData(form)) ||
    [...form.elements].some((control) => 'validity' in control && control.validity.badInput);
  const nameButtons = () => {
    const isTouched = touched();
    const name = isTouched ? 'Done' : 'Close';
    // A tap on Done also ends the typing, and the form hears of that before it hears of the tap.
    // Safari forgets a tap when what is under the finger is written anew in between.
    if (goOn.textContent === name) return;
    cancel.hidden = !isTouched;
    goOn.classList.toggle('btn-primary', isTouched);
    goOn.textContent = name;
  };
  let working = false; // so that pressing twice does not do it twice
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!submit && !touched()) return close();
    if (working || !form.reportValidity()) return;
    working = true;
    let messages;
    try {
      messages = await onSubmit(form, drawn);
    } catch (error) {
      messages = [error.message];
    }
    working = false;
    if (messages?.length) say(messages);
    else close();
  });
  document.body.append(dialog);
  const typing = show(dialog);
  onReady?.(form);
  const drawn = new FormData(form);
  forms.set(dialog, { say, touched });
  if (!submit) {
    nameButtons();
    for (const type of ['input', 'change']) form.addEventListener(type, nameButtons);
  }
  dialog.addEventListener('close', () => forms.delete(dialog));
  const first = start?.(form);
  if (typing) (first ?? startOf(form, final)).focus();
  else first?.scrollIntoView({ block: 'center' });
  return dialog;
}

/** Show a list of problems with a file or an action. */
export function showIssues(title, intro, issues) {
  openDialog({
    title,
    body: html`<p>${intro}</p>
      <ul class="issue-list">
        ${issues.slice(0, 50).map((issue) => html`<li>${issue.message}</li>`)}
      </ul>
      ${issues.length > 50 ? html`<p class="muted">And ${issues.length - 50} more.</p>` : ''}`,
  });
}

/**
 * The command palette: type to find any record or action, Enter to go.
 * @param {import('../core/graph.js').Index|null} idx
 * @param {{label: string, hint?: string, run: () => void}[]} commands
 * @param {object} open
 * @param {(href: string) => void} open.go           go to the page of a record
 * @param {(query: string) => void} open.showAll  open the search page, for when there is more
 */
export function openPalette(idx, commands, { go, showAll }) {
  const dialog = newDialog('dialog palette');
  dialog.setAttribute('aria-label', 'Search');
  mount(
    dialog,
    html`<input
        type="search"
        placeholder="Search records, or type a command"
        aria-label="Search"
        ${asTyped}
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
      />
      <ul id="palette-list" role="listbox"></ul>`,
  );
  const input = dialog.querySelector('input');
  const list = dialog.querySelector('ul');
  let results = [];
  let active = 0;

  function search() {
    const query = input.value;
    const { results: found, total, shown } = shortlist(idx, commands, query);
    results = found;
    if (total > shown)
      results.push({
        label: `Show all ${plural(total, 'match', 'matches')}`,
        hint: 'Search',
        run: () => showAll(query),
      });
    active = 0;
    draw();
  }

  function draw() {
    mount(
      list,
      results.length
        ? html`${results.map(
            (result, i) =>
              html`<li
                role="option"
                id="palette-${i}"
                aria-selected="${i === active ? 'true' : 'false'}"
                data-index="${i}"
              >
                ${mid(result.label)}<span class="muted">${result.hint}</span>
              </li>`,
          )}`
        : html`<li class="muted">Nothing matches.</li>`,
    );
    input.setAttribute('aria-activedescendant', `palette-${active}`);
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }

  const choose = (i) => {
    const result = results[i];
    if (!result) return;
    dialog.close();
    if (result.href) go(result.href);
    else result.run();
  };
  input.addEventListener('input', search);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = (active + step + results.length) % Math.max(results.length, 1);
      draw();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Escape') {
      // Otherwise the first Escape only clears the search box.
      event.preventDefault();
      dialog.close();
    }
  });
  list.addEventListener('click', (event) => {
    const item = event.target.closest('[data-index]');
    if (item) choose(Number(item.dataset.index));
  });
  document.body.append(dialog);
  show(dialog);
  search();
}

let toastTimer;
/** A short confirmation at the bottom of the screen, announced to screen readers. */
export function toast(message, { error = false } = {}) {
  let region = document.getElementById('toast');
  if (!region) {
    region = Object.assign(document.createElement('div'), { id: 'toast' });
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  region.textContent = message;
  region.className = error ? 'toast toast-error show' : 'toast show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => region.classList.remove('show'), error ? 6000 : 2600);
}
