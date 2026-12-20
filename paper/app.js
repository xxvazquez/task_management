// The task editor and the printed sheets. Everything is kept in this browser and, once signed in, shared.
import { format, today } from '../demo/js/dates.js';
import { h } from '../demo/js/dom.js';
import { connect } from '../demo/js/firebase.js';
import { Holidays } from '../demo/js/holidays.js';
import { iconFor } from '../demo/js/icons.js';
import { setPages, setTitle } from './sheets.js';
import { Sync } from './sync.js';
import {
  DAY_NAMES, KIND_OF, KINDS, newTask, pagesOf, parse, printSets, sheetsOf, write,
} from './tasks.js';

const $ = (id) => document.getElementById(id);
/** Anyone who can read the database could try passwords offline, so short ones aren't allowed. */
const PASSWORD_LENGTH = 12;
const KIND_NAMES = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', seasonal: 'Seasonal' };
const REPEAT_NAMES = {
  daily: 'every day', weekdays: 'workdays', weekly: 'every week', monthly: 'every month', quarterly: 'every 3 months', 'twice-yearly': 'every 6 months',
};

// ---- storage: the list in localStorage, the password keys in IndexedDB (they can't be read out of there) ----

const DB = await new Promise((resolve, reject) => {
  const open = indexedDB.open('paper-tracker', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kv');
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
const run = (mode, action) => new Promise((resolve, reject) => {
  const tx = DB.transaction('kv', mode);
  const request = action(tx.objectStore('kv'));
  tx.oncomplete = () => resolve(request.result);
  tx.onerror = () => reject(tx.error);
});
const storage = {
  get: (_, key) => run('readonly', (s) => s.get(key)),
  set: (_, key, value) => run('readwrite', (s) => s.put(value, key)),
  delete: (_, key) => run('readwrite', (s) => s.delete(key)),
};

const read = (key, fallback) => JSON.parse(localStorage.getItem(`paper/${key}`) ?? 'null') ?? fallback;
const keep = (key, value) => localStorage.setItem(`paper/${key}`, JSON.stringify(value));

const local = {
  doc: read('doc', null),
  unsent: read('unsent', false),
  base: read('base', ''),
  keys: await storage.get('kv', 'keys'),
  async save(doc, unsent) {
    Object.assign(this, { doc, unsent });
    keep('doc', doc);
    keep('unsent', unsent);
  },
  async setBase(id) {
    this.base = id;
    keep('base', id);
  },
  async setKeys(keys) {
    this.keys = keys;
    await (keys ? storage.set('kv', 'keys', keys) : storage.delete('kv', 'keys'));
  },
};

const holidays = new Holidays(storage);
const known = await fetch('demo/icons.svg').then((r) => r.text())
  .then((svg) => [...svg.matchAll(/<symbol id="(?!px-)([^"]+)"/g)].map((m) => m[1]), () => []);
const knownSet = new Set(known);
/** A task's or a page's icon: the one chosen, if it exists, or one that fits its words. */
const iconOf = (item) => (knownSet.has(item.icon) ? item.icon
  : iconFor({ text: item.text ?? item.name }) || (item.sections ? iconOf(item.sections[0]?.rows[0]?.task || { text: '' }) : ''));

// ---- the list ----

let model = parse(local.doc?.text || '');
const settings = () => local.doc?.settings || { country: '', started: today() };
const history = { back: [], forward: [] };

/** Every change goes through here: saved on this device, sent, and undoable. */
async function commit(text = write(model), newSettings = settings()) {
  const before = local.doc;
  if (before && before.text === text && before.settings === newSettings) return;
  if (before) history.back.push(before);
  if (history.back.length > 200) history.back.shift();
  history.forward = [];
  await apply({ text, settings: newSettings });
}

/** Reads the list again. The selected task stays selected when it has moved within its group. */
function reload(text) {
  const { selected } = view;
  const name = sheetsOf(model)[selected?.group]?.tasks[selected.index]?.text;
  model = parse(text);
  const tasks = sheetsOf(model)[selected?.group]?.tasks;
  if (!tasks || tasks[selected.index]?.text === name) return;
  const index = tasks.findIndex((t) => t.text === name);
  if (index >= 0) selected.index = index;
}

async function apply(doc) {
  reload(doc.text);
  await local.save(doc, true);
  sync.send();
  render();
}

async function undo(from, to) {
  if (!from.length || !local.doc) return;
  to.push(local.doc);
  await apply(from.pop());
}

const sync = new Sync(local, () => connect('spaces/paper'), (theirs) => choice(
  'Changed on both devices',
  'The list was changed on the other device too, before this one could send its changes.',
  [['Use theirs', true], ['Keep mine', false]],
  theirs,
));
sync.addEventListener('change', () => render());
sync.addEventListener('received', () => {
  reload(local.doc.text);
  render();
});

// ---- view ----

const view = {
  screen: local.doc ? 'page' : 'start', page: '', month: today().slice(0, 7), fromHalf: null, skip: new Set(), textDraft: null, problems: [],
  selected: null, // { group, index }: the task shown in the details
};

function go(changes) {
  Object.assign(view, changes);
  if (menuOpen()) {
    showMenu(false);
    $('main').focus();
  }
  if (detailsOpen()) showDetails(false);
  render();
  $('main').scrollTo?.(0, 0);
  window.scrollTo(0, 0);
}

// In a narrow window the pages are behind the Menu button
const menuOpen = () => document.body.classList.contains('menu-open');

function showMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('menu').setAttribute('aria-expanded', open);
  $('main').inert = open;
  if (open) ($('nav').querySelector('[aria-current]') || $('nav').querySelector('button'))?.focus();
}

// The details are beside the tasks in a wide window; in others they open over them
const besideTasks = matchMedia('(min-width: 1160px)');
const detailsOpen = () => document.body.classList.contains('details-open');

function showDetails(open) {
  const over = open && !besideTasks.matches;
  document.body.classList.toggle('details-open', over);
  for (const el of [$('side'), document.querySelector('.work')]) el.inert = over;
  if (open) $('details').focus({ preventScroll: true });
  else document.querySelector('.task.selected .more')?.focus();
}

const pageKey = (page) => `${page.kind}/${page.name}`;

/** Options are [label, value, safe]. The first is the default; Escape gives the safe one, or else the last. */
function choice(title, text, options) {
  return new Promise((resolve) => {
    const dialog = $('dialog');
    dialog.replaceChildren(h('h2', {}, title), h('p', {}, text), h('div', { class: 'buttons' },
      options.map(([label, value], i) => h('button', { class: `btn ${i ? '' : 'primary'}`, onclick: () => { dialog.close(); resolve(value); } }, label))));
    dialog.oncancel = () => resolve((options.find(([, , safe]) => safe) || options.at(-1))[1]);
    dialog.showModal();
  });
}

/** Asks before an empty text takes the place of a list. */
const mayReplace = async (text) => !!text.trim() || !local.doc?.text.trim()
  || choice('Empty the list?', 'There is nothing in the new one. Every task would be removed.', [['Keep the list', false, true], ['Empty it', true]]);

const iconEl = (name, file = 'demo/icons.svg') => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `${file}#${name}`);
  svg.append(use);
  return svg;
};
/** The app's own icons, apart from the pictures tasks can have. */
const ui = (name) => iconEl(name, 'paper/icons.svg');

function pickIcon(task) {
  const dialog = $('dialog');
  const pick = (name) => {
    dialog.close();
    task.icon = name;
    commit();
  };
  dialog.replaceChildren(
    h('h2', {}, `Picture for “${task.text}”`),
    h('div', { class: 'icons' },
      h('button', { class: `tile ${task.icon ? '' : 'on'}`, onclick: () => pick(''), title: 'Chosen by its words' }, iconEl(iconOf({ text: task.text })), h('small', {}, 'auto')),
      known.map((name) => h('button', { class: `tile ${task.icon === name ? 'on' : ''}`, onclick: () => pick(name), title: name }, iconEl(name), h('small', {}, name)))),
    h('div', { class: 'buttons' }, h('button', { class: 'btn', onclick: () => dialog.close() }, 'Cancel')),
  );
  dialog.oncancel = null;
  dialog.showModal();
}

// ---- screens ----

function nav(pages) {
  const link = (label, icon, changes, current, extra) => h('button', {
    class: 'nav-link', 'aria-current': current ? 'page' : null, onclick: () => go(changes),
  }, icon, h('span', { class: 'label' }, label), extra);
  const groups = KINDS.map((kind) => {
    const list = pages.filter((p) => p.kind === kind);
    if (!list.length) return null;
    return h('div', { class: 'nav-group' }, h('h2', {}, KIND_NAMES[kind]),
      list.map((p) => link(p.name, iconEl(iconOf(p)), { screen: 'page', page: pageKey(p) }, view.screen === 'page' && view.page === pageKey(p),
        h('span', { class: 'count' }, String(p.sections.reduce((n, s) => n + s.rows.length, 0))))));
  });
  return [
    groups,
    h('div', { class: 'nav-group' }, h('h2', {}, 'More'),
      link('Print', ui('print'), { screen: 'print' }, view.screen === 'print'),
      link('Task file', ui('file'), { screen: 'text', textDraft: null, problems: [] }, view.screen === 'text'),
      link('Setup', ui('settings'), { screen: 'setup' }, view.screen === 'setup')),
  ];
}

/** A field for a task's name or note, in the list and in the details. */
function taskField(tag, task, prop, key, props) {
  return h(tag, {
    ...props,
    'data-key': key,
    value: tag === 'input' ? task[prop] : null,
    onkeydown: (e) => {
      if (tag !== 'textarea' || e.key !== 'Enter') return;
      e.preventDefault(); // a name or a note is one line in the task file
      e.target.blur();
    },
    onchange: (e) => {
      const value = e.target.value.replace(/\s+/g, ' ').trim();
      if (prop === 'text' && !value) {
        e.target.value = task.text;
        return;
      }
      task[prop] = value;
      later(() => commit());
    },
  }, tag === 'textarea' && task[prop]);
}

/** [0, 1, 2, 3, 4] -> 'mon–fri', [0, 2] -> 'mon, wed' */
const daysLabel = (days) => (days.length > 2 && days.at(-1) - days[0] === days.length - 1
  ? `${DAY_NAMES[days[0]]}–${DAY_NAMES[days.at(-1)]}` : days.map((d) => DAY_NAMES[d]).join(', '));

const circles = (times) => h('span', { class: 'circles' }, Array.from({ length: times }, () => h('i')));

function taskRow(task, sheet, group, index) {
  const key = `${group}/${index}`;
  const chosen = () => select(group, index);
  return h('li', {
    class: 'task',
    'data-row': key,
    onfocusin: chosen,
    onclick: (e) => {
      chosen();
      if (!e.target.closest('input, .pic')) showDetails(true);
    },
  },
  h('button', { class: `pic ${iconOf(task) && (knownSet.has(task.icon) || !task.icon) ? '' : 'missing'}`, title: 'Choose the picture', onclick: () => pickIcon(task) }, iconEl(iconOf(task))),
  h('div', { class: 'words' },
    taskField('input', task, 'text', `${key}/text`, { class: 'name', 'aria-label': 'Task' }),
    h('div', { class: 'meta' },
      taskField('input', task, 'note', `${key}/note`, { class: 'note', placeholder: 'Add a note', 'aria-label': 'Small note (a time, an amount)' }),
      task.times > 1 && h('span', { class: 'pill', title: 'Circles' }, `×${task.times}`),
      KIND_OF[sheet.repeat] === 'daily' && task.days.length < 7 && h('span', { class: 'pill days-text' }, daysLabel(task.days)))),
  h('button', { class: 'icon-btn more', title: 'Details', 'aria-label': `Details of ${task.text}` }, ui('more')));
}

/** Everything about the selected task, next to the list. */
function taskDetails(all, { group, index }) {
  const sheet = all[group];
  const task = sheet.tasks[index];
  const prop = (icon, label, control) => h('div', { class: 'prop' }, ui(icon), h('span', {}, label), control);
  const button = (icon, label, disabled, onclick) => h('button', {
    class: 'icon-btn', title: label, 'aria-label': label, 'data-key': `details/${icon}`, disabled, onclick,
  }, ui(icon));
  const times = (by) => () => {
    task.times += by;
    commit();
  };
  /** Takes the task out of its place and puts it in another one. */
  const moveTo = (target, at) => {
    sheet.tasks.splice(index, 1);
    target.tasks.splice(at, 0, task);
    view.selected = { group: all.indexOf(target), index: at };
    commit();
  };
  return [
    h('div', { class: 'details-head' },
      taskField('textarea', task, 'text', 'details/text', { rows: 1, 'aria-label': 'Task' }),
      h('button', { class: 'icon-btn close', title: 'Close', 'aria-label': 'Close', onclick: () => showDetails(false) }, ui('close'))),
    h('div', { class: 'props' },
      prop('repeat', 'Repeats', h('span', { class: 'pill' }, REPEAT_NAMES[sheet.repeat])),
      prop('picture', 'Picture', h('button', { class: 'btn', 'data-key': 'details/picture', onclick: () => pickIcon(task) },
        knownSet.has(iconOf(task)) && iconEl(iconOf(task)), 'Change')),
      prop('circles', 'Circles', h('div', { class: 'stepper' },
        button('minus', 'Fewer circles', task.times <= 1, times(-1)), circles(task.times), button('plus', 'More circles', task.times >= 3, times(1)))),
      all.length > 1 && prop('group', 'Group', h('select', {
        class: 'input', 'aria-label': 'Move to another group', 'data-key': 'details/group',
        onchange: (e) => {
          const target = all[Number(e.target.value)];
          moveTo(target, target.tasks.length);
        },
      }, all.map((s, n) => h('option', { value: String(n), selected: s === sheet }, `${s.title} · ${s.subtitle}`)))),
      prop('order', 'Order', h('div', { class: 'stepper' },
        button('up', 'Up', index === 0, () => moveTo(sheet, index - 1)),
        button('down', 'Down', index === sheet.tasks.length - 1, () => moveTo(sheet, index + 1)))),
      KIND_OF[sheet.repeat] === 'daily' && [
        h('div', { class: 'prop-label' }, ui('days'), 'Days'),
        h('div', { class: 'days', role: 'group', 'aria-label': 'Days it is on' }, DAY_NAMES.map((d, n) => h('button', {
          class: `day ${task.days.includes(n) ? 'on' : ''}`, title: d, 'aria-pressed': String(task.days.includes(n)), 'data-key': `details/${d}`,
          onclick: () => {
            const days = task.days.includes(n) ? task.days.filter((x) => x !== n) : [...task.days, n].sort();
            if (!days.length) return;
            task.days = days;
            commit();
          },
        }, 'MTWTFSS'[n])))]),
    h('label', { class: 'details-note' }, h('span', { class: 'prop-label' }, ui('file'), 'Note'),
      taskField('textarea', task, 'note', 'details/note', { class: 'input', rows: 3, placeholder: 'A time, an amount…' })),
    h('button', {
      class: 'btn quiet del',
      onclick: () => {
        sheet.tasks.splice(index, 1);
        if (detailsOpen()) showDetails(false);
        commit();
      },
    }, 'Remove task'),
  ];
}

function select(group, index) {
  if (view.selected?.group === group && view.selected.index === index) return;
  view.selected = { group, index };
  showSelected();
}

/** Marks the selected task in the list and fills in its details. With none selected here, that is the first one. */
function showSelected() {
  const rows = [...document.querySelectorAll('.task')];
  const all = sheetsOf(model);
  const { group, index } = view.selected || {};
  // after removing the last task of a group, the one before it
  const key = `${group}/${Math.min(index, (all[group]?.tasks.length ?? 0) - 1)}`;
  const row = rows.find((el) => el.dataset.row === key) || rows[0];
  for (const el of rows) el.classList.toggle('selected', el === row);
  document.querySelector('.app').classList.toggle('with-details', !!row);
  if (!row) {
    if (detailsOpen()) showDetails(false);
    $('details').replaceChildren();
    return;
  }
  const [g, i] = row.dataset.row.split('/').map(Number);
  view.selected = { group: g, index: i };
  $('details').replaceChildren(...taskDetails(all, view.selected));
}

function pageScreen(pages) {
  const page = pages.find((p) => pageKey(p) === view.page) || pages[0];
  if (!page) {
    return h('div', { class: 'empty' }, h('h1', {}, 'No tasks yet'),
      h('p', {}, 'Add groups of tasks in the task file, or import one in Setup.'),
      h('button', { class: 'btn primary', onclick: () => go({ screen: 'text' }) }, 'Open the task file'));
  }
  view.page = pageKey(page);
  const all = sheetsOf(model);
  const kinds = KINDS.filter((kind) => pages.some((p) => p.kind === kind));
  return h('div', { class: 'content-inner' },
    h('div', { class: 'page-head' }, h('h1', {}, page.name),
      h('p', {}, format(today(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), page.print && ` · prints as ${page.print}`),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Kinds of page' }, kinds.map((kind) => h('button', {
        class: 'chip', 'aria-current': kind === page.kind ? 'true' : null,
        onclick: () => kind !== page.kind && go({ page: pageKey(pages.find((p) => p.kind === kind)) }),
      }, KIND_NAMES[kind])))),
    page.sections.map(({ band }) => {
      // from the whole list, so a group with no tasks yet still shows and can get some
      const sheets = all.filter((s) => (s.page || s.title) === page.name && KIND_OF[s.repeat] === page.kind && s.band === band);
      return h('section', { class: 'section' },
        band && h('h2', {}, band),
        sheets.map((sheet) => {
          const group = all.indexOf(sheet);
          const count = sheet.tasks.length;
          return h('div', { class: 'group' },
            h('div', { class: 'box' },
              h('div', { class: 'box-head' },
                h('div', {}, h('h3', {}, sheet.title), h('p', {}, [sheet.subtitle, REPEAT_NAMES[sheet.repeat]].filter(Boolean).join(' · '))),
                h('span', {}, `${count} task${count === 1 ? '' : 's'}`)),
              h('ul', { class: 'task-list' }, sheet.tasks.map((t, i) => taskRow(t, sheet, group, i)))),
            h('button', {
              class: 'btn primary add',
              onclick: () => {
                sheet.tasks.push(newTask('New task'));
                view.selected = { group, index: count };
                commit().then(() => document.querySelector(`[data-key="${group}/${count}/text"]`)?.select());
              },
            }, ui('plus'), 'Add task'));
        }));
    }),
    page.others > 0 && h('p', { class: 'hint' }, `Ends with ${page.others} “other” row${page.others > 1 ? 's' : ''} to write in.`));
}

/** Prints one set on its own. Browsers offer the page title as the PDF's name, so it becomes the set's. */
function saveAsPdf(set, name) {
  const title = document.title;
  document.body.classList.add('print-one');
  set.classList.add('printing');
  document.title = name;
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('print-one');
    set.classList.remove('printing');
    document.title = title;
  }, { once: true });
  window.print();
}

async function printScreen(pages) {
  const s = settings();
  const month = `${view.month}-01`;
  const isThisMonth = view.month === today().slice(0, 7);
  const fromHalf = view.fromHalf ?? (isThisMonth && Number(today().slice(8)) > 16);
  const sets = printSets(pages.filter((p) => p.sections.some((x) => x.rows.length)));
  if (s.country) {
    const years = [...new Set([month.slice(0, 4), String(Number(month.slice(0, 4)) + 1)])];
    await holidays.load(s.country, years).catch(() => {});
  }
  const isHoliday = (iso) => holidays.has(s.country, iso);
  const options = { started: s.started, fromHalf, isHoliday, iconOf };
  const chosen = sets.filter((set) => !view.skip.has(set.name));
  const sheets = chosen.map((set) => h('div', { class: 'set' },
    h('div', { class: 'set-head' },
      h('h2', { class: 'set-name' }, setTitle(set, month, options)),
      h('button', { class: 'btn', onclick: (e) => saveAsPdf(e.target.closest('.set'), setTitle(set, month, options)) }, 'Save as PDF')),
    Object.assign(h('div', { class: 'sheets' }), { innerHTML: setPages(set, month, options).join('') })));
  return h('div', { class: 'content-inner wide' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Print')),
    h('div', { class: 'print-controls' },
      h('label', { class: 'field' }, 'Month', h('input', {
        class: 'input', type: 'month', value: view.month, onchange: (e) => e.target.value && go({ month: e.target.value, fromHalf: null }),
      })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: fromHalf, onchange: (e) => go({ fromHalf: e.target.checked }) }),
        'Daily sheets from the 17th only'),
      h('div', { class: 'sets' }, sets.map((set) => h('label', { class: 'check' }, h('input', {
        type: 'checkbox',
        checked: !view.skip.has(set.name),
        onchange: (e) => {
          view.skip[e.target.checked ? 'delete' : 'add'](set.name);
          render();
        },
      }), set.name))),
      h('button', { class: 'btn primary', onclick: () => window.print(), disabled: !chosen.length }, ui('print'), 'Print')),
    h('p', { class: 'hint' }, 'Print at 100% / Actual size, never “Fit to page”. Daily sheets: two-sided, flip on short edge',
      fromHalf ? ' (from the 17th: one-sided).' : '.', ' Weekly, monthly and seasonal: one-sided.',
      s.country ? '' : ' Choose your country in Setup to cross out bank holidays on workday tasks.'),
    h('div', { id: 'print' }, sheets));
}

function textScreen() {
  const draft = view.textDraft ?? local.doc?.text ?? '';
  // a textarea takes its text from inside it: a value attribute does nothing
  const area = h('textarea', { class: 'input file', 'aria-label': 'Task file', spellcheck: false, oninput: (e) => { view.textDraft = e.target.value; } }, draft);
  return h('div', { class: 'content-inner wide' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Task file'),
      h('p', {}, 'Every task, group and page in one text. How it is written is explained in ', h('a', { href: 'example-tasks.txt', target: '_blank' }, 'the example'), '.')),
    view.problems.length > 0 && h('ul', { class: 'problems' }, view.problems.map(([n, text]) => h('li', {}, `Line ${n}: ${text}`))),
    area,
    h('div', { class: 'buttons' },
      h('button', {
        class: 'btn primary',
        onclick: async () => {
          const text = area.value;
          const { problems } = parse(text);
          if (problems.length) {
            go({ textDraft: text, problems });
            return;
          }
          if (!await mayReplace(text)) return;
          view.textDraft = null;
          view.problems = [];
          await commit(text);
          render(); // saving the same text again changes nothing, but old problems should still go
        },
      }, 'Save'),
      h('button', { class: 'btn', onclick: () => go({ textDraft: null, problems: [] }) }, 'Undo my typing')));
}

function syncPanel() {
  const { state, problem, email, isNew } = sync;
  if (state === 'password') {
    let password = '';
    let again = '';
    const submit = async (e) => {
      e.preventDefault();
      const shown = e.target.querySelector('.problem');
      if (isNew && password !== again) {
        shown.textContent = 'The two passwords are different.';
        return;
      }
      shown.textContent = await sync.unlock(password);
    };
    return h('form', { class: 'card', onsubmit: submit },
      h('h2', {}, isNew ? 'Choose a shared password' : 'The shared password'),
      h('p', {}, isNew
        ? `The list is locked with it before it leaves this device. Both of you use the same one. At least ${PASSWORD_LENGTH} characters; it can’t be recovered or changed later.`
        : `Signed in as ${email}. Type the password you both use.`),
      h('input', {
        class: 'input', type: 'password', autocomplete: isNew ? 'new-password' : 'current-password', minLength: isNew ? PASSWORD_LENGTH : 1, maxLength: 200, required: true,
        'aria-label': 'Password', oninput: (e) => { password = e.target.value; },
      }),
      isNew && h('input', {
        class: 'input', type: 'password', autocomplete: 'new-password', maxLength: 200, required: true, 'aria-label': 'Password again', placeholder: 'Again',
        oninput: (e) => { again = e.target.value; },
      }),
      h('p', { class: 'problem' }),
      h('div', { class: 'buttons' }, h('button', { class: 'btn primary' }, isNew ? 'Set the password' : 'Open'), h('button', { class: 'btn', type: 'button', onclick: () => sync.stop() }, 'Cancel')));
  }
  return h('section', { class: 'card' }, h('h2', {}, 'Share between devices'),
    state === 'on' ? [h('p', {}, `Signed in as ${sync.email}. Changes are shared as soon as they are made.`),
      h('div', { class: 'buttons' }, h('button', { class: 'btn', onclick: () => sync.stop() }, 'Stop sharing on this device'))]
      : [h('p', {}, 'Sign in with Google to have the same list on every device. It is locked with your shared password first.'),
        problem && h('p', { class: 'problem' }, problem),
        h('div', { class: 'buttons' }, h('button', { class: 'btn primary', disabled: state === 'connecting', onclick: () => sync.signIn() },
          state === 'connecting' ? 'Connecting…' : 'Sign in with Google'))]);
}

async function setupScreen() {
  const s = settings();
  const countries = await holidays.countries().catch(() => (s.country ? [[s.country, s.country]] : []));
  return h('div', { class: 'content-inner' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Setup')),
    syncPanel(),
    h('section', { class: 'card' }, h('h2', {}, 'Sheets'),
      h('label', { class: 'field' }, 'Country, for bank holidays on workday tasks', h('select', {
        class: 'input',
        onchange: (e) => commit(local.doc?.text, { ...s, country: e.target.value }),
      }, h('option', { value: '' }, 'None'), countries.map(([code, name]) => h('option', { value: code, selected: code === s.country }, name)))),
      h('label', { class: 'field' }, 'Started on (weekly sheets hold 15 weeks and yearly ones 12 months from here)', h('input', {
        class: 'input', type: 'date', value: s.started, onchange: (e) => e.target.value && commit(local.doc?.text, { ...s, started: e.target.value }),
      }))),
    h('section', { class: 'card' }, h('h2', {}, 'Task file'),
      h('p', {}, 'Bring in a whole list at once, or save a copy.'),
      h('div', { class: 'buttons' },
        h('button', { class: 'btn', onclick: importFile }, 'Import a task file'),
        h('button', { class: 'btn', onclick: () => saveFile(), disabled: !local.doc }, 'Save a copy'))));
}

function importFile() {
  const input = h('input', { type: 'file', accept: '.txt,text/plain' });
  input.onchange = async () => {
    const text = await input.files[0]?.text();
    if (text === undefined) return;
    const { problems } = parse(text);
    if (problems.length) {
      go({ screen: 'text', textDraft: text, problems });
      return;
    }
    if (!await mayReplace(text)) return;
    await commit(text, settings());
    go({ screen: 'page', page: '' });
  };
  input.click();
}

function saveFile() {
  const link = h('a', { href: URL.createObjectURL(new Blob([local.doc.text], { type: 'text/plain' })), download: `Tasks ${today()}.txt` });
  link.click();
  URL.revokeObjectURL(link.href);
}

function startScreen() {
  return h('div', { class: 'empty' }, h('h1', {}, 'Habit & cleaning sheets'),
    h('p', {}, 'Keep your tasks here, then print them as sheets for 8 mm stickers.'),
    h('div', { class: 'buttons' },
      h('button', { class: 'btn primary', onclick: async () => { await commit(await (await fetch('example-tasks.txt')).text()); go({ screen: 'page' }); } }, 'Try the example'),
      h('button', { class: 'btn', onclick: () => { importFile(); } }, 'Import a task file'),
      h('button', { class: 'btn', onclick: () => go({ screen: 'setup' }) }, 'Sign in to a shared list')));
}

let rendering = 0;
async function render() {
  const n = ++rendering;
  const pages = pagesOf(model);
  const focus = document.activeElement?.dataset?.key;
  const screen = !local.doc && view.screen !== 'setup' ? startScreen()
    : view.screen === 'print' ? await printScreen(pages)
      : view.screen === 'text' ? textScreen()
        : view.screen === 'setup' ? await setupScreen()
          : pageScreen(pages);
  if (n !== rendering) return; // a newer one is on its way
  $('nav').replaceChildren(...nav(pages).flat().filter(Boolean));
  $('main').replaceChildren(screen);
  showSelected();
  const shared = {
    on: local.unsent ? 'Sending…' : 'Shared', connecting: 'Connecting…', password: 'Waiting for the shared password',
    error: `Saved on this device only. ${sync.problem}`,
  }[sync.state];
  $('state').textContent = shared || (local.doc ? 'Saved on this device' : '');
  $('state').classList.toggle('bad', sync.state === 'error');
  $('undo').disabled = !history.back.length;
  $('redo').disabled = !history.forward.length;
  if (focus) document.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
}

/** Runs after the browser has moved the focus on, and after a click has landed, so what was pressed is still there. */
let pressed = false;
const later = (fn) => (pressed ? document.addEventListener('released', () => setTimeout(fn), { once: true }) : setTimeout(fn));
document.addEventListener('pointerdown', (e) => {
  pressed = true;
  if (detailsOpen() && !e.target.closest('#details, dialog')) showDetails(false);
}, true);
for (const end of ['pointerup', 'pointercancel']) {
  document.addEventListener(end, () => {
    pressed = false;
    document.dispatchEvent(new Event('released'));
  }, true);
}

$('menu').onclick = () => showMenu(!menuOpen());
matchMedia('(max-width: 760px)').onchange = () => showMenu(false);
besideTasks.onchange = () => detailsOpen() && showDetails(false);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('dialog').open) return;
  if (detailsOpen()) showDetails(false);
  if (!menuOpen()) return;
  showMenu(false);
  $('menu').focus();
});
$('undo').onclick = () => undo(history.back, history.forward);
$('redo').onclick = () => undo(history.forward, history.back);
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.target.matches('input, textarea')) return;
  e.preventDefault();
  if (e.shiftKey) undo(history.forward, history.back);
  else undo(history.back, history.forward);
});

render();
sync.resume();
