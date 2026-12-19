import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as d from '../js/dates.js';
import { Store } from '../js/store.js';
import { edit, parseTasks, tasksOf } from '../js/tasks.js';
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

const example = readFileSync(new URL('../example-tasks.txt', import.meta.url), 'utf8');

test('reads the example list', () => {
  const { pages, people, errors } = parseTasks(example);
  assert.deepEqual(errors, []);
  assert.deepEqual(people, ['Me', 'Partner']);
  assert.deepEqual(pages[0].bands.map((b) => b.label), ['Morning', 'Evening']);
  const [first, , third] = pages[0].bands[0].tasks;
  assert.equal(first.who, 1);
  assert.equal(third.times, 2);
  assert.equal(pages.at(-1).kind, 'season');
  assert.equal(tasksOf(pages.at(-1))[0].who, 0);
});

test('reports lines it cannot read', () => {
  assert.equal(parseTasks('- lost\n## A | b | sometimes\n- orphan\nhello').errors.length, 4);
  assert.equal(parseTasks('PEOPLE: Ann\n## A | b | daily | for: Bob\n- x').errors.length, 1);
});

const makeStore = async (text = example) => {
  const data = { kv: new Map(), marks: new Map() };
  const store = new Store({
    get: async (s, k) => data[s].get(k),
    set: async (s, k, v) => data[s].set(k, structuredClone(v)),
    delete: async (s, k) => data[s].delete(k),
    all: async (s) => [...data[s]],
    replaceMarks: async (entries) => { data.marks = new Map(entries); },
  });
  assert.deepEqual(await store.importTasks(text), []);
  return store;
};
const find = (store, text) => [...store.byId.values()].find((x) => x.task.text === text).task;

test('importing again keeps the stickers, also when a task moved or went', async () => {
  const store = await makeStore('## A | a | daily\n- Read\n- Walk\n- Walk\n## B | b | daily\n- Cook\n');
  assert.equal(store.byId.size, 4);
  const id = Object.fromEntries(['Read', 'Cook'].map((t) => [t, find(store, t).id]));
  await store.importTasks('## A | a | daily\n- Walk\n- Cook\n## B | b | daily\n- New\n');
  assert.equal(find(store, 'Cook').id, id.Cook);
  assert.deepEqual(store.list.gone.map((t) => t.text), ['Read', 'Walk']);
  await store.importTasks('## A | a | daily\n- Read\n');
  assert.equal(find(store, 'Read').id, id.Read);
});

test('editing: move, reorder and remove', async () => {
  const store = await makeStore('## A | a | daily\n- One\n- Two\n## B | b | daily\n- Three\n');
  const one = find(store, 'One');
  const b = store.list.pages[1].id;
  await store.editList((list) => edit.place(list, { ...one, text: 'First' }, b, 0));
  assert.deepEqual(store.list.pages.map((p) => tasksOf(p).map((t) => t.text)), [['Two'], ['Three', 'First']]);
  await store.editList((list) => edit.move(list.pages[1].bands[0].tasks, one.id, -1));
  assert.deepEqual(tasksOf(store.list.pages[1]).map((t) => t.text), ['First', 'Three']);
  await store.editList((list) => edit.remove(list, [one.id]));
  assert.equal(store.list.gone[0].id, one.id);
  assert.equal(store.byId.get(one.id).page, undefined);
});

test('stats keep shared and personal tasks apart', async () => {
  const store = await makeStore('PEOPLE: Ann, Bob\n## S | s | daily\n- Dishes\n## A | a | daily | for: Ann\n- Read | x2\n- Other | write\n');
  const now = d.today();
  const month = now.slice(0, 7);
  await store.stick(`${find(store, 'Dishes').id}|${now}|0`);
  await store.setMe('b');
  await store.stick(`${find(store, 'Dishes').id}|${d.addDays(now, 1)}|0`);
  await store.stick(`${find(store, 'Read').id}|${now}|0`); // Ann's task: always her sticker
  const { shared, personal } = store.stats();
  assert.deepEqual(shared.total, { a: 1, b: 1 });
  assert.equal(personal.a.done, 1);
  assert.equal(personal.a.due, 2);
  assert.equal(personal.b.groups.size, 0);
  assert.equal(store.stats(month).personal.a.due, 2);
  await store.editList((list) => edit.remove(list, [find(store, 'Dishes').id]));
  assert.deepEqual([...store.stats().shared.groups.keys()], ['Removed tasks']);
});

test('counts how often a task was due', () => {
  const due = (kind, repeat, from, to, month = '') => d.countDue(kind, repeat, from, to, month, cal);
  assert.equal(due('day', 'daily', '2026-12-19', '2027-01-02'), 15);
  assert.equal(due('day', 'daily', '2026-12-19', '2027-01-02', '2026-12'), 13);
  assert.equal(due('day', 'weekdays', '2026-12-19', '2026-12-31'), 7);
  assert.equal(due('week', 'weekly', '2026-12-14', '2027-01-10', '2027-01'), 1);
  assert.equal(due('season', 'twice-yearly', '2026-12-01', '2027-08-01'), 2);
  assert.equal(due('day', 'daily', '2027-02-10', '2027-02-20', '2027-01'), 0);
});

test('a backup brings everything back, and anything else is refused', async () => {
  const store = await makeStore();
  await store.setPerson('a', { design: 'star' });
  await store.stick(`${find(store, 'Hoover').id}|2026-12-14|0`);
  const saved = JSON.parse(JSON.stringify(store.backup()));
  const other = await makeStore('## A | a | daily\n- x\n');
  await assert.rejects(other.restore({ app: 'x' }));
  await other.restore(saved);
  assert.equal([...other.marks.values()][0].d, 'star');
  assert.equal(find(other, 'Hoover').text, 'Hoover');
});

test('every icon the app can suggest exists, as lines and as pixels', () => {
  const svg = readFileSync(new URL('../icons.svg', import.meta.url), 'utf8');
  for (const [, name] of WORDS) for (const id of [name, `px-${name}`]) assert.ok(svg.includes(`id="${id}"`), id);
  assert.equal(iconFor({ text: 'Load the dishwasher', icon: '' }), 'dishwasher-in');
  assert.equal(iconFor({ text: 'Water the plants', icon: 'sun' }), 'sun');
});
