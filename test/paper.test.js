import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  dayColumns, hasCircle, rowHeight, setPages, split, weekBlock, weekBlocks, yearBlock,
} from '../paper/sheets.js';
import {
  pagesOf, parse, printSets, readDays, write,
} from '../paper/tasks.js';

const example = readFileSync(new URL('../example-tasks.txt', import.meta.url), 'utf8');

test('the example reads without problems and writes back the same', () => {
  const model = parse(example);
  assert.deepEqual(model.problems, []);
  assert.equal(write(parse(write(model))), write(model));
  assert.equal(parse(write(model)).categories.length, 3);
});

test('task fields', () => {
  const [task] = parse('## A | B | daily\n- Wash up | by 9pm | x2 | days: mon-wed | icon: sink').categories[0].sheets[0].tasks;
  assert.deepEqual(task, { text: 'Wash up', note: 'by 9pm', times: 2, days: [0, 1, 2], icon: 'sink' });
  assert.deepEqual(parse('## A | B | daily\n- X | not weekends').categories[0].sheets[0].tasks[0].days, [0, 1, 2, 3, 4]);
  assert.deepEqual(readDays('mon, fri sun'), [0, 4, 6]);
  assert.equal(readDays('someday'), null);
});

test('problems name their line', () => {
  const { problems } = parse('- Before\n## A | B | sometimes\n## A | B | daily\n- \nwhat');
  assert.deepEqual(problems.map(([n]) => n), [1, 2, 4, 5]);
});

test('pages, bands and print sets', () => {
  const pages = pagesOf(parse(example));
  const routines = pages.find((p) => p.name === 'Morning & Evening Routines');
  assert.deepEqual(routines.sections.map((s) => s.band), ['Morning', 'Evening']);
  assert.deepEqual(pages.map((p) => p.kind), [...pages.map((p) => p.kind)].sort((a, b) => ['daily', 'weekly', 'monthly', 'seasonal'].indexOf(a) - ['daily', 'weekly', 'monthly', 'seasonal'].indexOf(b)));
  assert.deepEqual(printSets(pages).map((s) => s.name), ['Daily', 'Partner', 'Weekly', 'Monthly and seasonal']);
});

test('a full page goes on to another; a section is never split when it fits on one', () => {
  const tasks = (n) => Array.from({ length: n }, (_, i) => ({ task: { text: `T${i}`, note: '', times: 1, days: [0, 1, 2, 3, 4, 5, 6] }, sheet: {} }));
  const fit = Math.floor(521 / rowHeight(tasks(1)[0].task));
  assert.equal(split({ sections: [{ band: '', rows: tasks(fit) }], others: 0 }).length, 1);
  const parts = split({ sections: [{ band: 'A', rows: tasks(fit - 4) }, { band: 'B', rows: tasks(6) }], others: 0 });
  assert.deepEqual(parts.map((p) => p.map((s) => s.band)), [['A'], ['B']]);
});

test('crossed-out circles', () => {
  const cols = dayColumns(['2026-12-24', '2026-12-25', '2026-12-26']); // Thu, Fri (holiday), Sat
  const task = { days: [0, 1, 2, 3, 4, 5] };
  const holiday = (iso) => iso === '2026-12-25';
  assert.deepEqual(cols.map((c, i) => hasCircle({ repeat: 'daily' }, task, c, i, holiday)), [true, true, true]);
  assert.deepEqual(cols.map((c, i) => hasCircle({ repeat: 'weekdays' }, task, c, i, holiday)), [true, false, false]);
  assert.equal(hasCircle({ repeat: 'daily' }, { days: [0] }, cols[0], 0, holiday), false);
  assert.equal(hasCircle({ repeat: 'twice-yearly' }, task, { date: '2027-03-01' }, 1, holiday), false);
});

test('blocks count from the start date', () => {
  assert.equal(weekBlock('2027-03-20', '2026-12-16'), '2026-12-14');
  assert.equal(weekBlock('2027-03-29', '2026-12-16'), '2027-03-29');
  assert.equal(yearBlock('2027-11-05', '2026-12-16'), '2026-12-01');
  assert.equal(yearBlock('2027-12-05', '2026-12-16'), '2027-12-01');
  assert.equal(weekBlock('2026-12-01', '2026-12-16'), '2026-12-14'); // never before the start
  assert.deepEqual(weekBlocks('2027-03-01', { started: '2026-12-16' }), ['2026-12-14', '2027-03-29']);
  assert.deepEqual(weekBlocks('2027-03-01', { started: '2026-12-16', fromHalf: true }), ['2026-12-14', '2027-03-29']);
  assert.deepEqual(weekBlocks('2027-01-01', { started: '2026-12-16' }), ['2026-12-14']);
});

test('daily sets print front and back of each page together', () => {
  const sets = printSets(pagesOf(parse(example)));
  const options = { started: '2026-12-01', isHoliday: () => false, iconOf: () => '' };
  const daily = sets.find((s) => s.name === 'Daily');
  assert.equal(setPages(daily, '2027-02-01', options).length, 2 * daily.pages.length);
  assert.equal(setPages(daily, '2027-02-01', { ...options, fromHalf: true }).length, daily.pages.length);
  assert.match(setPages(daily, '2027-02-01', options)[1], /Wed 17 – Sun 28/);
});
