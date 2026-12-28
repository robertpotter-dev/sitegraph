/**
 * The application: wires the store and workspace to the screen.
 *
 * Flow is one-directional. An action (a click, a submitted form, a key) asks the store
 * to commit a plan; the store tells its listeners; render() redraws the page from the
 * document. Views never change anything themselves, and nothing here reaches a network.
 */

import { html, mount } from './html.js';
import { routeOf, sectionOf, titleOf } from './sections.js';
import { shell } from './shell.js';
import { consequences } from './deleting.js';
import { holdsTyping, openDialog, openPalette, sayInForm, showIssues, toast } from './dialogs.js';
import { arrowTo, focusClicked, focusFirst, focusOn, spotOf, watchForKeys } from './focus.js';
import { asTyped, lower, recordHref } from './parts.js';
import { definitionForm, isUsed, readDefinition, undefiningForm } from './defining.js';
import {
  NEW,
  cableForm,
  chooseNew,
  comesAlong,
  connectForm,
  controlFor,
  freePorts,
  holderForm,
  newFieldControl,
  newPortName,
  portChoices,
  readCableForm,
  readRecordForm,
  readSiteForm,
  recordForm,
  siteForm,
  syncForm,
} from './forms.js';
import { createMapView } from './map-view.js';
import { createTrail, holdTop, positionOf, putBack, scroller } from './position.js';
import {
  arrivedQuestion,
  saveLabel,
  saveMessage,
  unsavedQuestion,
  watchOtherTabs,
} from './saving.js';
import { pressed, shortcut } from './shortcuts.js';
import { arriveAt, closeSearch, freshView, portShown } from './state.js';
import { chosenColumns, keepList, nextSort, readLists, ticksAround } from './table.js';
import { underKeyboard } from './touch-keyboard.js';
import { startPage } from './views/start.js';
import { overviewPage } from './views/overview.js';
import { cablingPage, devicesPage, networksPage, peoplePage } from './views/lists.js';
import { placesPage } from './views/places.js';
import { recordPage } from './views/record.js';
import { drawing, mapPage } from './views/map.js';
import { checksPage, historyPage } from './views/checks.js';
import { definitionsPage } from './views/definitions.js';
import { exportPage } from './views/export.js';
import { find, LISTS, scopeOf, searchPage } from './views/search.js';
import { createStore } from '../store/store.js';
import { createWorkspace, handOver, takeDropped } from '../store/workspace.js';
import { KINDS, define, definedIn, undefine } from '../core/definitions.js';
import { writeDocument } from '../core/document.js';
import { slug } from '../core/ids.js';
import * as plans from '../core/plans.js';
import { NODE_TYPES } from '../core/schema.js';
import { toCsv } from '../io/csv.js';
import { toCypher } from '../io/cypher.js';
import { toDigest } from '../io/digest.js';
import { toPdf } from '../io/pdf.js';
import { tables } from '../io/tables.js';
import { toXlsx } from '../io/xlsx.js';
import { zipStore } from '../io/zip.js';

const PAGES = {
  overview: overviewPage,
  devices: devicesPage,
  places: placesPage,
  networks: networksPage,
  cabling: cablingPage,
  people: peoplePage,
  map: mapPage,
  checks: checksPage,
  history: historyPage,
  export: exportPage,
  fields: definitionsPage,
};

const THEME_KEY = 'sitegraph-theme';

export function startApp(root) {
  const store = createStore();
  const workspace = createWorkspace(store, () => render());
  const ui = { ...freshView(), lists: readLists() };
  const canGlide = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = createMapView(root, ui, canGlide, () => look());
  let lastRoute = null; // the address of the page on screen; null when it has to be drawn anew
  let shown = null; // the site that was last on screen
  const trail = createTrail(entered());
  let before = null; // how the page that is about to be drawn was left
  let under = null; // how the page on screen was when a search was opened on it
  let isNarrowed = false; // whether that search decides what is on it now
  let isShared = false; // whether another tab has a site open, and may take the working copy

  const route = () => routeOf(location.hash);

  function render() {
    if (store.doc !== shown) leaveSite();
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const spot = spotOf(active);
    if (!store.doc) {
      mount(root, startPage(workspace));
      document.title = 'SiteGraph · Network documentation in one file you own';
      if (active) focusOn(spot);
      return;
    }
    const current = route();
    const found = ui.search?.query.trim() ? find(store.idx, ui.search.query) : null;
    const scope = ui.search ? scopeOf(ui.search, current.view) : null;
    // A list page narrows in place; every other page gives way to the grouped matches.
    const inPlace = found && LISTS.has(scope) && scope === current.view;
    const ctx = {
      store,
      workspace,
      isShared,
      idx: store.idx,
      ui,
      route: current,
      search: ui.search && { state: ui.search, found, scope },
      found: inPlace ? found : null,
    };
    const sameRoute = lastRoute === location.hash;
    const isSame = sameRoute && isNarrowed === Boolean(found);
    // What a search finds is read from its top. Once it is over, the page is as it was before.
    const position = isSame ? positionOf(root) : !sameRoute ? before : found ? null : under;
    const putInPlace = () => (position ? putBack(root, position) : showFromTop(current));
    isNarrowed = Boolean(found);
    const page =
      found && !inPlace
        ? searchPage(found, LISTS.has(scope) ? 'all' : scope)
        : current.view === 'record'
          ? recordPage(ctx, current.id)
          : PAGES[current.view](ctx);
    const searching = active?.id === 'site-search' && ui.search;
    if (searching && sameRoute) {
      renderAround(active, shell(ctx, page));
      if (found) scroller(root).scrollTop = 0;
      else putInPlace();
      return;
    }
    const tabs = root.querySelector('.tabrow');
    const tabsAt = tabs?.scrollLeft ?? 0;
    const menu = sameRoute && root.querySelector('.menu:popover-open');
    const menuAt = menu?.scrollTop;
    mount(root, shell(ctx, page));
    map.placeDots();
    putInPlace();
    // A menu opens where its button is, so that comes after the page is where it belongs.
    if (menu) {
      const same = document.getElementById(menu.id);
      same?.showPopover();
      if (same) same.scrollTop = menuAt;
    }
    showTab(tabsAt);
    // The same page has the keyboard where it was. A new one takes it, except from a search
    // that goes along to it.
    if (searching || (sameRoute && active)) focusOn(spot);
    else if (!sameRoute) focusOn(before ? before.spot : spotOf(onMap()));
    lastRoute = location.hash;
    before = null;
    document.title = [...pageName(current), store.doc.meta.site.name, 'SiteGraph'].join(' · ');
    requestAnimationFrame(look); // a form that this comes from is closed by then
  }

  /** Keep the row of tabs where it was, and bring the current tab into it. */
  function showTab(at) {
    const row = root.querySelector('.tabrow');
    const lit = /** @type {HTMLElement} */ (row?.querySelector('[aria-current]'));
    if (!row) return;
    row.scrollLeft = at;
    if (!lit) return;
    const left = lit.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft) row.scrollLeft = left - 16;
    else if (left + lit.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollLeft = left + lit.offsetWidth - row.clientWidth + 16;
  }

  // Someone who unfolds a phone, or turns it, goes on with what they were looking at.
  let backToIt = null;
  const look = () => (backToIt = map.hold() ?? holdTop(root));

  /** A page that someone comes to: the top of it, or the part that the address names. */
  function showFromTop(current) {
    scroller(root).scrollTop = 0;
    const start = root.querySelector('.map-frame')?.dataset.root;
    if (start) map.center(document.getElementById(start), { vertical: false });
    showNamed(current);
  }

  /** The device that is marked on the map, because the address names it. */
  const onMap = () => root.querySelector('.map [aria-current]');

  /** What the address names on its page: a kind of check, a device on the map, or a port. */
  function showNamed({ view, id }) {
    if (view === 'map') map.show(onMap());
    else if (view !== 'record') document.getElementById(`group-${id}`)?.scrollIntoView();
    else if (store.idx.byId.get(id)?.type === 'interface') showPort();
    // On an iPhone on its side, Safari can be busy placing a page that has just been opened. A
    // scroll at that moment leaves all of it moved over by the strip beside the camera.
    if (window.scrollX) window.scrollTo(0, window.scrollY);
  }

  /**
   * Bring the chosen port into view, and what is known of it. On a phone that opens over the
   * other ports, and must not hide this one. In a narrow window it is under all of them, and
   * the page moves when what the port is cabled to would be out of sight.
   */
  const showPort = (how = {}) => {
    const isOver = matchMedia('(width < 40rem)').matches;
    const show = (selector, by) =>
      root.querySelector(selector)?.scrollIntoView({ block: 'nearest', ...by });
    show('.port[aria-selected="true"]', isOver ? how : {});
    const end = root.querySelector('.port-facts > *');
    if (end && !isOver && end.getBoundingClientRect().bottom > innerHeight)
      show('.port-panel', how);
  };

  /** What a page is called in the browser's tabs and history. Overview goes by the site. */
  function pageName({ view, id }) {
    if (view === 'record') return [store.idx.byId.get(id)?.name ?? 'Not found'];
    return view === 'overview' ? [] : [titleOf(view)];
  }

  /** Another site is open, or none. What was typed or under way belonged to the one before it. */
  function leaveSite() {
    shown = store.doc;
    lastRoute = null;
    trail.clear();
    Object.assign(ui, freshView());
    for (const dialog of document.querySelectorAll('dialog[open]'))
      /** @type {HTMLDialogElement} */ (dialog).close();
  }

  /**
   * Redraw the page around the search field while someone is typing in it. Replacing the
   * field itself would lose the keys pressed during the redraw, and on a phone the keyboard.
   */
  function renderAround(field, markup) {
    const fresh = document.createElement('div');
    mount(fresh, markup);
    root.querySelector('.main').replaceWith(fresh.querySelector('.main'));
    const after = [];
    for (let node = fresh.querySelector('#site-search').nextSibling; node; node = node.nextSibling)
      after.push(node);
    while (field.nextSibling) field.nextSibling.remove();
    field.after(...after);
  }

  /** Show the page that the address asks for, from the top, even if it was there already. */
  function arrive() {
    arriveAt(ui, route(), before);
    lastRoute = null;
    render();
  }

  /** The number of the entry in the browser's history that is on screen. A new one gets one. */
  function entered() {
    if (history.state?.entry) return history.state.entry;
    const entry = Math.random();
    try {
      history.replaceState({ entry }, '');
    } catch {
      // Browsers take only so many of these in a short time. The page is shown all the same.
    }
    return entry;
  }

  /** The address has changed: a link was followed, or someone went back or on again. */
  function follow() {
    const position = positionOf(root);
    const spot = spotOf(root.contains(document.activeElement) ? document.activeElement : null);
    const left = position && {
      ...position,
      spot: spot?.typed ? null : spot, // on a phone, a field would bring up the keyboard
      search: ui.search && { ...ui.search },
      port: ui.port,
      under,
    };
    before = trail.follow(left, entered());
    under = before?.under ?? null;
    arrive();
  }

  const go = (hash) => {
    if (location.hash === hash) arrive();
    else location.hash = hash;
  };

  /** Search from the page on screen, or for something else when a search is open already. */
  function searchFor(search) {
    if (!ui.search) under = positionOf(root);
    ui.search = search;
    render();
  }

  /** Someone wants a list to look different: keep it that way, on the next visit as well. */
  function arrangeList(name, choice) {
    ui.lists[name] = choice;
    keepList(name, choice);
    render();
  }

  /** Commit a plan; say what happened. Returns messages when the document refused it. */
  function commit(plan, { quiet = false } = {}) {
    if (!plan.ops.length) {
      toast('Nothing changed');
      return null;
    }
    const result = store.commit(plan);
    if (!result.ok) return result.issues.map((issue) => issue.message);
    if (!quiet) toast(plan.summary);
    return null;
  }

  /** Run a plan-producing function and report anything that stops it. */
  function attempt(makePlan) {
    try {
      const messages = commit(makePlan());
      if (messages) toast(messages[0], { error: true });
      return !messages;
    } catch (error) {
      if (!(error instanceof plans.PlanError)) console.error(error);
      toast(error.message, { error: true });
      return false;
    }
  }

  /* ---------- opening and saving ---------- */

  /** Go on to another site, or to none, once the changes to this one are saved or given up. */
  function confirmDiscard(next) {
    if (!store.doc) return next();
    if (!store.dirty) return workspace.downloaded ? confirmArrived(next) : next();
    const { title, text, keep, lose } = unsavedQuestion(
      store.doc.meta.site.name,
      saveLabel(workspace.fileState),
    );
    openDialog({
      title,
      body: html`<p>${text}</p>`,
      submit: keep,
      other: { label: lose, run: next, danger: true },
      onSubmit: () => {
        // Saving can ask something itself, so it starts once this question is off the screen.
        setTimeout(async () => {
          await save();
          if (!store.dirty) confirmDiscard(next);
        });
      },
    });
  }

  /** Go on once someone has seen that the file they downloaded or shared is there. */
  function confirmArrived(next) {
    workspace.noteArrival(false); // until they say so
    const { title, text, keep } = arrivedQuestion(workspace.fileName, workspace.fileState);
    openDialog({
      title,
      body: html`<p>${text}</p>`,
      submit: keep,
      final: true,
      onSubmit: () => {
        workspace.noteArrival(true);
        setTimeout(next); // it can ask something itself
      },
    });
  }

  /** Open a site file and show it, or say why not. `opening` ends in null if they cancelled. */
  async function openWith(opening) {
    let result;
    try {
      result = await opening;
    } catch (error) {
      // The browser shows its files only in answer to a click, and saving first can use that up.
      if (error.name === 'SecurityError') return askWhatToOpen();
      return toast(`Could not open the file: ${error.message}`, { error: true });
    }
    if (!result) return;
    if (!('issues' in result)) go('#/');
    sayOpened(result);
  }

  function askWhatToOpen() {
    openDialog({
      title: 'Open a site file',
      body: html`<p>Now choose the file to open.</p>`,
      submit: 'Choose a file',
      onSubmit: () => {
        openWith(workspace.openFile());
      },
    });
  }

  /** Say how opening a file went. */
  function sayOpened(result) {
    if ('issues' in result)
      return showIssues(
        `${result.name} is not a valid site file`,
        'Nothing was opened. This is what is wrong with the file:',
        result.issues,
      );
    toast(`Opened ${result.name}`);
  }

  /** Save, and say how it went. */
  async function save() {
    const site = store.doc;
    let result;
    try {
      result = await workspace.save();
    } catch (error) {
      return toast(`Could not save: ${error.message}`, { error: true });
    }
    const here = store.doc === site; // a slow save can end after another site was opened
    if (here && result.outcome === 'changed') return askAboutFile(result);
    if (here && result.outcome === 'refused') return offerCopy(result);
    if (result.outcome === 'cancelled') return;
    const { saved, text } = saveMessage(result, { unsaved: here && store.dirty });
    toast(text, { error: !saved });
  }

  /**
   * Save as the answer to a question. When it does not work out the question stays open,
   * and says why: a message on the page would be behind it.
   * @returns {Promise<string[]|void>}
   */
  async function saveFromDialog(options) {
    let result;
    try {
      result = await workspace.save(options);
    } catch (error) {
      return [`Could not save: ${error.message}`];
    }
    const { saved, text } = saveMessage(result, { unsaved: store.dirty, asking: true });
    if (!saved) return [text];
    toast(text);
  }

  /** Compare the site with its file. The browser may first ask for permission, on a click. */
  async function checkFile({ ask = false } = {}) {
    let result;
    try {
      result = await workspace.checkFile({ ask });
    } catch (error) {
      if (ask) toast(`Could not read ${workspace.fileName}: ${error.message}`, { error: true });
      return;
    }
    const { outcome, name } = result;
    if (outcome === 'changed') askAboutFile(result);
    if (outcome === 'missing')
      toast(`${name} is not where it was. Save to write it again.`, { error: true });
    if (ask && outcome === 'same') toast(`${name} has not been changed elsewhere.`);
    if (ask && outcome === 'unchecked')
      toast(`${name} was not checked, because the browser was not given access to it.`);
  }

  let asking = null; // the open question about the file, so that a second ⌘S does not ask twice

  /**
   * The site's file holds something this page did not put there. Nothing is overwritten or
   * thrown away until the person has said what to keep. The first choice loses nothing.
   */
  function askAboutFile({ name, edited }) {
    if (asking?.open) return;
    const copy = {
      value: 'copy',
      label: 'Keep both: save mine as a copy',
      effect: `Your version goes to a new file, and is saved there from now on. ${name} stays as it is.`,
    };
    const open = {
      value: 'open',
      label: `Open ${name} as it is now`,
      effect: edited
        ? 'Anything you changed here since it was last saved is lost.'
        : 'You have made no changes here since it was last saved.',
    };
    const replace = {
      value: 'replace',
      label: `Replace ${name} with mine`,
      effect: 'What was changed in the file is lost.',
    };
    asking = openDialog({
      title: `${name} was changed elsewhere`,
      submit: 'Continue',
      body: html`<p>
          Someone else may have saved it, or you did in another tab. It has not been overwritten.
        </p>
        <fieldset>
          <legend>What to keep</legend>
          ${(edited ? [copy, open, replace] : [open, copy, replace]).map(
            ({ value, label, effect }, i) =>
              html`<label class="choice">
                <input type="radio" name="keep" value="${value}" ${i === 0 ? 'checked' : ''} />
                <span>${label}<span class="hint">${effect}</span></span>
              </label>`,
          )}
        </fieldset>`,
      onSubmit: async (form) => {
        const keep = new FormData(form).get('keep');
        if (keep === 'open') return sayOpened(await workspace.reopen());
        return saveFromDialog(keep === 'copy' ? { asCopy: true } : { replace: true });
      },
    });
  }

  /** The browser was not allowed to write to the site's file: a copy needs no permission. */
  function offerCopy({ name }) {
    openDialog({
      title: `${name} was not saved`,
      submit: 'Save a copy',
      body: html`<p>
        The browser was not allowed to write to ${name}. To be asked again, cancel this and press
        Save. Or save your version as a copy: it is saved there from now on, and ${name} stays as it
        is.
      </p>`,
      onSubmit: () => saveFromDialog({ asCopy: true }),
    });
  }

  /** Remove a working copy that could not be opened, once they have said so. */
  function removeAside(copy) {
    openDialog({
      title: `Remove ${copy.name}?`,
      submit: 'Remove',
      danger: true,
      final: true,
      body: html`<p>
        This is the copy that was kept in this browser. Once removed it cannot be brought back, so
        download it first if you are not sure. A file on your disk is not touched.
      </p>`,
      onSubmit: async () => {
        await workspace.discardAside(copy);
        render();
      },
    });
  }

  /* ---------- records ---------- */

  /** Keep an open form in step with what is chosen in it, from the start. */
  function keepInStep(form) {
    syncForm(form, store.doc);
    form.addEventListener('change', ({ target }) => {
      if (target.value === NEW) (target.dataset.kind ? addChoice : addInForm)(target);
      else syncForm(form, store.doc, target);
    });
  }

  /* ---------- fields, roles and kinds of location ---------- */

  /**
   * Add a definition, or change the one with this id.
   * @param {import('../core/definitions.js').Kind} kind
   * @param {string|null} id
   * @param {object} [from]  the form it is needed for, which this one lies on top of
   * @param {string} [from.type]              the type of record in that form
   * @param {(id: string) => void} [from.use]  what to do there with a new one
   */
  function editDefinition(kind, id, { type, use } = {}) {
    let made = null;
    const dialog = openDialog({
      title:
        id === null ? `Add ${KINDS[kind].label}` : `Edit ${definedIn(store.doc, kind)[id].label}`,
      submit: id === null ? 'Add' : undefined,
      other:
        id === null
          ? undefined
          : { label: 'Delete', run: () => deleteDefinition(kind, id), danger: true },
      body: definitionForm(store.doc, kind, id, type),
      onReady: keepInStep,
      onSubmit: (form, drawn) => {
        const input = readDefinition(new FormData(form), kind, id === null ? undefined : drawn);
        const plan = define(store.idx, kind, id, input);
        const messages = commit(plan, { quiet: Boolean(use) });
        if (messages) return messages;
        made = plan.id;
      },
    });
    if (use) dialog.addEventListener('close', () => made && use(made));
  }

  function deleteDefinition(kind, id) {
    const { doc } = store;
    const remove = (instead) => commit(undefine(store.idx, kind, id, instead));
    if (!isUsed(doc, kind, id)) return remove();
    openDialog({
      title: `Delete ${definedIn(doc, kind)[id].label}?`,
      submit: 'Delete',
      danger: true,
      body: undefiningForm(doc, kind, id),
      onSubmit: (form) => remove(form.elements['def.instead']?.value),
    });
  }

  /** "New role…" was chosen in a list: ask what it is, and choose it once it is there. */
  function addChoice(list) {
    const { kind, chosen } = list.dataset;
    list.value = chosen;
    editDefinition(kind, null, {
      use: (id) => {
        list.add(new Option(definedIn(store.doc, kind)[id].label, id), list.length - 1);
        list.value = id;
        list.dispatchEvent(new Event('change', { bubbles: true }));
      },
    });
  }

  /** Add a field from the form of a record, and go on with filling it in. */
  function addField(type) {
    const group = document.querySelector('dialog[open] fieldset:has([data-action="add-field"])');
    editDefinition('fields', null, {
      type,
      use: (id) => {
        const holder = document.createElement('div');
        mount(holder, html`${newFieldControl(store.doc, type, id)}`);
        const field = holder.firstElementChild;
        if (!field) return; // it is for other records
        group.append(field);
        const control = /** @type {HTMLElement} */ (field.querySelector('input, select, textarea'));
        control.dispatchEvent(new Event('change', { bubbles: true }));
        control.focus();
      },
    });
  }

  /** "New location…" was chosen in a list, or another record: ask for it, and choose it there. */
  function addInForm(list) {
    const { adds, chosen } = list.dataset;
    list.value = chosen;
    addRecord({ type: adds }, (node) => {
      chooseNew(list, node);
      list.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  /**
   * Ask for a new record, and go to its page.
   * @param {object} data
   * @param {string} data.type
   * @param {string} [data.device]   the owner of a new port
   * @param {string} [data.place]    what the form starts with, and so do the next two
   * @param {string} [data.role]
   * @param {string} [data.address]
   * @param {string} [data.stay]     given where someone goes on with the page they are on
   * @param {(node: object) => void} [use]  what to do with it in the form it is needed for
   */
  function addRecord({ type, device, place, role, address, stay }, use) {
    const spec = NODE_TYPES[type];
    let made = null;
    const dialog = openDialog({
      title: `Add ${lower(spec.label)}`,
      submit: 'Add',
      body: recordForm(store.idx, type, null),
      onReady: (form) => {
        for (const [field, value] of Object.entries({ place, role, address })) {
          const control = value && controlFor(form, field);
          if (control) control.value = value;
        }
        keepInStep(form);
      },
      onSubmit: (form) => {
        const input = readRecordForm(new FormData(form), store.doc, type);
        const plan = plans.createRecord(store.idx, { ...input, type, deviceId: device });
        const messages = commit(plan, { quiet: Boolean(use) });
        if (messages) return messages;
        made = store.idx.byId.get(plan.id);
        if (type !== 'interface' && !stay && !use) go(recordHref(plan.id));
      },
    });
    if (use) dialog.addEventListener('close', () => made && use(made));
  }

  /** Ask what is different about another device of the same kind, and add it. */
  function duplicateDevice(id) {
    const { idx } = store;
    const copy = plans.copyOf(idx, id);
    openDialog({
      title: `Duplicate ${idx.byId.get(id).name}`,
      submit: 'Add',
      body: html`<p class="hint">${comesAlong(copy.ports.length)}</p>
        ${recordForm(idx, copy.type, null, copy)}`,
      onReady: keepInStep,
      onSubmit: (form, drawn) => {
        const data = new FormData(form);
        const input = readRecordForm(data, idx.doc, copy.type, { node: copy, drawn });
        const attrs = { ...copy.attrs, ...input.attrs };
        const plan = plans.createRecord(store.idx, { ...copy, ...input, attrs });
        const messages = commit(plan);
        if (messages) return messages;
        go(recordHref(plan.id));
      },
    });
    // The name is only a proposal, so typing replaces it.
    const field = /** @type {HTMLInputElement} */ (document.activeElement);
    if (field.name === 'name') field.select();
  }

  function editRecord({ id, field }) {
    const node = store.idx.byId.get(id);
    if (!node) return;
    const idx = store.idx;
    openDialog({
      title: `Edit ${plans.called(idx, node)}`,
      body: recordForm(idx, node.type, node),
      start: (form) => controlFor(form, field),
      onReady: keepInStep,
      onSubmit: (form, drawn) => {
        const input = readRecordForm(new FormData(form), store.doc, node.type, { node, drawn });
        return commit(plans.updateRecord(store.idx, id, input));
      },
    });
  }

  function deleteRecord(id) {
    let plan;
    try {
      plan = plans.removeRecord(store.idx, id);
    } catch (error) {
      return toast(error.message, { error: true });
    }
    const node = store.idx.byId.get(id);
    const next =
      node.type === 'interface' ? recordHref(store.idx.ownerOf(id).id) : sectionOf(node.type).href;
    const finish = () => {
      const messages = commit(plan);
      if (messages) return messages;
      if (route().view === 'record' && !store.idx.byId.has(route().id)) go(next);
    };
    const also = consequences(store.doc, plan.impact);
    if (!also.length) return finish();
    const act = node.type === 'ip_address' ? 'Release' : 'Delete'; // as its button says
    openDialog({
      title: `${act} ${plans.called(store.idx, node)}?`,
      submit: act,
      danger: true,
      body: html`<ul class="issue-list">
          ${also.map((sentence) => html`<li>${sentence}</li>`)}
        </ul>
        <p class="hint">You can undo this.</p>`,
      onSubmit: finish,
    });
  }

  function editSite({ field }) {
    openDialog({
      title: 'Edit site',
      body: siteForm(store.doc),
      start: (form) => controlFor(form, field),
      onSubmit: (form, drawn) =>
        commit(plans.updateSite(store.idx, readSiteForm(new FormData(form), drawn))),
    });
  }

  /* ---------- ports and cables ---------- */

  /**
   * Connect a port, or a device by one of its free ports: with several, someone picks which.
   * Whatever has nothing plugged in yet can turn out to be on Wi-Fi, unless it is network gear.
   */
  function connect(id) {
    const { idx } = store;
    const node = idx.byId.get(id);
    const own = node.type === 'device' ? node : idx.ownerOf(id);
    const ports = node === own ? freePorts(idx, id) : [node];
    const isLoose = idx.role(own).class === 'endpoint' && idx.connectionOf(own) === 'unplugged';
    if (idx.ofType('device').length < 2)
      return toast('Add the device at the other end first, then connect the two.');
    const fillPorts = ({ elements: { device, port: far, newPort } }) => {
      if (!device.value) return;
      mount(far, portChoices(idx, device.value));
      newPort.defaultValue = newPortName(idx, device.value); // shown until someone types another
    };
    openDialog({
      title: `Connect ${own.name}${ports.length > 1 ? '' : ` ${ports[0].name}`}`,
      submit: 'Connect',
      other: isLoose
        ? { label: 'It is on Wi-Fi', run: () => attempt(() => plans.goWireless(idx, own.id)) }
        : undefined,
      body: connectForm(idx, own, ports),
      onReady: (form) => {
        form.elements.device.addEventListener('change', () => fillPorts(form));
        keepInStep(form);
      },
      onSubmit: (form) => {
        const data = new FormData(form);
        const far = data.get('port') || {
          deviceId: data.get('device'),
          name: data.get('newPort').trim(),
        };
        const near = data.get('own') ?? ports[0].id;
        return commit(plans.connect(idx, near, far, readCableForm(data, idx.doc)));
      },
    });
  }

  function editCable(portId) {
    const { idx } = store;
    const link = idx.linkOf(portId);
    if (!link) return;
    const cable = link.edge;
    openDialog({
      title: 'Edit cable',
      body: html`<fieldset>${cableForm(idx.doc, cable)}</fieldset>`,
      onSubmit: (form, drawn) => {
        const attrs = readCableForm(new FormData(form), idx.doc, { cable, drawn });
        return commit(plans.updateCable(idx, portId, attrs));
      },
    });
  }

  function addPorts(deviceId) {
    const { idx } = store;
    openDialog({
      title: 'Add ports',
      submit: 'Add',
      body: html`<fieldset>
        <div class="field">
          <label for="ports-count">How many</label>
          <input
            id="ports-count"
            name="count"
            type="number"
            class="mono"
            min="1"
            max="96"
            step="1"
            value="1"
          />
          <p class="hint">Numbered on from the highest existing port: p1, p2 and so on.</p>
        </div>
        <div class="field">
          <label for="ports-names">Or name them</label>
          <input
            id="ports-names"
            name="names"
            class="mono"
            placeholder="SFP1, SFP2, mgmt"
            ${asTyped}
          />
          <p class="hint">Comma separated. Leave empty to use the count.</p>
        </div>
      </fieldset>`,
      onSubmit: (form) => {
        const names = form.elements.names.value
          .split(',')
          .map((name) => name.trim())
          .filter(Boolean);
        const which = names.length ? { names } : { count: Number(form.elements.count.value) || 0 };
        return commit(plans.addPorts(idx, deviceId, which));
      },
    });
  }

  function assignAddress(form) {
    const field = form.elements.address;
    const address = field.value;
    let messages;
    try {
      const plan = plans.assignIp(store.idx, form.dataset.id, address);
      field.value = ''; // before the page is drawn again, which keeps what is typed
      messages = commit(plan);
    } catch (error) {
      messages = [error.message];
    }
    if (!messages) return;
    form.querySelector('.form-error').textContent = messages[0];
    field.value = address;
    field.focus();
  }

  /** Ask which device has an address that the site knows already. */
  function askHolder(address) {
    if (!store.idx.ofType('device').length)
      return toast('Add the device first, then assign this address to it.');
    openDialog({
      title: `Assign ${address}`,
      submit: 'Assign',
      body: holderForm(store.idx, address),
      onSubmit: (form) => commit(plans.assignIp(store.idx, form.elements.holder.value, address)),
    });
  }

  /* ---------- export ---------- */

  function exportAs(kind) {
    const idx = store.idx;
    const base = workspace.fileName.replace(/\.json$/i, '') || slug(store.doc.meta.site.name);
    if (kind === 'json')
      return handOver(`${base}.json`, writeDocument(store.doc), 'application/json');
    if (kind === 'xlsx')
      return handOver(
        `${base}.xlsx`,
        toXlsx(tables(idx)),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
    if (kind === 'csv')
      return handOver(
        `${base}-csv.zip`,
        zipStore(
          tables(idx).map((table) => ({ name: `${slug(table.name)}.csv`, data: toCsv(table) })),
        ),
        'application/zip',
      );
    if (kind === 'pdf') {
      if (!idx.ofType('device').length) return toast('The map is still empty. Add devices first.');
      const { name, address } = store.doc.meta.site;
      // Not said to be a PDF: an iPhone would open it in place of the app, and not ask.
      return handOver(`${base}-map.pdf`, toPdf({ title: name, note: address, ...drawing(idx) }));
    }
    // Nor is this said to be text: it would be called .cypher.txt there.
    if (kind === 'cypher') return handOver(`${base}.cypher`, toCypher(idx));
    if (kind === 'digest') return handOver(`${base}.md`, toDigest(idx), 'text/markdown');
  }

  /* ---------- actions ---------- */

  const actions = {
    skip: () => focusOn(null),
    'open-file': () => confirmDiscard(() => openWith(workspace.openFile())),
    'new-site': () =>
      confirmDiscard(() =>
        openDialog({
          title: 'New site',
          submit: 'Create',
          body: html`<fieldset>
            <div class="field">
              <label for="new-name">Site name</label>
              <input
                id="new-name"
                name="name"
                required
                placeholder="Main Street office"
                autocomplete="off"
              />
            </div>
          </fieldset>`,
          onSubmit: (form) => {
            workspace.newSite(form.elements.name.value.trim());
            go('#/');
          },
        }),
      ),
    'load-sample': async () => {
      const sample = await import('../sample/prairie-marsh-motors.json', {
        with: { type: 'json' },
      });
      // A copy, because what is imported here is shared with the next time it is opened.
      const name = 'prairie-marsh-motors.json';
      workspace.openDocument(structuredClone(sample.default), name, { saved: true });
      go('#/');
    },
    'close-site': () => confirmDiscard(() => workspace.close()),
    'aside-download': (data) => {
      const { name, text } = workspace.aside[Number(data.index)];
      return handOver(name, text, 'application/json');
    },
    'aside-remove': (data) => removeAside(workspace.aside[Number(data.index)]),
    save: () => save(),
    'check-file': () => checkFile({ ask: true }),
    undo: () => {
      const summary = store.undo();
      if (summary) toast(`Undid: ${summary}`);
    },
    redo: () => {
      const summary = store.redo();
      if (summary) toast(`Redid: ${summary}`);
    },
    sort: ({ list, key, down }) => {
      const choice = ui.lists[list];
      arrangeList(list, { ...choice, sort: nextSort(choice?.sort, key, down === 'yes') });
    },
    'list-reset': ({ list }) => arrangeList(list, {}),
    'show-all': () => {
      ui.filters = {};
      closeSearch(ui);
      render();
    },
    'toggle-theme': () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      try {
        // Back to what the system has, it goes along with that again.
        if (next === system) localStorage.removeItem(THEME_KEY);
        else localStorage.setItem(THEME_KEY, next);
      } catch {
        /* private browsing: the choice lasts for this visit */
      }
    },
    'toggle-rail': () => {
      ui.rail = !ui.rail;
      // On a phone the menu is part of the page, so it opens where the page is scrolled to.
      if (ui.rail) root.style.setProperty('--rail-top', `${document.scrollingElement.scrollTop}px`);
      render();
      // Opening moves focus into the menu; closing hands it back to the button that opened it.
      focusFirst([...root.querySelectorAll(ui.rail ? '.rail-close' : '[aria-controls="rail"]')]);
    },
    palette: () =>
      openPalette(store.idx, paletteCommands(), {
        go,
        showAll: (query) => {
          searchFor({ query, scope: 'all' });
          scroller(root).scrollTop = 0;
          focusOn(null);
        },
      }),
    'search-open': () => {
      searchFor({ query: ui.lastQuery, scope: null });
      const field = /** @type {HTMLInputElement} */ (document.getElementById('site-search'));
      field?.focus();
      field?.select();
    },
    'search-close': () => {
      closeSearch(ui);
      render();
      focusFirst([root.querySelector('.search-fab'), document.getElementById('main')]);
    },
    'search-clear': () => {
      searchFor({ query: '', scope: null });
      document.getElementById('site-search')?.focus();
    },
    'search-scope': (data) => {
      // A list shows its own matches on its own page; anything else is a group of results here.
      ui.search.scope = LISTS.has(data.scope) ? null : data.scope;
      scroller(root).scrollTop = 0;
      if (LISTS.has(data.scope)) go(`#/${data.scope}`);
      else render();
    },
    add: (data) => addRecord(data),
    edit: editRecord,
    duplicate: (data) => duplicateDevice(data.id),
    delete: (data) => deleteRecord(data.id),
    // At once, because the browser allows it only in answer to a click.
    copy: ({ text }) =>
      Promise.resolve(navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
        () => toast(`Copied ${text}`),
        () => toast('The browser would not copy it. Select the text instead.', { error: true }),
      ),
    'edit-site': editSite,
    define: ({ kind, id }) => editDefinition(kind, id ?? null),
    'add-field': ({ type }) => addField(type),
    'select-port': ({ id }) => {
      ui.port = portShown(store.idx, route().id, ui.port) === id ? null : id;
      render();
      showPort({ behavior: canGlide() ? 'smooth' : 'instant' });
    },
    connect: (data) => connect(data.id),
    unplug: (data) => attempt(() => plans.disconnect(store.idx, data.id)),
    'clear-other-mode': (data) => attempt(() => plans.clearOtherMode(store.idx, data.id)),
    'edit-cable': (data) => editCable(data.id),
    'add-ports': (data) => addPorts(data.id),
    assign: ({ address }) => askHolder(address),
    'map-zoom': ({ by }) => {
      if (Number(by)) map.zoom(Number(by));
      else map.fit(ui.mapZoom === 'fit' ? null : 'fit');
    },
    export: (data) => exportAs(data.kind),
  };

  function paletteCommands() {
    const run = (name, data) => () => perform(name, data);
    if (!store.doc)
      return [
        { label: 'Open a site file', run: run('open-file') },
        { label: 'Start a new site', run: run('new-site') },
        { label: 'Explore the sample site', run: run('load-sample') },
      ];
    return [
      ...['device', 'location', 'rack', 'prefix', 'circuit', 'person'].map((type) => ({
        label: `Add ${lower(NODE_TYPES[type].label)}`,
        run: run('add', { type }),
      })),
      // Whoever types "save" finds it, also where all it can do is download.
      {
        label: saveLabel(workspace.fileState) === 'Save' ? 'Save' : 'Save as a download',
        hint: pressed('S'),
        run: run('save'),
      },
      { label: 'Open a site file', run: run('open-file') },
      { label: 'Close this site', run: run('close-site') },
      { label: 'Open the map', hint: 'Go to', run: () => go('#/map') },
      { label: 'Open checks', hint: 'Go to', run: () => go('#/checks') },
      { label: 'Export', hint: 'Go to', run: () => go('#/export') },
      { label: 'Export the map as a PDF', run: run('export', { kind: 'pdf' }) },
      { label: 'Fields and roles', hint: 'Go to', run: () => go('#/fields') },
      { label: 'Switch between light and dark', run: run('toggle-theme') },
    ];
  }

  /** Do what was asked for. When that fails it is said on the screen, not only in the log. */
  function perform(name, data) {
    const failed = (error) => {
      console.error(error);
      toast(`That did not work: ${error.message}`, { error: true });
    };
    try {
      Promise.resolve(actions[name]?.(data)).catch(failed);
    } catch (error) {
      failed(error);
    }
  }

  /* ---------- events ---------- */

  document.addEventListener('click', (event) => focusClicked(event), true);
  watchForKeys();

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-action]');
    if (trigger && !trigger.disabled) {
      document.getElementById('add-menu')?.hidePopover?.();
      return perform(trigger.dataset.action, { ...trigger.dataset });
    }
    // A whole table row is a link to its record, unless the click was on something inside it.
    const row = event.target.closest('tr[data-href]');
    if (row && !event.target.closest('a, button, input, select') && !getSelection().toString())
      go(row.dataset.href);
    const link = event.target.closest('a[href^="#/"]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (ui.rail && link.closest('.rail')) {
      ui.rail = false;
      render();
    }
    // The browser does nothing with a link to the address it is at already. There can still be
    // something to do: the page may have given way to a search that found the record it shows.
    if (link.getAttribute('href') === location.hash) arrive();
  });

  document.addEventListener('submit', (event) => {
    const form = event.target.closest('[data-form]');
    if (!form) return;
    event.preventDefault();
    // Return keeps the search and puts the keyboard away.
    if (form.dataset.form === 'search') return document.getElementById('site-search')?.blur();
    if (form.dataset.form === 'assign-ip') assignAddress(form);
  });

  root.addEventListener('input', (event) => {
    // What was wrong with a value is no longer so once it is changed.
    const refused = event.target.closest('[data-form]')?.querySelector('.form-error');
    if (refused) refused.textContent = '';
    if ('search' in event.target.dataset && ui.search) {
      ui.search.query = event.target.value;
      return render();
    }
    const key = event.target.dataset.filter;
    if (key) {
      ui.filters[key] = event.target.value;
      render();
    }
  });

  root.addEventListener('change', (event) => {
    if (event.target.matches('[data-map-jump]')) {
      const id = event.target.value;
      event.target.value = '';
      map.jump(document.getElementById(`map-${id}`));
      // The address goes along, so that the same device is marked when the page is drawn again.
      history.replaceState(history.state, '', `#/map/${id}`);
      lastRoute = location.hash;
      return;
    }
    const menu = ticksAround(event.target);
    if (menu) {
      const choice = ui.lists[menu.list];
      const columns = chosenColumns(menu.ticks, choice?.columns);
      return arrangeList(menu.list, { ...choice, columns });
    }
  });

  // A menu opens under its button, or above it where the window ends. In a narrow window some
  // columns are left out until someone asks for them, so what is ticked in the menu for them
  // is what is there to be seen.
  root.addEventListener(
    'beforetoggle',
    (event) => {
      const menu = /** @type {HTMLElement} */ (event.target);
      const opener = root.querySelector(`[popovertarget="${menu.id}"]`);
      if (!opener || event.newState !== 'open') return;
      const button = opener.getBoundingClientRect();
      const [above, below] = [button.top - 16, innerHeight - button.bottom - 16];
      const isUnder = below >= Math.min(above, 320);
      Object.assign(menu.style, {
        top: isUnder ? `${button.bottom + 4}px` : 'auto',
        bottom: isUnder ? 'auto' : `${innerHeight - button.top + 4}px`,
        right: `${document.documentElement.clientWidth - button.right}px`,
        maxHeight: `${isUnder ? below : above}px`,
      });
      const isSeen = (key) =>
        [...root.querySelectorAll('th')].some((th) => th.dataset.col === key && th.offsetWidth);
      for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (
        menu.querySelectorAll('[data-column]')
      ))
        box.checked = isSeen(box.dataset.column);
    },
    true,
  );
  // With a menu open, a finger beside it closes the menu and does nothing else, the way it is
  // everywhere on a phone. The browser closes it, and nothing under the finger hears of it.
  let isBeside = false;
  const fingerDown = ({ target, pointerType }) => {
    const menu = pointerType === 'touch' && root.querySelector('.menu:popover-open');
    isBeside = menu && !target.closest(`#${menu.id}, [popovertarget="${menu.id}"]`);
  };
  const keepQuiet = (event) => {
    if (!isBeside || !event.detail) return; // without a finger it came from the keyboard
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('pointerdown', fingerDown, true);
  for (const type of ['mousedown', 'click']) window.addEventListener(type, keepQuiet, true);
  // That was for a window this wide, which changes when someone unfolds a phone. Only the
  // height changes while the bars of a phone's browser come and go.
  let width = innerWidth;
  let turnedAt = -Infinity;
  window.addEventListener('resize', () => {
    if (innerWidth === width) return;
    width = innerWidth;
    turnedAt = performance.now();
    root.querySelector('.menu:popover-open')?.hidePopover();
    showTab(root.querySelector('.tabrow')?.scrollLeft);
    backToIt?.();
  });
  const scrolled = ({ target }) => {
    // Not what scrolls in a form or a menu, which may well lie over the page.
    if (target !== document && !target.matches('.main, .map-frame')) return;
    // A page that gets another width scrolls by itself. That is not someone who goes on.
    if (performance.now() - turnedAt > 200) look();
  };
  document.addEventListener('scroll', scrolled, { capture: true, passive: true });

  // The ports of a device are one stop for Tab. The arrows go from one port to the next.
  root.addEventListener('keydown', (event) => {
    const port = event.target.closest('[role="option"]');
    if (!port || event.altKey || event.ctrlKey || event.metaKey) return;
    const ports = [...port.parentElement.children];
    const boxes = ports.map((one) => one.getBoundingClientRect());
    const to = arrowTo(boxes, ports.indexOf(port), event.key);
    if (to === null) return;
    event.preventDefault();
    ports.forEach((one, i) => (one.tabIndex = i === to ? 0 : -1));
    ports[to].focus();
  });

  document.addEventListener('keydown', (event) => {
    const dialog = document.querySelector('dialog[open]');
    const asked = shortcut(event, {
      site: Boolean(store.doc),
      menu: ui.rail,
      search: Boolean(ui.search),
      dialog: dialog && (dialog.classList.contains('palette') ? 'palette' : 'form'),
      typing: Boolean(event.target.closest?.('input, textarea, select, [contenteditable]')),
    });
    if (!asked) return;
    if (asked === 'close-menu') return perform('toggle-rail');
    if (asked === 'close-search') return perform('search-close');
    event.preventDefault();
    if (asked === 'finish-first')
      return sayInForm(`Nothing was saved. Close this first, then press ${pressed('S')} again.`);
    // Saving is the one thing that can be asked for over the palette, which gives way to it.
    if (asked === 'save') /** @type {HTMLDialogElement|null} */ (dialog)?.close();
    if (asked !== 'nothing') perform(asked);
  });

  // A swipe to the right opens the menu and a swipe to the left closes it, wherever the
  // menu slides over the page. It leaves alone anything that moves sideways itself, text being
  // typed, and the left edge of the screen, which a phone browser keeps for "back".
  let swipe = null;
  const slidesOver = () => matchMedia('(width < 60rem)').matches;
  const scrollsSideways = (target) => {
    for (let node = target; node && node !== root; node = node.parentElement)
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible')
        return true;
    return false;
  };
  document.addEventListener(
    'touchstart',
    (event) => {
      swipe = null;
      const target = /** @type {Element} */ (event.target);
      if (event.touches.length !== 1 || !store.doc || !slidesOver()) return;
      if (document.querySelector('dialog[open]')) return;
      if (target.closest('input, textarea, select, .map-frame')) return;
      const { clientX: x, clientY: y } = event.touches[0];
      if (!ui.rail && (x < 24 || scrollsSideways(target))) return;
      swipe = { x, y };
    },
    { passive: true },
  );
  document.addEventListener(
    'touchend',
    (event) => {
      if (!swipe) return;
      const { clientX, clientY } = event.changedTouches[0];
      const across = clientX - swipe.x;
      const down = Math.abs(clientY - swipe.y);
      swipe = null;
      if (Math.abs(across) < 60 || down > Math.abs(across) / 2) return;
      if (across > 0 !== ui.rail) actions['toggle-rail']();
    },
    { passive: true },
  );
  document.addEventListener('touchcancel', () => (swipe = null), { passive: true });

  const viewport = window.visualViewport;
  let pageAt = 0; // where the page was before a phone slid it up
  document.addEventListener('focusin', () => (pageAt = window.scrollY));
  const makeRoom = () => {
    const field = document.activeElement;
    const mover = field?.closest('#site-search, dialog');
    const { covered, slid } = underKeyboard(viewport, window.innerHeight, Boolean(mover));
    document.documentElement.style.setProperty('--keyboard', `${covered}px`);
    if (slid) window.scrollTo(0, mover.id ? 0 : pageAt); // a search starts at the top
    // A dialog that got lower shows other fields than the one that is being typed in.
    if (covered && field?.closest('dialog')) field.scrollIntoView({ block: 'nearest' });
  };
  viewport?.addEventListener('resize', makeRoom);
  viewport?.addEventListener('scroll', makeRoom);

  history.scrollRestoration = 'manual'; // follow() does that, also for what scrolls inside the page
  window.addEventListener('hashchange', follow);

  // A phone puts a page that is out of sight to sleep, or ends it, and does not ask first.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) workspace.keepNow();
  });

  // The browser keeps every change for the next visit. It only asks before it closes the tab
  // while something would be lost.
  window.addEventListener('beforeunload', (event) => {
    const isKept = workspace.isSettled && !isShared;
    if (store.doc && (holdsTyping() || (store.dirty && !isKept))) event.preventDefault();
  });

  let isOwnDrag = false; // text or a link of this page, which nobody wants opened
  document.addEventListener('dragstart', () => (isOwnDrag = true));
  document.addEventListener('dragend', () => (isOwnDrag = false));
  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', (event) => {
    event.preventDefault();
    // Said before anything is asked: finishing a form or saving first would be for nothing.
    const refuse = (refusal) => sayInForm(refusal) || toast(refusal, { error: true });
    const dropped = takeDropped(event.dataTransfer);
    if (!dropped)
      return isOwnDrag || refuse('No file came with that. Save the site file first, then drop it.');
    const { name } = dropped.source;
    if (/\.(xlsx?|csv|tsv)$/i.test(name))
      return refuse(
        `${name} was not opened. SiteGraph opens its own site files, which end in .json.`,
      );
    if (sayInForm('Close this first, then drop the file again.')) return;
    confirmDiscard(() => openWith(workspace.openDropped(dropped)));
  });

  store.subscribe(render);
  watchOtherTabs(store, {
    heard: () => {
      isShared = true;
      render();
    },
    tell: (text) => toast(text, { error: true }),
  });
  workspace.restore().then((restored) => {
    if (!restored) return render();
    // The first page still moves once it is drawn: the fonts arrive, and a phone takes its
    // own bar off the height of the window.
    setTimeout(() => store.doc && showNamed(route()), 200);
    return checkFile();
  });
  navigator.storage?.persist?.();
}
