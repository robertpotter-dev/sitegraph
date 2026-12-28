/**
 * A drawing as a PDF, written here with no library: one page that is as large as the drawing.
 * It is made of lines and letters, not of dots, so it stays sharp at any size and can be
 * searched. The fonts are those that every PDF reader has by itself.
 */

/** The light colors of styles/tokens.css, the way a PDF wants them. */
const [INK, DIM, FAINT, HAIR] = ['#1d2229', '#50565e', '#676c75', '#c5cbd5'];
export const TONES = { red: '#cb4644', amber: '#da950b', violet: '#816dd2', blue: '#133eff' };

/**
 * @typedef {object} Shape  a line, a box, a dot or words, or a group of those. See views/map.js
 * @property {string} look     one of LOOKS
 * @property {string} [tone]   one of TONES
 * @property {Shape[]} [parts] of a group
 * @property {string} [d]      of a line: where it goes, in M, V and H
 * @property {number} [x]
 * @property {number} [y]
 * @property {number} [w]      of a box
 * @property {number} [h]
 * @property {number} [r]      of a dot, or of the corners of a box
 * @property {string} [text]
 * @property {'start'|'middle'|'end'} [anchor]  which part of the text is at x
 */

/** How each part looks. The page has the same in app.css: .map-link, .map-box and so on. */
export const LOOKS = {
  link: { stroke: FAINT, width: 1.25 },
  over: { stroke: '#ffffff', width: 6 },
  block: { fill: '#f2f6fd', stroke: HAIR, dash: 3 },
  box: { fill: '#ffffff', stroke: HAIR },
  mark: { fill: 'tone' },
  name: { fill: INK, font: 'bold', size: 13 },
  label: { fill: INK, font: 'sans', size: 12 },
  meta: { fill: DIM, font: 'mono', size: 10.5, apart: 1.05 },
  title: { fill: INK, font: 'bold', size: 20 },
  note: { fill: DIM, font: 'sans', size: 13 },
};
const FONTS = { sans: 'Helvetica', bold: 'Helvetica-Bold', mono: 'Courier' };
/** Every letter of the font with the fixed width is so many times its size wide. */
const MONO = 0.6;

/** A pixel is three quarters of a point. No page can be larger than so many points. */
const POINT = 0.75;
const LARGEST = 14400;
const HEAD = 64;

const number = (value) => String(Math.round(value * 1000) / 1000);
const numbers = (...values) => values.map(number).join(' ');
const rgb = (hex) => numbers(...hex.match(/\w\w/g).map((part) => parseInt(part, 16) / 255));

/** The letters these fonts have, each at the place of its code. */
const LETTERS = new TextDecoder('windows-1252').decode(Uint8Array.from(Array(256).keys()));

/** Text as the codes of its letters. One that the fonts lack loses its accent, or is a "?". */
const codes = (text) =>
  [...text.normalize('NFC')]
    .map((letter) => {
      const found = [letter, letter.normalize('NFD')[0]].map((one) => LETTERS.indexOf(one));
      const code = found.find((at) => at >= 32) ?? LETTERS.indexOf('?');
      return code.toString(16).padStart(2, '0');
    })
    .join('');

/** The upright and level lines of a path of M, V and H. */
function path(d) {
  let [x, y] = ['0', '0'];
  return d.replace(/([MVH])([\d.-]+)(?: ([\d.-]+))?/g, (_, way, to, down) => {
    if (way === 'M') [x, y] = [to, down];
    else if (way === 'V') y = to;
    else x = to;
    return `${numbers(x, y)} ${way === 'M' ? 'm' : 'l'} `;
  });
}

/** A box with round corners. With corners half as wide as it is, that is a circle. */
function outline(x, y, w, h, r) {
  const [right, bottom] = [x + w, y + h];
  const c = r * 0.4477; // how near to the corner the handles are that make a curve round
  return [
    `${numbers(x + r, y)} m ${numbers(right - r, y)} l`,
    `${numbers(right - c, y, right, y + c, right, y + r)} c ${numbers(right, bottom - r)} l`,
    `${numbers(right, bottom - c, right - c, bottom, right - r, bottom)} c`,
    `${numbers(x + r, bottom)} l ${numbers(x + c, bottom, x, bottom - c, x, bottom - r)} c`,
    `${numbers(x, y + r)} l ${numbers(x, y + c, x + c, y, x + r, y)} c h`,
  ].join(' ');
}

/** @param {Shape} shape */
function write({ look, tone, d, x, y, w, h, r, text, anchor = 'start' }) {
  const { fill, stroke, width = 1, dash, font, size, apart = 0 } = LOOKS[look];
  const inside = fill ? `${rgb(fill === 'tone' ? TONES[tone] : fill)} rg` : '';
  if (text !== undefined) {
    const wide = [...text].length * (size * MONO + apart); // asked for with the fixed width only
    const left = x - { start: 0, middle: wide / 2, end: wide }[anchor];
    const set = `/${font} ${numbers(size)} Tf ${numbers(apart)} Tc`;
    return `BT ${inside} ${set} 1 0 0 -1 ${numbers(left, y)} Tm <${codes(text)}> Tj ET`;
  }
  const around = stroke ? `${rgb(stroke)} RG ${numbers(width)} w [${dash ?? ''}] 0 d` : '';
  const shape = d ? path(d) : w ? outline(x, y, w, h, r) : outline(x - r, y - r, 2 * r, 2 * r, r);
  return `${inside} ${around} ${shape} ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`;
}

/**
 * @param {object} drawing
 * @param {string} drawing.title   on top, and what a reader calls the file
 * @param {string} [drawing.note]  a line under it
 * @param {number} drawing.width   in pixels, as is everything in it
 * @param {number} drawing.height
 * @param {Shape[]} drawing.shapes  from back to front
 * @returns {string} nothing but plain letters, so that a letter is a byte
 */
export function toPdf({ title, note = '', width, height, shapes }) {
  const scale = Math.min(POINT, LARGEST / Math.max(width, height + HEAD));
  const page = numbers(width * scale, (height + HEAD) * scale);
  const parts = shapes.flatMap(({ parts, ...one }) =>
    parts ? parts.map((part) => ({ ...part, tone: one.tone })) : one,
  );
  const content = [
    // A PDF counts from the bottom up, and a page from the top down.
    `${numbers(scale, 0, 0, -scale, 0, (height + HEAD) * scale)} cm`,
    // Without a color of its own the page is black in some previews.
    `1 1 1 rg 0 0 ${numbers(width, height + HEAD)} re f`,
    write({ look: 'title', x: 24, y: 40, text: title }),
    write({ look: 'note', x: 24, y: 60, text: note }),
    `1 0 0 1 0 ${HEAD} cm`,
    ...parts.map(write),
  ].join('\n');

  const fonts = Object.entries(FONTS).map(
    ([name, base]) =>
      `/${name} << /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`,
  );
  const name = Array.from({ length: title.length }, (_, i) =>
    title.charCodeAt(i).toString(16).padStart(4, '0'),
  );
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page}] /Contents 4 0 R` +
      ` /Resources << /Font << ${fonts.join(' ')} >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Title <feff${name.join('')}> /Producer (SiteGraph) >>`,
  ];
  let file = '%PDF-1.4\n';
  const starts = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(at).padStart(10, '0')} 00000 n \n`;
  });
  const count = objects.length + 1;
  return (
    `${file}xref\n0 ${count}\n0000000000 65535 f \n${starts.join('')}` +
    `trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${file.length}\n%%EOF\n`
  );
}
