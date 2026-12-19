import {
  button, buttons, checkbox, choice, dialog, download, message, pickFile, select, stepper, sticker, taskLabel,
} from './components.js';
import {
  KINDS, format, isDayOff, periodLabel, periodStart, sheetSides, shiftPeriod, shiftSheets, today,
} from './dates.js';
import { h, heading } from './dom.js';
import { paperSheets } from './paper.js';
import { circle, listenForTaps, refreshCircles } from './stickers.js';
import { Store, openBrowserStorage } from './store.js';
import { pagesOf } from './tasks.js';

const $ = (id) => document.getElementById(id);
const KIND_NAMES = { day: 'Day', week: 'Week', month: 'Month', season: 'Season' };
const SCREENS = { stick: 'Stick', sheets: 'Print', count: 'Count', settings: 'Settings' };

const store = new Store(await openBrowserStorage());
await store.load();

const view = {
  screen: 'stick', kind: 'day', date: today(), sheetKind: 'day', sheetDate: today(), skip: new Set(), blank: false, month: '',
};

function update(changes) {
  Object.assign(view, changes);
  render();
}

const ask = () => dialog({ title: 'What was it?', input: true, ok: 'Stick' });

async function loadList(text) {
  const errors = await store.setList(text);
  if (errors.length) await message('This list has a problem', errors.slice(0, 5).join('\n'));
  return !errors.length;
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
    h('p', {}, 'Choose your own task file to begin. It is read on this device and is not sent anywhere.'),
    countrySelect(),
    buttons(
      button('Choose a task file', () => pickFile('.txt,text/plain', loadList), { main: true }),
      button('Try the example', async () => loadList(await (await fetch('example-tasks.txt')).text())),
      button('Restore a backup', restoreBackup)));
}

function stickScreen() {
  const start = periodStart(view.kind, view.date, store.calendar);
  const period = periodLabel(view.kind, start);
  const current = periodStart(view.kind, today(), store.calendar);
  const pages = pagesOf(store.tasks.sheets, view.kind);
  return [
    choice('Show', KINDS.map((k) => [k, KIND_NAMES[k]]), view.kind, (kind) => update({ kind, date: today() })),
    stepper(period, (n) => update({ date: shiftPeriod(view.kind, start, n) }),
      start !== current && button(view.kind === 'day' ? 'Today' : 'Now', () => update({ date: today() }))),
    pages.some((p) => p.bands.some((b) => b.rows.some((r) => r.repeat === 'weekdays'))) && holidayWarning([start]),
    !pages.length && h('p', { class: 'empty' }, 'No tasks here.'),
    h('div', { class: 'cards' }, pages.map((page) => h('section', { class: 'card' },
      h('h2', {}, heading(page.name)),
      page.bands.map((band) => [
        band.label && h('h3', {}, band.label),
        h('ul', {}, band.rows.map(({ row, repeat }) => {
          const written = row.write && store.marks.get(`${row.id}|${start}|0`)?.n;
          return h('li', {}, taskLabel(row, written || row.note),
            h('div', { class: 'circles' }, Array.from({ length: row.times }, (_, slot) => (
              circle(store, { row, repeat, start, slot, period })))));
        })),
      ])))),
  ];
}

function sheetsScreen() {
  const kind = view.sheetKind;
  const pages = pagesOf(store.tasks.sheets, kind);
  const [side] = sheetSides(kind, view.sheetDate, store.calendar);
  const shown = pages.filter((p) => !view.skip.has(p.name));
  return [
    h('div', { class: 'tools' },
      choice('Sheets', KINDS.map((k) => [k, KIND_NAMES[k]]), kind, (k) => update({ sheetKind: k, sheetDate: today() })),
      stepper(side.title, (n) => update({ sheetDate: shiftSheets(kind, view.sheetDate, n, store.calendar) })),
      h('fieldset', {}, h('legend', {}, 'Pages'), pages.map((p) => checkbox(p.name, !view.skip.has(p.name), (on) => {
        view.skip[on ? 'delete' : 'add'](p.name);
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

function countScreen() {
  const { people } = store.settings;
  const all = store.count();
  const months = [...all.months].sort().reverse();
  if (!months.includes(view.month)) view.month = '';
  const count = view.month ? store.count(view.month) : all;
  const sum = people.reduce((n, p) => n + count.total[p.id], 0);
  const line = (name, totals, tag = 'th') => h('tr', {}, h(tag, { scope: 'row' }, name), people.map((p) => h('td', {}, totals[p.id])));
  return h('div', { class: 'narrow' },
    h('h1', {}, heading('Sticker count')),
    select('Month', [['', 'All months'], ...months.map((m) => [m, format(`${m}-01`, { month: 'long', year: 'numeric' })])],
      view.month, (month) => update({ month })),
    h('table', {},
      h('thead', {}, h('tr', {}, h('td', {}), people.map((p) => h('th', { scope: 'col' }, p.name)))),
      h('tbody', { class: 'totals' }, line('All stickers', count.total),
        h('tr', {}, h('th', { scope: 'row' }, 'Share'), people.map((p) => h('td', {}, sum ? `${Math.round((100 * count.total[p.id]) / sum)}%` : '–')))),
      [...new Set([...store.tasks.sheets.map((s) => s.category), ...count.categories.keys()])].map((category) => {
        const totals = count.categories.get(category);
        if (!totals) return null;
        return h('tbody', {}, line(category, totals),
          store.tasks.sheets.filter((s) => s.category === category).flatMap((s) => s.rows)
            .filter((r) => count.tasks.has(r.id)).map((r) => line(r.text, count.tasks.get(r.id), 'td')));
      })),
    !sum && h('p', { class: 'empty' }, 'No stickers yet.'));
}

function settingsScreen() {
  const { people, daysOff } = store.settings;
  const text = h('textarea', { rows: 16, spellcheck: 'false', 'aria-label': 'Task list' });
  text.value = store.list.text;
  return h('div', { class: 'narrow settings' },
    h('h1', {}, heading('Settings')),
    h('section', {}, h('h3', {}, 'People'), people.map((p, i) => h('label', { class: 'field' },
      sticker(people, p.id),
      h('input', {
        type: 'text',
        value: p.name,
        maxlength: '20',
        'aria-label': `Name ${i + 1}`,
        onchange: (e) => store.setSettings({
          people: people.map((q) => (q.id === p.id ? { ...q, name: e.target.value.trim() || p.name } : q)),
        }),
      })))),
    h('section', {}, h('h3', {}, 'Days off work'),
      countrySelect(),
      h('ul', { class: 'days' }, [...daysOff].sort().map((d) => h('li', {}, format(d, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }),
        button('Remove', () => store.setSettings({ daysOff: daysOff.filter((x) => x !== d) }))))),
      h('label', { class: 'field' }, 'Add a day', h('input', {
        type: 'date',
        onchange: (e) => e.target.value && !isDayOff(e.target.value, store.calendar)
          && store.setSettings({ daysOff: [...daysOff, e.target.value] }),
      }))),
    h('section', {}, h('h3', {}, 'Task list'), text,
      buttons(
        button('Save list', async () => {
          if (await loadList(text.value)) await message('List saved');
        }, { main: true }),
        button('Upload a file', () => pickFile('.txt,text/plain', loadList)),
        button('Download', () => download('Tasks.txt', store.list.text, 'text/plain')))),
    h('section', {}, h('h3', {}, 'Backup'),
      h('p', {}, store.lastBackup ? `Last saved ${new Date(store.lastBackup).toLocaleDateString('en-GB', { dateStyle: 'long' })}.`
        : 'Not saved yet.', ' The file holds your tasks and stickers, and anyone who opens it can read them.'),
      buttons(
        button('Save a backup', async () => {
          download(`Sticker tracker backup ${today()}.json`, JSON.stringify(store.backup()), 'application/json');
          await store.backupSaved();
        }, { main: true }),
        button('Restore a backup', restoreBackup))));
}

// ---- putting it on the page ----
function render({ focus } = {}) {
  const ready = Boolean(store.list);
  $('top').hidden = $('tabs').hidden = !ready;
  if (ready) {
    $('top').replaceChildren(h('span', {}, 'Sticking as'), ...store.settings.people.map((p) => (
      h('button', { type: 'button', 'aria-pressed': String(p.id === store.me), onclick: () => store.setMe(p.id) },
        sticker(store.settings.people, p.id), p.name))));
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
    stick: stickScreen, sheets: sheetsScreen, count: countScreen, settings: settingsScreen,
  }[view.screen];
  $('main').replaceChildren(...[screen()].flat().filter(Boolean));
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
    const row = store.tasks.byId.get(id)?.row;
    if (!row?.write) continue;
    const text = store.marks.get(li.querySelector('[data-key]').dataset.key)?.n || row.note;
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
