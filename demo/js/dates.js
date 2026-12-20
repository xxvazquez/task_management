// Dates are ISO strings ("2026-12-19"), so time zones never shift a day.

const toDate = (iso) => new Date(`${iso}T00:00:00Z`);
const toIso = (date) => date.toISOString().slice(0, 10);

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(iso, n) {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
}

/** First day of the month n months away. */
export function addMonths(iso, n) {
  const d = toDate(iso);
  return toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
}

export const monthStart = (iso) => `${iso.slice(0, 7)}-01`;
/** 0 = Monday ... 6 = Sunday */
export const weekday = (iso) => (toDate(iso).getUTCDay() + 6) % 7;
export const weekStart = (iso) => addDays(iso, -weekday(iso));
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);

const monthsBetween = (a, b) => 12 * (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
/** Start of the block of n months that contains the date, counted from the month the tracker was started. */
const monthBlock = (iso, n, started) => addMonths(started, n * Math.floor(monthsBetween(started, iso) / n));

const cache = new Map();
export function format(iso, options) {
  const key = JSON.stringify(options);
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }));
  return cache.get(key).format(toDate(iso));
}

// ---- periods: which date a sticker belongs to ----

const SEASON = 3; // months

export const KINDS = ['day', 'week', 'month', 'season'];
export const KIND_OF = {
  daily: 'day', weekdays: 'day', weekly: 'week', monthly: 'month', quarterly: 'season', 'twice-yearly': 'season',
};

/** How often a task can be due, per kind: [repeat, name]. */
export const REPEATS = {
  day: [['daily', 'Every day'], ['weekdays', 'Workdays']],
  week: [['weekly', 'Every week']],
  month: [['monthly', 'Every month']],
  season: [['quarterly', 'Every 3 months'], ['twice-yearly', 'Every 6 months']],
};

/** First day of the period of this kind that contains the date. */
export function periodStart(kind, iso, { started }) {
  if (kind === 'season') return monthBlock(iso, SEASON, started);
  return { day: (d) => d, week: weekStart, month: monthStart }[kind](iso);
}

export function shiftPeriod(kind, start, n) {
  if (kind === 'day') return addDays(start, n);
  if (kind === 'week') return addDays(start, 7 * n);
  return addMonths(start, kind === 'month' ? n : SEASON * n);
}

export function periodLabel(kind, start) {
  if (kind === 'day') return format(start, { weekday: 'long', day: 'numeric', month: 'long' });
  if (kind === 'week') {
    const opts = { day: 'numeric', month: 'short' };
    return `${format(start, opts)} – ${format(addDays(start, 6), opts)}`;
  }
  if (kind === 'month') return format(start, { month: 'long', year: 'numeric' });
  const end = addMonths(start, SEASON - 1);
  return `${format(start, { month: 'short' })} – ${format(end, { month: 'short', year: 'numeric' })}`;
}

// ---- days off ----

/**
 * The calendar follows two things: the day the tracker was started (settings.started), which fixes where seasons
 * and sheets begin, and the days off. "holiday" is a function that says whether a date is a bank holiday.
 */
export function isDayOff(iso, settings) {
  return weekday(iso) > 4 || settings.daysOff.includes(iso) || Boolean(settings.holiday?.(iso));
}

/** Is a task with this repeat due in the period that starts on this date? */
export function isDue(repeat, start, settings) {
  if (repeat === 'weekdays') return !isDayOff(start, settings);
  if (repeat === 'twice-yearly') return monthsBetween(settings.started, start) % 6 === 0;
  return true;
}

/** How many periods were due from one date to another, in one month ("2026-12") or all (""). */
export function countDue(kind, repeat, from, to, month, settings) {
  let count = 0;
  let start = month && from < `${month}-01` ? periodStart(kind, `${month}-01`, settings) : from;
  for (; start <= to && (!month || start.slice(0, 7) <= month); start = shiftPeriod(kind, start, 1)) {
    if (start >= from && (!month || start.startsWith(month)) && isDue(repeat, start, settings)) count += 1;
  }
  return count;
}

// ---- columns of the printed sheets ----

const WEEKS = 15; // what fits on one page
const FRONT = 16; // days on the front; the rest of the month goes on the back

/**
 * The sides to print for the period that contains the date:
 * [{ title, span, ncols, cols: [{ start, small, bold, line }] }]. "line" = divider before the column.
 */
export function sheetSides(kind, iso, { started }) {
  if (kind === 'day') {
    const first = monthStart(iso);
    const count = daysBetween(first, addMonths(first, 1));
    const days = Array.from({ length: count }, (_, i) => addDays(first, i));
    const opts = { weekday: 'short', day: 'numeric' };
    return [days.slice(0, FRONT), days.slice(FRONT)].map((part) => ({
      title: format(first, { month: 'long', year: 'numeric' }),
      span: `${format(part[0], opts)} – ${format(part.at(-1), opts)}`,
      ncols: FRONT,
      cols: part.map((d, i) => ({
        start: d, small: 'MTWTFSS'[weekday(d)], bold: String(Number(d.slice(8))), line: i > 0 && weekday(d) === 0,
      })),
    }));
  }
  let starts;
  if (kind === 'week') {
    const first = weekBlock(iso, started);
    starts = Array.from({ length: WEEKS }, (_, i) => addDays(first, 7 * i));
  } else {
    const first = monthBlock(iso, 12, started);
    starts = Array.from({ length: kind === 'month' ? 12 : 12 / SEASON }, (_, i) => addMonths(first, i * (kind === 'month' ? 1 : SEASON)));
  }
  const end = kind === 'week' ? addDays(starts.at(-1), 6) : addMonths(starts[0], 11);
  const my = { month: 'short', year: 'numeric' };
  const dm = { day: 'numeric', month: 'short' };
  return [{
    title: `${format(starts[0], my)} – ${format(end, my)}`,
    span: kind === 'week' ? `${format(starts[0], dm)} – ${format(end, dm)}` : '',
    ncols: starts.length,
    cols: starts.map((d, i) => ({
      start: d,
      small: kind === 'week' ? format(d, { month: 'short' }) : d.slice(0, 4),
      bold: kind === 'week' ? String(Number(d.slice(8))) : format(d, { month: 'short' }),
      line: i > 0 && (kind === 'week' ? d.slice(0, 7) !== starts[i - 1].slice(0, 7) : d.slice(0, 4) !== starts[i - 1].slice(0, 4)),
    })),
  }];
}

function weekBlock(iso, started) {
  const first = weekStart(started);
  return addDays(first, 7 * WEEKS * Math.floor(daysBetween(first, iso) / (7 * WEEKS)));
}

/** A date in the previous / next set of sheets. */
export function shiftSheets(kind, iso, n, { started }) {
  if (kind === 'day') return addMonths(iso, n);
  if (kind === 'week') return addDays(weekBlock(iso, started), 7 * WEEKS * n);
  return addMonths(monthBlock(iso, 12, started), 12 * n);
}
