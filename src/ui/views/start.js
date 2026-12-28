/** The first screen, shown when no site is open. */

import { html } from '../html.js';
import { ago } from '../parts.js';

/** @param {{aside: import('../../store/workspace.js').Aside[]}} workspace */
export function startPage({ aside }) {
  return html`<main class="start" id="main" tabindex="-1">
    <div class="start-card">
      <svg class="mark" viewBox="0 0 512 512" aria-hidden="true">
        <rect width="512" height="512" rx="112" />
        <line x1="208" y1="208" x2="303" y2="303" />
        <circle cx="160" cy="160" r="64" />
        <circle cx="352" cy="352" r="64" />
      </svg>
      <p class="eyebrow">SiteGraph</p>
      <h1>One site. One file. Yours.</h1>
      <p class="lede">
        Document what is actually installed at a site: devices, ports, cabling, racks, addressing
        and circuits, kept as one JSON file you own. Nothing is sent anywhere.
      </p>
      ${aside.length ? asideNotice(aside) : ''}
      <div class="start-actions">
        <button type="button" class="btn btn-primary" data-action="open-file">
          Open a site file
        </button>
        <button type="button" class="btn" data-action="new-site">Start a new site</button>
        <button type="button" class="btn btn-quiet" data-action="load-sample">
          Explore the sample site
        </button>
      </div>
      <p class="hint mouse-only">You can also drop a site file anywhere on this page.</p>
    </div>
  </main>`;
}

/** Sites this browser kept that break the rules now, so that nobody loses one unseen. */
function asideNotice(aside) {
  return html`<section class="start-aside" aria-labelledby="aside-title">
    <h2 id="aside-title">
      ${aside.length === 1 ? 'A site kept in this browser' : 'Sites kept in this browser'} could not
      be opened
    </h2>
    <p>
      Nothing was removed. Download the copy to keep it, or to correct what is listed and open it
      again. Remove it if you do not need it.
    </p>
    <ul>
      ${aside.map(
        ({ name, date, issues }, i) =>
          html`<li>
            <p><strong class="mono">${name}</strong> <span class="muted">${ago(date)}</span></p>
            <ul class="issue-list">
              ${issues.slice(0, 5).map((issue) => html`<li>${issue}</li>`)}
            </ul>
            ${issues.length > 5 ? html`<p class="muted">And ${issues.length - 5} more.</p>` : ''}
            <div class="actions">
              <button type="button" class="btn" data-action="aside-download" data-index="${i}">
                Download ${name}
              </button>
              <button
                type="button"
                class="btn btn-quiet-danger"
                data-action="aside-remove"
                data-index="${i}"
                aria-label="Remove ${name}"
              >
                Remove
              </button>
            </div>
          </li>`,
      )}
    </ul>
  </section>`;
}
