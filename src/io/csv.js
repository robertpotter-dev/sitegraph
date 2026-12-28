/** A table as CSV text, the way RFC 4180 describes it. */

/** Text that a spreadsheet program would treat as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Make a cell safe to open in a spreadsheet program. Text that would be read as a formula
 * gets a leading apostrophe, which spreadsheets show as plain text. Numbers pass through,
 * so a negative count stays a number.
 * @param {string|number|null|undefined} value
 * @returns {string}
 */
function neutralise(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = String(value ?? '');
  return FORMULA_START.test(text) ? `'${text}` : text;
}

const quote = (text) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/**
 * One table as CSV text: a header row of column labels, then the rows. Lines end in CRLF.
 * @param {{columns: {key: string, label: string}[], rows: Record<string, string|number>[]}} table
 * @returns {string}
 */
export function toCsv(table) {
  const line = (cells) => cells.map((cell) => quote(neutralise(cell))).join(',');
  const lines = [
    line(table.columns.map((column) => column.label)),
    ...table.rows.map((row) => line(table.columns.map((column) => row[column.key]))),
  ];
  return `${lines.join('\r\n')}\r\n`;
}
