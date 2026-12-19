import {
  button, buttons, checkbox, choice, dialog, download, message, pickFile, select, stepper, sticker, taskLabel, textField,
} from './components.js';
import {
  KINDS, format, isDayOff, periodLabel, periodStart, sheetSides, shiftPeriod, shiftSheets, today,
} from './dates.js';
import { h, heading } from './dom.js';
import { chooseSticker, editorCards } from './editor.js';
import { paperSheets } from './paper.js';
import { circle, listenForTaps, refreshCircles } from './stickers.js';
import { Store, openBrowserStorage } from './store.js';
import { pageWith } from './tasks.js';

const $ = (id) => document.getElementById(id);
const KIND_NAMES = { day: 'Day', week: 'Week', month: 'Month', season: 'Season' };
const SCREENS = { stick: 'Stick', tasks: 'Tasks', stats: 'Stats', sheets: 'Print', settings: 'Setup' };

const store = new Store(await openBrowserStorage());
await store.load();

const view = {
  screen: 'stick', kind: 'day', date: today(), sheetKind: 'day', sheetDate: today(), skip: new Set(), blank: false, month: '',
};

function update(changes) {
  Object.assign(view, changes);
  render();
}

const kindChoice = (value, onchange) => choice('Show', KINDS.map((k) => [k, KIND_NAMES[k]]), value, onchange);

const ask = async () => {
  const answer = await dialog({ title: 'What was it?', body: textField('', { name: 'note', 'aria-label': 'What was it?', autofocus: true }), ok: 'Stick' });
  return answer && answer.data.note.trim();
};

async function importTasks(text) {
  const errors = await store.importTasks(text);
  if (errors.length) await message('This file has a problem', errors.slice(0, 5).join('\n'));
}

const importFile = () => pickFile('.txt,text/plain', importTasks);

async function startEmpty() {
  view.screen = 'tasks';
  await store.editList(() => {});
}

function restoreBackup() {
  pickFile('.json,application/json', async (text) => {
    if (store.marks.size && !await dialog({
      title: 'Replace everything?', text: 'The tasks and stickers on this device will be replaced by the ones in the backup.', ok: 'Replace',
    })) return;
    try {
      await store.restore(JSON.parse(text));
    } catch {
      await message('This file can’t be used', 'It is not a backup from this app. Nothing was changed.');
    }
  });
}

// ---- screens ----
let countries = [];
async function loadCountries() {
  try {
    countries = await store.holidays.countries();
    render();
  } catch (error) {
    console.warn(error); // offline: the current choice still shows
  }
}

function countrySelect() {
  const { country } = store.settings;
  const known = countries.length || !country ? countries : [[country, country]];
  return select('Bank holidays', [['', 'None'], ...known], country, (id) => store.setSettings({ country: id }));
}

/** Says so when bank holidays couldn't be loaded, because the crossed-out days would be wrong. */
function holidayWarning(starts) {
  const years = [...new Set(starts.map((d) => d.slice(0, 4)))];
  store.loadHolidays(years);
  const missing = store.holidays.missing(store.settings.country, years);
  return missing.length > 0 && h('p', { class: 'hint', role: 'status' }, `Bank holidays for ${missing.join(', ')} are not loaded yet.`);
}

function welcome() {
  return h('div', { class: 'narrow' },
    h('h1', {}, heading('Sticker tracker')),
    h('p', {}, 'Your tasks and stickers stay on this device.'),
    countrySelect(),
    buttons(
      button('Start empty', () => startEmpty(), { main: true }),
      button('Try the example', async () => importTasks(await (await fetch('example-tasks.txt')).text())),
      button('Import a task file', importFile),
      button('Restore a backup', restoreBackup)));
}

function stickScreen() {
  const start = periodStart(view.kind, view.date, store.calendar);
  const period = periodLabel(view.kind, start);
  const current = periodStart(view.kind, today(), store.calendar);
  const mine = (task) => !task.who || task.who === store.me;
  const pages = store.list.pages.filter((p) => p.kind === view.kind).map((p) => pageWith(p, mine)).filter((p) => p.bands.length);
  return [
    kindChoice(view.kind, (kind) => update({ kind, date: today() })),
    stepper(period, (n) => update({ date: shiftPeriod(view.kind, start, n) }),
      start !== current && button(view.kind === 'day' ? 'Today' : 'Now', () => update({ date: today() }))),
    pages.some((p) => p.bands.some((b) => b.tasks.some((t) => t.repeat === 'weekdays'))) && holidayWarning([start]),
    !pages.length && h('p', { class: 'empty' }, 'No tasks here.'),
    h('div', { class: 'cards' }, pages.map((page) => h('section', { class: 'card' },
      h('h2', {}, heading(page.name)),
      page.bands.map((band) => [
        band.label && h('h3', {}, band.label),
        h('ul', {}, band.tasks.map((task) => {
          const written = task.write && store.marks.get(`${task.id}|${start}|0`)?.n;
          return h('li', {}, taskLabel(task, written || task.note),
            h('div', { class: 'circles' }, Array.from({ length: task.times }, (_, slot) => (
              circle(store, { task, start, slot, period })))));
        })),
      ])))),
  ];
}

function tasksScreen() {
  return [kindChoice(view.kind, (kind) => update({ kind, date: today() })), h('div', { class: 'gap' }), editorCards(store, view.kind)];
}

function sheetsScreen() {
  const kind = view.sheetKind;
  const pages = store.list.pages.filter((p) => p.kind === kind).map((p) => pageWith(p, () => true)).filter((p) => p.bands.length);
  const [side] = sheetSides(kind, view.sheetDate, store.calendar);
  const shown = pages.filter((p) => !view.skip.has(p.id));
  return [
    h('div', { class: 'tools' },
      kindChoice(kind, (k) => update({ sheetKind: k, sheetDate: today() })),
      stepper(side.title, (n) => update({ sheetDate: shiftSheets(kind, view.sheetDate, n, store.calendar) })),
      h('fieldset', {}, h('legend', {}, 'Pages'), pages.map((p) => checkbox(p.name, !view.skip.has(p.id), (on) => {
        view.skip[on ? 'delete' : 'add'](p.id);
        render();
      }))),
      checkbox('Leave out the stickers, to use paper ones', view.blank, (blank) => {
        view.blank = blank;
        $('paper').classList.toggle('blank', blank);
      }),
      kind === 'day' && holidayWarning([side.cols[0].start]),
      buttons(button('Print', () => print(), { main: true, disabled: !shown.length })),
      h('p', { class: 'hint' }, `A4 landscape, 100% or Actual size, no margins.${kind === 'day' ? ' Two-sided: flip on short edge.' : ''}`)),
    h('div', { id: 'paper', class: view.blank ? 'blank' : '' }, paperSheets(store, shown, view.sheetDate)
      .map((s) => h('div', { class: 'frame' }, s))),
  ];
}

const percent = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : '–');

/** A table: column names, then groups of rows. The first row of a group is its total. */
const table = (columns, groups) => h('table', {},
  h('thead', {}, h('tr', {}, h('td', {}), columns.map((c) => h('th', { scope: 'col' }, c)))),
  groups.map((rows) => h('tbody', {}, rows.map(([name, ...cells], i) => (
    h('tr', {}, h(i ? 'td' : 'th', { scope: i ? undefined : 'row' }, name), cells.map((c) => h('td', {}, String(c)))))))));

function statsScreen() {
  const { people } = store.settings;
  if (view.month && !store.stats().months.includes(view.month)) view.month = '';
  const { months, shared, personal } = store.stats(view.month);
  store.loadHolidays([...new Set([today(), store.settings.started].map((d) => d.slice(0, 4)))]);
  const each = (totals) => people.map((p) => totals[p.id]);
  const all = each(shared.total).reduce((a, b) => a + b, 0);
  return h('div', { class: 'narrow' },
    select('Month', [['', 'All months'], ...months.map((m) => [m, format(`${m}-01`, { month: 'long', year: 'numeric' })])],
      view.month, (month) => update({ month })),
    h('section', { class: 'card' }, h('h2', {}, 'Shared tasks'),
      all ? table(people.map((p) => p.name), [
        [['Stickers', ...each(shared.total)], ['Share', ...each(shared.total).map((n) => percent(n, all))]],
        ...[...shared.groups].map(([name, g]) => [[name, ...each(g.total)], ...g.tasks.map((t) => [t.text, ...each(t.total)])]),
      ]) : h('p', { class: 'empty' }, 'No stickers yet.')),
    people.map((p) => {
      const { done, met, due, groups } = personal[p.id];
      return groups.size > 0 && h('section', { class: 'card' }, h('h2', {}, `${p.name}: personal tasks`),
        table(['Done', 'Planned'], [
          [['Stickers', done, due], ['Reached', percent(met, due), '']],
          ...[...groups].map(([name, g]) => [[name, '', ''], ...g.tasks.map((t) => [t.text, t.done, t.due || '–'])]),
        ]));
    }));
}

function settingsScreen() {
  const { people, daysOff } = store.settings;
  return h('div', { class: 'narrow settings' },
    h('section', { class: 'card' }, h('h2', {}, 'People'), people.map((p, i) => h('div', { class: 'person' },
      sticker(people, p.id),
      h('input', {
        type: 'text',
        value: p.name,
        maxlength: '20',
        'aria-label': `Name ${i + 1}`,
        onchange: (e) => store.setPerson(p.id, { name: e.target.value.trim() || p.name }),
      }),
      button('Sticker', () => chooseSticker(store, p.id), { 'aria-label': `Choose a sticker for ${p.name}` })))),
    h('section', { class: 'card' }, h('h2', {}, 'Days off work'),
      countrySelect(),
      h('ul', { class: 'days' }, [...daysOff].sort().map((d) => h('li', {}, format(d, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }),
        button('Remove', () => store.setSettings({ daysOff: daysOff.filter((x) => x !== d) }))))),
      h('label', { class: 'field' }, 'Add a day', h('input', {
        type: 'date',
        onchange: (e) => e.target.value && !isDayOff(e.target.value, store.calendar)
          && store.setSettings({ daysOff: [...daysOff, e.target.value] }),
      }))),
    h('section', { class: 'card' }, h('h2', {}, 'Backup'),
      h('p', {}, store.lastBackup ? `Last saved ${new Date(store.lastBackup).toLocaleDateString('en-GB', { dateStyle: 'long' })}.`
        : 'Not saved yet.', ' The file holds your tasks and stickers, and anyone who opens it can read them.'),
      buttons(
        button('Save a backup', async () => {
          download(`Sticker tracker backup ${today()}.json`, JSON.stringify(store.backup()), 'application/json');
          await store.backupSaved();
        }, { main: true }),
        button('Restore a backup', restoreBackup))),
    h('section', { class: 'card' }, h('h2', {}, 'Import'),
      h('p', {}, 'Replaces all tasks with the ones in a task file. Tasks with the same name keep their stickers.'),
      buttons(button('Import a task file', importFile))));
}

// ---- drawing ----
function render({ focus } = {}) {
  const ready = Boolean(store.list);
  $('tabs').hidden = !ready;
  $('top').hidden = !ready || !['stick', 'sheets'].includes(view.screen);
  if (ready) {
    $('top').replaceChildren(...store.settings.people.map((p) => (
      h('button', { type: 'button', 'aria-pressed': String(p.id === store.me), onclick: () => store.setMe(p.id) },
        sticker(store.settings.people, p.id), p.name))),
    button('Sticker', () => chooseSticker(store, store.me), { 'aria-label': 'Choose your sticker' }));
    $('tabs').replaceChildren(...Object.entries(SCREENS).map(([id, name]) => h('button', {
      type: 'button',
      'aria-current': id === view.screen ? 'page' : undefined,
      onclick: () => {
        view.screen = id;
        render({ focus: true });
        scrollTo(0, 0);
      },
    }, name)));
  }
  const screen = !ready ? welcome : {
    stick: stickScreen, tasks: tasksScreen, stats: statsScreen, sheets: sheetsScreen, settings: settingsScreen,
  }[view.screen];
  $('main').replaceChildren(...[screen()].flat(Infinity).filter(Boolean));
  document.body.dataset.screen = ready ? view.screen : 'welcome';
  fitPaper();
  if (focus) $('main').focus({ preventScroll: true });
}

/** Scales the sheets to the window, but never so small that the circles can't be tapped. */
function fitPaper() {
  const paper = $('paper');
  if (paper) paper.style.setProperty('--zoom', Math.min(1.25, Math.max(0.7, (paper.clientWidth - 2) / 1122.6)));
}

store.addEventListener('change', (e) => {
  if (e.detail === 'marks') updateMarks();
  else render();
});

function updateMarks() {
  refreshCircles(store, $('main'));
  for (const el of document.querySelectorAll('.sheet u')) {
    const key = el.parentElement.querySelector('[data-key]')?.dataset.key;
    el.textContent = store.marks.get(key)?.n || '';
  }
  for (const li of document.querySelectorAll('.card li')) {
    const id = li.querySelector('[data-key]')?.dataset.key.split('|')[0];
    const task = store.byId.get(id)?.task;
    if (!task?.write) continue;
    const text = store.marks.get(li.querySelector('[data-key]').dataset.key)?.n || task.note;
    li.querySelector('.note')?.remove();
    if (text) li.querySelector('.text').append(h('div', { class: 'note' }, text));
  }
}

listenForTaps(store, $('main'), ask);
addEventListener('resize', fitPaper);
// Move on to the new day when the app was left open overnight
let lastDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || today() === lastDay) return;
  if (view.date === lastDay) view.date = today();
  lastDay = today();
  render();
});
navigator.storage?.persist?.();
render();
loadCountries();
