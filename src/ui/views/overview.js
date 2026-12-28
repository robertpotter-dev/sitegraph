/** Overview: the site at a glance, what needs attention, and what changed last. */

import { html } from '../html.js';
import { ago, asText, icon, pageHead, plural, recordLink } from '../parts.js';
import { firstDevice } from './lists.js';
import { findings } from './checks.js';
import { siteShape } from './shape.js';

/** The site's name, and what it says about itself. */
function siteHead({ name, address, notes }) {
  return html`${pageHead(name, {
    sub: asText(address),
    actions: html`<button type="button" class="btn" data-action="edit-site" aria-label="Edit site">
      ${icon('edit')}Edit
    </button>`,
  })}
  ${notes ? html`<p class="lede">${asText(notes)}</p>` : ''}`;
}

export function overviewPage({ idx, store }) {
  const doc = idx.doc;
  // There is nothing to count, check or list in a site that has only just been made.
  if (!doc.nodes.length)
    return html`<div class="page">${siteHead(doc.meta.site)} ${firstDevice()}</div>`;
  const { wrong, missing, devices, complete } = findings(idx);
  const toDo = [
    ...wrong.map(({ code, title, list }) => [code, title, list.length]),
    ...(missing.length ? [['missing', 'Still missing', missing.length]] : []),
  ];
  const recent = [...doc.nodes]
    .filter((node) => node.type !== 'interface' && node.type !== 'ip_address')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6);
  return html`<div class="page">
    ${siteHead(doc.meta.site)} ${idx.ofType('device').length ? siteShape(idx) : firstDevice()}
    <div class="columns">
      <section class="sheet">
        <header class="sheet-head">
          <h2 class="eyebrow">Worth a look</h2>
          <a class="link" href="#/checks">All checks</a>
        </header>
        ${
          toDo.length
            ? html`<ul class="rows">
                ${toDo.map(
                  ([id, title, count]) =>
                    html`<li>
                      <a class="link" href="#/checks/${id}">${title}</a
                      ><span class="count">${count}</span>
                    </li>`,
                )}
              </ul>`
            : html`<p class="muted">Nothing looks wrong, and nothing is missing.</p>`
        }
        ${missing.length && devices ? html`<p class="muted">${complete} of ${plural(devices, 'device')} complete.</p>` : ''}
      </section>
      <section class="sheet">
        <header class="sheet-head">
          <h2 class="eyebrow">Recently changed</h2>
          <a class="link" href="#/history">History</a>
        </header>
        <ul class="rows changes">
          ${recent.map(
            (node) =>
              html`<li>
                ${recordLink(node)}<span class="muted">${node.history.at(-1)?.summary}</span
                ><time class="muted">${ago(node.updatedAt)}</time>
              </li>`,
          )}
        </ul>
        ${store.session.length ? html`<p class="muted">${plural(store.session.length, 'change')} this session.</p>` : ''}
      </section>
    </div>
  </div>`;
}
