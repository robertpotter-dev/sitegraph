/** The frame around every page: navigation rail, file status and the top bar. */

import { html } from './html.js';
import { icon } from './parts.js';
import { saveLabel } from './saving.js';
import { HOME, NAV, TOOLS } from './sections.js';
import { pressed } from './shortcuts.js';
import { searchBar, scopeChips } from './views/search.js';
import { NODE_TYPES } from '../core/schema.js';

const ADDABLE = ['device', 'location', 'rack', 'patch_panel', 'prefix', 'circuit', 'person'];

export function shell(ctx, page) {
  const { idx, store, workspace, isShared, route, search } = ctx;
  const active = route.view === 'record' ? HOME[idx.byId.get(route.id)?.type] : route.view;
  const count = (type) =>
    type === 'cable'
      ? idx.doc.edges.filter((edge) => edge.type === 'connected_to').length
      : idx.ofType(type).length;
  const link = ([key, href, label, countOf]) =>
    html`<li>
      <a href="${href}" ${active === key ? html`aria-current="page"` : ''}>
        ${icon(key)}<span>${label}</span>${countOf ? html`<span class="count">${count(countOf)}</span>` : ''}
      </a>
    </li>`;
  const { fileState, fileName, copyFailed } = workspace;
  /** One line about the site's file and, when there is something to do about it, a button. */
  const [status, check] =
    {
      unchecked: [!store.dirty && 'Not compared with its file yet', 'Check the file'],
      changed: ['Its file was changed elsewhere', 'Choose what to keep'],
      missing: ['Its file is not where it was. Save to write it again.'],
    }[fileState] ?? [];
  const save = saveLabel(fileState);
  // The browser keeps every change by itself, unless it cannot, or another tab is in the way.
  const changes = copyFailed || isShared ? 'Unsaved changes' : 'Kept in this browser only';
  const saves =
    {
      asks: `Choose where to save ${fileName}`,
      shares: `Save or send ${fileName}`,
      downloads: `Download ${fileName}`,
    }[fileState] ?? `Save to ${fileName}`;
  // The strip is icons only, so each one carries its name for screen readers and hovering.
  const tab = ([key, href, label]) =>
    html`<a
      href="${href}"
      aria-label="${label}"
      title="${label}"
      ${active === key ? html`aria-current="page"` : ''}
    >
      ${icon(key)}
    </a>`;
  const open = Boolean(ctx.ui.rail);
  const edit = html`<div class="actions">
    <button
      type="button"
      class="btn btn-quiet history-btn"
      data-action="undo"
      ${store.undoLabel ? '' : 'disabled'}
      aria-label="Undo"
      title="${store.undoLabel ? `Undo: ${store.undoLabel}` : 'Nothing to undo'}"
    >
      ${icon('undo')}<span>Undo</span>
    </button>
    <button
      type="button"
      class="btn btn-quiet history-btn"
      data-action="redo"
      ${store.redoLabel ? '' : 'disabled'}
      aria-label="Redo"
      title="${store.redoLabel ? `Redo: ${store.redoLabel}` : 'Nothing to redo'}"
    >
      ${icon('redo')}<span>Redo</span>
    </button>
    <button type="button" class="btn" popovertarget="add-menu">
      ${icon('plus')}<span>Add</span>
    </button>
    <div id="add-menu" class="menu" popover>
      ${ADDABLE.map(
        (type) =>
          html`<button type="button" data-action="add" data-type="${type}">
            ${NODE_TYPES[type].label}
          </button>`,
      )}
    </div>
    <button
      type="button"
      class="btn ${store.dirty ? 'btn-primary' : ''}"
      data-action="save"
      title="${saves} (${pressed('S')})"
    >
      ${save}
    </button>
  </div>`;
  /** One entry in the row of tabs a phone shows under the top bar. */
  const rowTab = ([key, href, label]) =>
    html`<a href="${href}" ${active === key ? html`aria-current="page"` : ''}>${label}</a>`;
  const mark = html`<svg class="mark" viewBox="0 0 512 512" aria-hidden="true">
    <rect width="512" height="512" rx="112" />
    <line x1="208" y1="208" x2="303" y2="303" />
    <circle cx="160" cy="160" r="64" />
    <circle cx="352" cy="352" r="64" />
  </svg>`;
  return html`<button type="button" class="btn skip" data-action="skip">Skip to content</button>
    ${
      open
        ? html`<button
            type="button"
            class="scrim"
            data-action="toggle-rail"
            aria-label="Close menu"
            tabindex="-1"
          ></button>`
        : ''
    }
    <aside class="rail" id="rail" data-open="${open ? 'true' : 'false'}">
      <div class="rail-head">
        <a class="brand" href="#/">${mark}<span>SiteGraph</span></a>
        <button
          type="button"
          class="btn btn-quiet icon-btn rail-close"
          data-action="toggle-rail"
          aria-label="Close menu"
        >
          ${icon('close')}
        </button>
      </div>
      <div class="site">
        <p class="site-name">${idx.doc.meta.site.name}</p>
        <p
          class="file ${store.dirty || copyFailed ? 'file-dirty' : ''}"
          title="${store.dirty ? `Not in ${fileName} yet` : fileName}"
        >
          <span class="dot"></span>${status || (store.dirty ? changes : 'No unsaved changes')}
        </p>
        ${
          copyFailed
            ? html`<p class="file-note">This browser could not keep a copy. ${save} now.</p>`
            : ''
        }
        ${
          check
            ? html`<button type="button" class="btn file-check" data-action="check-file">
                ${check}
              </button>`
            : ''
        }
      </div>
      <nav aria-label="Site">
        <ul>
          ${NAV.map(link)}
        </ul>
        <p class="eyebrow">Tools</p>
        <ul>
          ${TOOLS.map(link)}
        </ul>
      </nav>
      <div class="rail-foot">
        <button type="button" class="btn btn-quiet" data-action="open-file">Open</button>
        <button type="button" class="btn btn-quiet" data-action="close-site">Close</button>
        <button
          type="button"
          class="btn btn-quiet icon-btn"
          data-action="toggle-theme"
          aria-label="Switch between light and dark"
        >
          ${icon('theme')}
        </button>
      </div>
    </aside>
    <nav class="tabbar" aria-label="Sections">
      <button
        type="button"
        class="btn icon-btn"
        data-action="toggle-rail"
        aria-label="Menu"
        aria-expanded="${open ? 'true' : 'false'}"
        aria-controls="rail"
      >
        ${icon('menu')}
      </button>
      ${NAV.map(tab)}
      <hr />
      ${TOOLS.map(tab)}
    </nav>
    ${
      search
        ? searchBar(search.state, search.found)
        : html`<button
            type="button"
            class="search-fab"
            data-action="search-open"
            aria-label="Search the site"
          >
            ${icon('search')}
          </button>`
    }
    <div class="main">
      <div class="topbar">
        <button
          type="button"
          class="btn icon-btn topbar-menu"
          data-action="toggle-rail"
          aria-label="Menu"
          aria-expanded="${open ? 'true' : 'false'}"
          aria-controls="rail"
        >
          ${icon('menu')}
        </button>
        <button type="button" class="searchbox" data-action="palette">
          ${icon('search')}<span>Search<span class="wide"> or jump to…</span></span
          ><kbd>${pressed('K')}</kbd>
        </button>
        ${route.view === 'overview' ? '' : html`<p class="topbar-site">${idx.doc.meta.site.name}</p>`}
        ${route.view === 'map' ? '' : edit /* the map is only for looking at */}
        <nav class="tabrow" aria-label="Sections">${[...NAV, ...TOOLS].map(rowTab)}</nav>
      </div>
      <main id="main" tabindex="-1">
        ${search?.found ? scopeChips(search.found, search.scope) : ''} ${page}
      </main>
    </div>`;
}
