// The printed sheets: A4 landscape, 9 mm circles for 8 mm stickers, in folder-card frames.
// Sizes are in points (the page is 842 x 595). Circles and the space around them never shrink:
// a page that gets too full goes on to another one.
import {
  addDays, addMonths, daysBetween, format, monthStart, weekStart, weekday,
} from '../demo/js/dates.js';

export const CIRCLE = (9 * 72) / 25.4;
const ROOM = 584.25 - 53.25 - 10; // rows area, under the tab and the dates
const HEADING = 23; // a band
const PAD = 4.5; // clear space above and below the circles of every row
const PAIR = 5; // gap between the circles of an "x2" row
const OTHER = 51; // an "Other" row: circle, writing space and line
export const WEEKS = 15; // weekly sheets hold 15 weeks

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Tasks print in lowercase; names inside them (Q10, vitamin D) stay as written. */
const lowerFirst = (text) => text.slice(0, 1).toLowerCase() + text.slice(1);

function textHeight(task) {
  const lines = 1 + (task.text.length > 37);
  const notes = task.note ? 1 + (task.note.length > 44) : 0;
  return 11.2 * lines + (notes ? 2 + 8.85 * notes : 0) + 5;
}

export const rowHeight = (task) => Math.max(task.times * CIRCLE + (task.times - 1) * PAIR + 2 * PAD, textHeight(task));

/**
 * Spreads a page's sections over as many paper pages as needed. A section moves whole to the next page;
 * only one taller than a full page goes on over pages. Returns [[{ band, rows }], ...].
 */
export function split(page) {
  const parts = [];
  let current = [];
  let left = ROOM;
  for (const { band, rows } of page.sections) {
    if (!rows.length) continue;
    const head = band ? HEADING : 0;
    const whole = head + rows.reduce((sum, r) => sum + rowHeight(r.task), 0);
    if (current.length && whole > left) {
      parts.push(current);
      current = [];
      left = ROOM;
    }
    let group = [];
    left -= head;
    for (const row of rows) {
      if (group.length && rowHeight(row.task) > left) {
        current.push({ band, rows: group });
        parts.push(current);
        current = [];
        group = [];
        left = ROOM - head;
      }
      group.push(row);
      left -= rowHeight(row.task);
    }
    current.push({ band, rows: group });
  }
  if (!current.length) return parts;
  if (page.others * OTHER > left) {
    // the "Other" rows take a few tasks with them: never a page with only "Other" rows
    const last = current.at(-1);
    const moved = last.rows.length > 2 ? last.rows.splice(-2) : [];
    parts.push(current);
    current = [{ band: last.band, rows: moved }];
  }
  parts.push(current);
  return parts;
}

// ---- columns: { small, bold, line (a divider before it), date, day (a day column) } ----

export function dayColumns(days) {
  return days.map((date, i) => ({
    small: 'MTWTFSS'[weekday(date)], bold: String(Number(date.slice(8))), line: i > 0 && weekday(date) === 0, date, day: true,
  }));
}

export function weekColumns(first) {
  const days = Array.from({ length: WEEKS }, (_, i) => addDays(first, 7 * i));
  return days.map((date, i) => ({
    small: format(date, { month: 'short' }), bold: String(Number(date.slice(8))), line: i > 0 && date.slice(5, 7) !== days[i - 1].slice(5, 7), date,
  }));
}

export function monthColumns(first, step, count) {
  const days = Array.from({ length: count }, (_, i) => addMonths(first, step * i));
  return days.map((date, i) => ({
    small: date.slice(0, 4), bold: format(date, { month: 'short' }), line: i > 0 && date.slice(0, 4) !== days[i - 1].slice(0, 4), date,
  }));
}

/** Is the task due in this column? Otherwise its circle is crossed out. */
export function hasCircle(sheet, task, column, index, isHoliday) {
  if (column.day && !task.days.includes(weekday(column.date))) return false;
  if (sheet.repeat === 'weekdays') return weekday(column.date) < 5 && !isHoliday(column.date);
  if (sheet.repeat === 'twice-yearly') return index % 2 === 0; // the seasonal sheet has one column per quarter
  return true;
}

const circle = (crossed) => {
  const d = CIRCLE.toFixed(2);
  const r = CIRCLE / 2 - 0.4;
  const a = (CIRCLE / 2 - r * 0.7071).toFixed(2);
  const z = (CIRCLE / 2 + r * 0.7071).toFixed(2);
  const cross = crossed ? `<path d="M${a} ${a}L${z} ${z}M${z} ${a}L${a} ${z}" class="x"/>` : '';
  return `<svg width="${d}pt" height="${d}pt" viewBox="0 0 ${d} ${d}"><circle cx="${CIRCLE / 2}" cy="${CIRCLE / 2}" r="${r}"/>${cross}</svg>`;
};

const icon = (name, cls) => (name ? `<svg class="${cls}" aria-hidden="true"><use href="demo/icons.svg#${esc(name)}"/></svg>` : '');

/** Where the tab sits, like folder tabs: daily on the left, weekly in the middle, monthly and seasonal on the right. */
const TAB = { daily: 0, weekly: 0.5, monthly: 1, seasonal: 1 };

/**
 * One paper page as HTML. part: from split(); columns: as above; when, span: the dates in the tab;
 * iconOf(task or page): the icon name to use.
 */
export function pageHtml({ page, part, last, columns, count, when, span, isHoliday, iconOf, title }) {
  const grid = `grid-template-columns:repeat(${count},1fr)`;
  const cls = columns.map((c) => (c.line ? 'wk' : ''));
  let body = '';
  for (const { band, rows } of part) {
    if (band) body += `<div class="sec">${esc(band)}</div>`;
    for (const { task, sheet } of rows) {
      const note = task.note ? `<div class="note">${esc(task.note)}</div>` : '';
      const cells = columns.map((c, i) => `<div class="cell ${cls[i]}">${
        circle(!hasCircle(sheet, task, c, i, isHoliday)).repeat(task.times)}</div>`).join('');
      body += `<div class="row" style="height:${rowHeight(task).toFixed(3)}pt"><div class="label">${icon(iconOf(task), 'icon')}`
        + `<div class="txt"><div class="tt">${esc(lowerFirst(task.text))}</div>${note}</div></div>`
        + `<div class="cells" style="${grid}">${cells}</div></div>`;
    }
  }
  const others = last ? page.others : 0;
  const otherCells = cls.map((k) => `<div class="cell other ${k}">${circle(false)}<u></u></div>`).join('');
  body += `<div class="row" style="height:${OTHER}pt"><div class="label">${icon('pencil', 'icon')}<div class="txt"><div class="tt">other</div></div></div>`
    .concat(`<div class="cells" style="${grid}">${otherCells}</div></div>`).repeat(others);
  const heads = columns.map((c, i) => `<div class="col ${cls[i]}"><i>${esc(c.small)}</i><b>${esc(c.bold)}</b></div>`).join('');
  const [first, ...rest] = title.split(' ');
  const f = TAB[page.kind];
  return `<section class="paper"><div class="frame"></div><div class="tabs"><i style="flex-grow:${f}"></i><div class="tab">`
    + `${icon(iconOf(page), 'ticon')}<span class="t">${rest.length ? `<span class="light">${esc(first)}</span> ` : ''}`
    + `<span class="bold">${esc(rest.length ? rest.join(' ') : first)}</span></span><span class="div"></span>`
    + `<span class="mo"><b>${esc(when)}</b>${span ? `<span>${esc(span)}</span>` : ''}</span></div><i style="flex-grow:${1 - f}"></i></div>`
    + `<div class="heads" style="${grid}">${heads}</div><div class="rule"></div><div class="rows">${body}</div></section>`;
}

/** A page split over several paper pages is named after its own bands there. */
function titleOf(page, part, parts) {
  const bands = part.map((s) => s.band).filter(Boolean);
  if (parts > 1 && bands.length) return `${page.name.split(' ')[0]} ${bands.join(' & ')}`;
  return page.name;
}

const long = (iso) => format(iso, { month: 'long', year: 'numeric' });
const short = (iso) => format(iso, { month: 'short', year: 'numeric' });
const dayLabel = (iso) => `${format(iso, { weekday: 'short' })} ${Number(iso.slice(8))}`;
const dayMonth = (iso) => `${Number(iso.slice(8))} ${format(iso, { month: 'short' })}`;

/** The weekly block and the yearly block that hold a date, counted from the day the tracker was started. */
export function weekBlock(iso, started) {
  const first = weekStart(started);
  return addDays(first, 7 * WEEKS * Math.max(0, Math.floor(daysBetween(first, iso) / (7 * WEEKS))));
}
export function yearBlock(iso, started) {
  const months = 12 * (Number(iso.slice(0, 4)) - Number(started.slice(0, 4))) + Number(iso.slice(5, 7)) - Number(started.slice(5, 7));
  return addMonths(monthStart(started), 12 * Math.max(0, Math.floor(months / 12)));
}

/** The weekly blocks the printed days of a month fall in: usually one, two when a block ends that month. */
export function weekBlocks(month, { started, fromHalf }) {
  const first = monthStart(month);
  const last = addDays(addMonths(first, 1), -1);
  const from = fromHalf ? addDays(first, 16) : first;
  return [...new Set([weekBlock(from, started), weekBlock(last, started)])];
}

/**
 * All paper pages of one print set, for the month that holds "month".
 * Daily: the front (1-16) and back (17-end) of each page together; fromHalf: only the back.
 */
export function setPages(set, month, { started, fromHalf, isHoliday, iconOf }) {
  const out = [];
  const each = (page, make) => {
    const parts = split(page);
    parts.forEach((part, i) => make({ page, part, last: i === parts.length - 1, isHoliday, iconOf, title: titleOf(page, part, parts.length) }));
  };
  if (set.kind === 'daily') {
    const first = monthStart(month);
    const days = [];
    for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) days.push(d);
    const halves = fromHalf ? [days.slice(16)] : [days.slice(0, 16), days.slice(16)];
    for (const page of set.pages) {
      each(page, (args) => {
        for (const half of halves) {
          out.push(pageHtml({ ...args, columns: dayColumns(half), count: halves.length > 1 ? 16 : half.length, when: long(first), span: `${dayLabel(half[0])} – ${dayLabel(half.at(-1))}` }));
        }
      });
    }
  } else if (set.kind === 'weekly') {
    for (const first of weekBlocks(month, { started, fromHalf })) {
      const end = addDays(first, 7 * WEEKS - 1);
      for (const page of set.pages) {
        each(page, (args) => out.push(pageHtml({
          ...args, columns: weekColumns(first), count: WEEKS, when: `${short(first)} – ${short(end)}`, span: `${dayMonth(first)} – ${dayMonth(end)}`,
        })));
      }
    }
  } else {
    const first = yearBlock(month, started);
    const when = `${short(first)} – ${short(addMonths(first, 11))}`;
    for (const page of set.pages) {
      const seasonal = page.kind === 'seasonal';
      each(page, (args) => out.push(pageHtml({
        ...args, columns: seasonal ? monthColumns(first, 3, 4) : monthColumns(first, 1, 12), count: seasonal ? 4 : 12, when, span: '',
      })));
    }
  }
  return out;
}

/** The file name the set would have had on paper, shown above it. */
export function setTitle(set, month, { started, fromHalf }) {
  if (set.kind === 'daily') return `${set.name} – ${long(month)}${fromHalf ? ' (from 17th)' : ''}`;
  if (set.kind === 'weekly') {
    const full = (iso) => `${dayMonth(iso)} ${iso.slice(0, 4)}`;
    const blocks = weekBlocks(month, { started, fromHalf });
    return `${set.name} – ${full(blocks[0])} to ${full(addDays(blocks.at(-1), 7 * WEEKS - 1))}`;
  }
  const first = yearBlock(month, started);
  return `${set.name} – ${short(first)} to ${short(addMonths(first, 11))}`;
}
