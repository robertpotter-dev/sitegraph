/** The site in other formats. They are made from the site file, which stays the record. */

import { html } from '../html.js';
import { pageHead } from '../parts.js';
import { titleOf } from '../sections.js';

const EXPORTS = [
  [
    'json',
    'Site file',
    'The complete site. This is the file to keep; the others are made from it.',
    '.json',
  ],
  [
    'pdf',
    'Map',
    'All of the map on one page, to print or to send. It stays sharp however large you make it.',
    '.pdf',
  ],
  ['xlsx', 'Spreadsheet', 'One sheet per record type, for people who want tables.', '.xlsx'],
  ['csv', 'CSV tables', 'The same tables as separate CSV files in one zip.', '.zip'],
  [
    'cypher',
    'Neo4j script',
    'Cypher statements that rebuild the site as a native graph.',
    '.cypher',
  ],
  [
    'digest',
    'Plain-language digest',
    'A compact Markdown description of the site, for a colleague or a language model.',
    '.md',
  ],
];

export const exportPage = () =>
  html`<div class="page">
    ${pageHead(titleOf('export'))}
    <section class="sheet">
      <ul class="entry-list">
        ${EXPORTS.map(
          ([kind, title, description, extension]) =>
            html`<li>
              <div>
                <strong>${title}</strong> <span class="mono muted">${extension}</span>
                <p class="muted">${description}</p>
              </div>
              <button type="button" class="btn" data-action="export" data-kind="${kind}">
                Export
              </button>
            </li>`,
        )}
      </ul>
    </section>
  </div>`;
