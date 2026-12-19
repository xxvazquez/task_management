import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as d from '../js/dates.js';
import { parseTasks, assignIds, buildList, pagesOf } from '../js/tasks.js';
import { Holidays } from '../js/holidays.js';
import { WORDS, iconFor } from '../js/icons.js';

const year = (y, ...days) => days.map((d) => ({ date: `${y}-${d}`, global: true, types: ['Public'] }));
const memory = () => {
  const data = new Map();
  return { get: async (s, k) => data.get(s + k), set: async (s, k, v) => data.set(s + k, v) };
};

test('bank holidays are fetched once, kept, and only count when the whole country is off', async () => {
  let calls = 0;
  const storage = memory();
  const get = async (path) => {
    calls += 1;
    assert.equal(path, 'PublicHolidays/2031/PL');
    return [...year(2031, '04-14'), { date: '2031-05-05', global: false, types: ['Public'] }, { date: '2031-05-06', global: true, types: ['Observance'] }];
  };
  const one = new Holidays(storage, get);
  assert.deepEqual(one.missing('PL', ['2031']), ['2031']);
  assert.equal(await one.load('PL', ['2031']), true);
  assert.ok(one.has('PL', '2031-04-14'));
  assert.ok(!one.has('PL', '2031-05-05') && !one.has('PL', '2031-05-06') && !one.has('DE', '2031-04-14'));
  assert.equal(await one.load('PL', ['2031']), false);
  const offline = new Holidays(storage, async () => { throw new Error('offline'); });
  await offline.load('PL', ['2031']);
  assert.ok(offline.has('PL', '2031-04-14'));
  assert.equal(calls, 1);
});

const cal = { started: '2026-12-19', daysOff: ['2026-12-28'], holiday: (d) => d === '2026-12-24' };

test('days off', () => {
  assert.equal(d.isDue('weekdays', '2026-12-24', cal), false);
  assert.equal(d.isDue('weekdays', '2026-12-28', cal), false);
  assert.equal(d.isDue('weekdays', '2026-12-29', cal), true);
  assert.equal(d.isDue('weekdays', '2026-12-19', cal), false);
  assert.equal(d.isDue('daily', '2026-12-19', cal), true);
});

test('periods', () => {
  assert.equal(d.periodStart('week', '2026-12-20', cal), '2026-12-14');
  assert.equal(d.periodStart('season', '2027-02-10', cal), '2026-12-01');
  assert.equal(d.periodStart('season', '2027-03-01', cal), '2027-03-01');
  assert.equal(d.periodStart('season', '2026-11-30', cal), '2026-09-01');
  assert.equal(d.periodStart('season', '2031-05-01', { started: '2031-01-20' }), '2031-04-01');
  assert.equal(d.isDue('twice-yearly', '2027-03-01', cal), false);
  assert.equal(d.isDue('twice-yearly', '2027-06-01', cal), true);
  assert.equal(d.isDue('twice-yearly', '2026-06-01', cal), true);
});

test('printed sheets match the paper ones', () => {
  const [front, back] = d.sheetSides('day', '2027-02-14', cal);
  assert.equal(front.cols.length, 16);
  assert.equal(back.cols.length, 12);
  assert.equal(back.span, 'Wed 17 – Sun 28');
  assert.equal(d.sheetSides('week', '2027-03-28', cal)[0].cols[0].start, '2026-12-14');
  assert.equal(d.sheetSides('week', '2027-03-29', cal)[0].cols[0].start, '2027-03-29');
  assert.equal(d.sheetSides('week', '2026-12-13', cal)[0].cols.at(-1).start, '2026-12-07');
  assert.equal(d.sheetSides('month', '2027-11-30', cal)[0].title, 'Dec 2026 – Nov 2027');
  assert.equal(d.sheetSides('season', '2026-12-01', cal)[0].cols.length, 4);
  assert.equal(d.shiftSheets('month', '2027-01-05', 1, cal), '2027-12-01');
});

test('reads the example list', () => {
  const { sheets, errors } = parseTasks(readFileSync(new URL('../example-tasks.txt', import.meta.url), 'utf8'));
  assert.deepEqual(errors, []);
  assert.equal(pagesOf(sheets, 'day')[0].bands.length, 2);
  assert.equal(sheets[1].rows[2].write, true);
  assert.equal(sheets[0].rows[2].times, 2);
});

test('reports lines it cannot read', () => {
  const { errors } = parseTasks('- lost\n## A | b | sometimes\n- orphan\nhello');
  assert.equal(errors.length, 4);
});

test('stickers stay with a task that is moved or reworded', () => {
  const list = (...rows) => `## A | a | daily\n${rows.map((r) => `- ${r}\n`).join('')}## B | b | daily\n- Z\n`;
  const ids = (text, before) => {
    const all = assignIds(parseTasks(text).sheets, before);
    return { all, of: (t) => Object.entries(all).find(([k]) => k.split('|')[2] === t)?.[1] };
  };
  const one = ids(list('Read', 'Walk', 'Cook'));
  const reordered = ids(list('Cook', 'Read', 'Walk'), one.all);
  assert.equal(reordered.of('Read'), one.of('Read'));
  const renamed = ids(list('Read a book', 'Walk', 'Cook'), one.all);
  assert.equal(renamed.of('Read a book'), one.of('Read'));
  const moved = ids('## A | a | daily\n- Walk\n- Cook\n## B | b | daily\n- Z\n- Read\n', one.all);
  assert.equal(moved.of('Read'), one.of('Read'));
  const added = ids(list('Read', 'Walk', 'Cook', 'New'), one.all);
  assert.ok(!Object.values(one.all).includes(added.of('New')));
});

test('a task listed twice on a sheet gets two ids', () => {
  const text = '## A | a | daily\n- Break\n- Break\n';
  const { byId } = buildList(text, assignIds(parseTasks(text).sheets));
  assert.equal(byId.size, 2);
});

test('every icon the app can suggest exists, as lines and as pixels', () => {
  const svg = readFileSync(new URL('../icons.svg', import.meta.url), 'utf8');
  for (const [, name] of WORDS) for (const id of [name, `px-${name}`]) assert.ok(svg.includes(`id="${id}"`), id);
  assert.equal(iconFor({ text: 'Load the dishwasher', icon: '' }), 'dishwasher-in');
  assert.equal(iconFor({ text: 'Water the plants', icon: 'sun' }), 'sun');
});
