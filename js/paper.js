// The sheets as they are printed: A4 landscape, 9 mm circles for 8 mm stickers.
import { taskLabel } from './components.js';
import { h, heading } from './dom.js';
import { isDue, periodLabel, sheetSides } from './dates.js';
import { circle } from './stickers.js';

// All sizes in points; the page is 842 x 595. ROOM is what the header and the 10 mm margins leave for the rows
const ROOM = 499;
const CIRCLE = 25.6;
const BAND = 17.5;
const WRITE = 51;

// Pixel letters: a task line holds about 27 of them, a note line 36
function textHeight(row) {
  const lines = row.text.length > 27 ? 2 : 1;
  const notes = row.note ? (row.note.length > 36 ? 2 : 1) : 0;
  return 14.4 * lines + 9.9 * notes;
}

function need(row, gap) {
  if (row.write) return WRITE;
  return Math.max(row.times * CIRCLE + (row.times - 1) * gap + 1.5, textHeight(row));
}

/** Splits a page that is too full, so circles always stay sticker-sized. */
function split(page) {
  const parts = [];
  let bands;
  let used = Infinity;
  for (const band of page.bands) {
    for (const task of band.tasks) {
      const same = bands?.at(-1)?.source === band;
      let height = need(task, 4) + (same || !band.label ? 0 : BAND);
      if (used + height > ROOM) {
        parts.push(bands = []);
        used = 0;
        height = need(task, 4) + (band.label ? BAND : 0);
      }
      if (bands.at(-1)?.source !== band) bands.push({ source: band, label: band.label, rows: [] });
      bands.at(-1).rows.push(task);
      used += height;
    }
  }
  return parts;
}

function rowHeights(bands) {
  const rows = bands.flatMap((b) => b.rows);
  const fixed = bands.filter((b) => b.label).length * BAND + rows.filter((r) => r.write).length * WRITE;
  const normal = rows.filter((r) => !r.write);
  const room = ROOM - fixed;
  const unit = room / normal.reduce((n, r) => n + r.times, 0);
  for (const gap of [8, 6, 4]) {
    const needs = normal.map((r) => need(r, gap));
    if (normal.every((r, i) => unit * r.times >= needs[i])) {
      return { gap, of: (r) => (r.write ? WRITE : unit * r.times) };
    }
    const spare = room - needs.reduce((a, b) => a + b, 0);
    if (spare >= 0) return { gap, of: (r) => (r.write ? WRITE : need(r, gap) + spare / normal.length) };
  }
  return { gap: 4, of: (r) => need(r, 4) };
}

const EVERY = { day: 'Every day', week: 'Every week, starting Monday', month: 'Every month', season: 'A few times a year' };

function sheet(store, page, bands, side) {
  const { kind } = page;
  const heights = rowHeights(bands);
  const grid = { 'grid-template-columns': `repeat(${side.ncols}, 1fr)` };
  const cell = (col, ...content) => h('div', { class: `cell${col.line ? ' line' : ''}` }, ...content);
  return h('section', { class: 'sheet', 'aria-label': `${page.name}, ${side.title} ${side.span}` },
    h('h2', {}, heading(page.name)),
    h('div', { class: 'every' }, EVERY[kind]),
    h('div', { class: 'when' }, h('b', {}, side.title), side.span && h('span', {}, side.span)),
    h('div', { class: 'heads', style: grid }, side.cols.map((c) => cell(c, h('i', {}, c.small), h('b', {}, c.bold)))),
    h('div', { class: 'rows' }, bands.map((band) => [
      band.label && h('h3', { style: { height: `${BAND}pt` } }, band.label),
      band.rows.map((row) => h('div', { class: 'row', style: { height: `${heights.of(row)}pt` } },
        taskLabel(row),
        h('div', { class: 'cells', style: grid }, side.cols.map((c) => {
          const slots = Array.from({ length: row.times }, (_, slot) => circle(store, { task: row, start: c.start, slot, period: c.period }));
          const el = cell(c, slots, row.write && isDue(row.repeat, c.start, store.calendar)
            && h('u', {}, store.marks.get(`${row.id}|${c.start}|0`)?.n || ''));
          el.style.gap = row.write ? 0 : `${heights.gap}pt`;
          return el;
        })))),
    ])));
}

/** Every printed side for these pages (all of one kind), in printing order (front and back of one page stay together). */
export function paperSheets(store, pages, iso) {
  if (!pages.length) return [];
  const [{ kind }] = pages;
  const sides = sheetSides(kind, iso, store.calendar);
  for (const { cols } of sides) for (const col of cols) col.period = periodLabel(kind, col.start);
  return pages.flatMap((page) => split(page).flatMap((bands) => (
    sides.map((side) => sheet(store, page, bands, side)))));
}
