/**
 * HTML templating with escaping on by default.
 *
 * html`<p>${value}</p>` escapes every interpolated value unless it is itself the result
 * of html`…`. Arrays are joined, and null, undefined and false render as nothing.
 * This is the only way the app builds markup, so document text can never become markup.
 */

class Markup {
  constructor(text) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);

function render(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(render).join('');
  return escape(value);
}

/** @returns {Markup} */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Markup(out);
}

/** Replace an element's contents with markup produced by html. */
export function mount(element, markup) {
  if (!(markup instanceof Markup)) throw new TypeError('mount() takes the result of html``');
  element.innerHTML = markup.text;
}
