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

/** Where a task, { group, index }, is after the list was read again, or null when it's gone. */
function follow(place, before, after) {
  const id = (sheet) => sheet && [sheet.title, sheet.subtitle, sheet.repeat, sheet.page, sheet.band].join('|');
  const old = before[place.group];
  const group = id(after[place.group]) === id(old) ? place.group : after.findIndex((s) => id(s) === id(old));
  if (!old || group < 0) return null;
  const { tasks } = after[group];
  const name = old.tasks[place.index]?.text;
  if (tasks[place.index]?.text === name) return { group, index: place.index };
  const index = tasks.findIndex((t) => t.text === name);
  if (index >= 0) return { group, index };
  return tasks.length === old.tasks.length ? { group, index: place.index } : null; // renamed
}

/** Reads the list again. The selected task, and the one being typed in, are followed to where they are now. */
function reload(text) {
  const before = sheetsOf(model);
  model = parse(text);
  const after = sheetsOf(model);
  if (view.selected) view.selected = follow(view.selected, before, after);
  if (view.focus !== undefined) return;
  const [group, index, prop] = document.activeElement?.dataset?.key?.split('/') || [];
  if (prop) {
    const now = follow({ group: Number(group), index: Number(index) }, before, after);
    view.focus = now ? `${now.group}/${now.index}/${prop}` : '';
  } else if (group === 'details' && !view.selected) view.focus = '';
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
// Only Setup shows more of it than the state at the top, and drawing a page again gets in the way of typing
sync.addEventListener('change', () => (view.screen === 'setup' ? render() : showState()));
sync.addEventListener('received', () => {
  if ($('task-menu').matches(':popover-open')) $('task-menu').hidePopover();
  reload(local.doc.text);
  render();
});

// ---- view ----

const view = {
  screen: local.doc ? 'page' : 'start', page: '', month: today().slice(0, 7), fromHalf: null, skip: new Set(), textDraft: null, problems: [],
  selected: null, // { group, index }: the task with its controls out, and in the details
  details: false, // whether the details are open
  focus: undefined, // the data-key to put the focus on after drawing again, when not the same one
};

function go(changes) {
  Object.assign(view, changes);
  if (menuOpen()) {
    showMenu(false);
    $('main').focus();
  }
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

// The details are beside the tasks in a wide window, where that is remembered; in others they are under them
const besideTasks = matchMedia('(min-width: 1240px)');
view.details = besideTasks.matches && read('details', true);

function showDetails(open) {
  view.details = open;
  if (besideTasks.matches) keep('details', open);
  showSelected();
  if (open) {
    $('details').focus({ preventScroll: true });
    scrollToSelected();
  } else (document.querySelector('.task.selected .more') || $('show-details')).focus();
}

/** Keeps the selected task in sight above the details. */
const scrollToSelected = () => !besideTasks.matches && view.details
  && document.querySelector('.task.selected')?.scrollIntoView({ block: 'nearest' });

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
  const save = (e) => {
    if (redrawing) return;
    const value = e.target.value.replace(/\s+/g, ' ').trim();
    e.target.value = prop === 'text' && !value ? task.text : value;
    if (e.target.value === task[prop]) return;
    task[prop] = value;
    later(() => commit());
  };
  return h(tag, {
    ...props,
    'data-key': key,
    value: tag === 'input' ? task[prop] : null,
    onkeydown: (e) => {
      if (tag !== 'textarea' || e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault(); // a name or a note is one line in the task file
      save(e);
    },
    onchange: save,
    onblur: save, // after drawing again, the browser no longer sees a change in what was being typed
  }, tag === 'textarea' && task[prop]);
}

/** [0, 1, 2, 3, 4] -> 'mon–fri', [0, 2] -> 'mon, wed' */
const daysLabel = (days) => (days.length > 2 && days.at(-1) - days[0] === days.length - 1
  ? `${DAY_NAMES[days[0]]}–${DAY_NAMES[days.at(-1)]}` : days.map((d) => DAY_NAMES[d]).join(', '));

// ---- changing a task: the same from its row, its menu and its details ----

const hasDays = (sheet) => KIND_OF[sheet.repeat] === 'daily';

const iconButton = (icon, label, key, onclick, disabled = false) => h('button', {
  class: 'icon-btn', title: label, 'aria-label': label, 'data-key': `${key}/${icon}`, onclick, disabled,
}, ui(icon));

function circlesControl(task, key) {
  const add = (by) => () => {
    task.times += by;
    commit();
  };
  return h('div', { class: 'stepper', role: 'group', 'aria-label': 'Circles' },
    iconButton('minus', 'Fewer circles', key, add(-1), task.times <= 1),
    h('span', { class: 'circles', role: 'img', 'aria-label': String(task.times) }, Array.from({ length: task.times }, () => h('i'))),
    iconButton('plus', 'More circles', key, add(1), task.times >= 3));
}

const daysControl = (task, key) => h('div', { class: 'days', role: 'group', 'aria-label': 'Days it is on' }, DAY_NAMES.map((d, n) => h('button', {
  class: `day ${task.days.includes(n) ? 'on' : ''}`, title: d, 'aria-pressed': String(task.days.includes(n)), 'data-key': `${key}/${d}`,
  onclick: () => {
    const days = task.days.includes(n) ? task.days.filter((x) => x !== n) : [...task.days, n].sort();
    if (!days.length) return;
    task.days = days;
    commit();
  },
}, 'MTWTFSS'[n])));

/** The places a task can go one step up and down to: past the end of a group it goes on to the next one of the page. */
function steps({ group, index }) {
  const all = sheetsOf(model);
  const groups = [...document.querySelectorAll('.task-list')].map((el) => Number(el.dataset.group));
  const at = groups.indexOf(group);
  return {
    up: index > 0 ? { group, index: index - 1 } : at > 0 && { group: groups[at - 1], index: all[groups[at - 1]].tasks.length },
    down: index < all[group].tasks.length - 1 ? { group, index: index + 1 } : at < groups.length - 1 && { group: groups[at + 1], index: 0 },
  };
}

/** Moves a task; "to" counts without the task itself. The focus goes along when it is on the task's row. */
function moveTask(from, to) {
  const all = sheetsOf(model);
  const active = document.activeElement;
  const [group, index, prop] = active?.dataset?.key?.split('/') || [];
  if (active?.matches('input, textarea')) active.dispatchEvent(new Event('change')); // what was typed goes along too
  const [task] = all[from.group].tasks.splice(from.index, 1);
  all[to.group].tasks.splice(to.index, 0, task);
  view.selected = to;
  if (prop && Number(group) === from.group && Number(index) === from.index) view.focus = `${to.group}/${to.index}/${prop}`;
  commit();
}

/** The next task takes its place, also in the details and for the focus, so several can go in a row. */
function removeTask({ group, index }) {
  const { tasks } = sheetsOf(model)[group];
  tasks.splice(index, 1);
  view.selected = tasks.length ? { group, index: Math.min(index, tasks.length - 1) } : null;
  const key = document.activeElement?.dataset?.key || '';
  if (key.endsWith('/trash') && !key.startsWith('details')) view.focus = view.selected ? `${group}/${view.selected.index}/trash` : `${group}/new`;
  commit();
}

function openMenu(button, place) {
  const menu = $('task-menu');
  const all = sheetsOf(model);
  const { up, down } = steps(place);
  const item = (icon, label, action, props) => h('button', { role: 'menuitem', ...props, onclick: action }, icon && ui(icon), h('span', {}, label));
  const then = (action) => () => {
    menu.hidePopover();
    action();
  };
  const show = (...items) => {
    menu.replaceChildren(...items.flat().filter(Boolean));
    const at = button.getBoundingClientRect();
    const below = at.bottom + 4 + menu.offsetHeight <= innerHeight - 8;
    menu.style.left = `${Math.max(8, at.right - menu.offsetWidth)}px`;
    menu.style.top = `${below ? at.bottom + 4 : Math.max(8, innerHeight - 8 - menu.offsetHeight)}px`;
    menu.querySelector('button:enabled')?.focus();
  };
  const first = () => show(
    item('up', 'Move up', then(() => moveTask(place, up)), { disabled: !up }),
    item('down', 'Move down', then(() => moveTask(place, down)), { disabled: !down }),
    all.length > 1 && item('group', 'Move to group…', groups),
    item('details', 'All details', then(() => showDetails(true))),
    item('trash', 'Remove', then(() => removeTask(place)), { class: 'del' }),
  );
  const groups = () => show(item('previous', 'Back', first), all.map((s, n) => n !== place.group
    && item('', `${s.title} · ${s.subtitle}`, then(() => moveTask(place, { group: n, index: s.tasks.length })))));
  menu.showPopover();
  first();
}

$('task-menu').addEventListener('keydown', (e) => {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!by) return;
  e.preventDefault();
  const items = [...$('task-menu').querySelectorAll('button:enabled')];
  items.at((items.indexOf(document.activeElement) + by) % items.length).focus();
});

/** Drags a task by its handle, with a mouse or a finger, to any place on the page. */
function startDrag(e, from) {
  if (e.button) return;
  e.preventDefault();
  const handle = e.currentTarget;
  const row = handle.closest('.task');
  let y = e.clientY;
  let to = null;
  let mark = null;
  let frame = 0;
  const step = () => {
    if (!row.isConnected) { // the list was drawn again: it changed on the other device
      end(false);
      return;
    }
    // near the top or the bottom the page moves along
    const bottom = view.details && !besideTasks.matches ? $('details').getBoundingClientRect().top : innerHeight;
    if (y < 110) window.scrollBy(0, -9);
    else if (y > bottom - 60) window.scrollBy(0, 9);
    mark?.classList.remove('drop');
    const lists = [...document.querySelectorAll('.task-list')];
    const list = lists.findLast((el) => el.getBoundingClientRect().top <= y) || lists[0];
    const others = [...list.querySelectorAll('.task')].filter((el) => el !== row);
    const after = others.findIndex((el) => {
      const box = el.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    to = { group: Number(list.dataset.group), index: after < 0 ? others.length : after };
    mark = after < 0 ? list.querySelector('.add-row') : others[after];
    mark.classList.add('drop');
    frame = requestAnimationFrame(step);
  };
  const end = (drop) => {
    cancelAnimationFrame(frame);
    mark?.classList.remove('drop');
    row.classList.remove('dragging');
    handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
    if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
    document.removeEventListener('keydown', cancel, true);
    if (drop && to && row.isConnected && (to.group !== from.group || to.index !== from.index)) moveTask(from, to);
  };
  const cancel = (key) => {
    if (key.key !== 'Escape') return;
    key.stopPropagation();
    end(false);
  };
  handle.setPointerCapture(e.pointerId);
  row.classList.add('dragging');
  handle.onpointermove = (move) => {
    y = move.clientY;
    if (!frame) step();
  };
  handle.onpointerup = () => end(true);
  handle.onlostpointercapture = () => end(false);
  document.addEventListener('keydown', cancel, true);
}

function taskRow(task, sheet, group, index) {
  const key = `${group}/${index}`;
  const place = { group, index };
  return h('li', {
    class: 'task',
    'data-row': key,
    onfocusin: () => select(place),
    onclick: () => select(place),
    onkeydown: (e) => {
      const to = e.altKey && { ArrowUp: 'up', ArrowDown: 'down' }[e.key];
      if (to) {
        e.preventDefault();
        const next = steps(place)[to];
        if (next) moveTask(place, next);
        return;
      }
      if (e.key !== 'Enter' || e.isComposing || !e.target.matches('.name')) return;
      // Enter goes down the names, Shift+Enter up
      const names = [...document.querySelectorAll('.task .name')];
      const next = names[names.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
      if (!next) return;
      e.preventDefault();
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    },
  },
  h('button', { class: `pic ${iconOf(task) && (knownSet.has(task.icon) || !task.icon) ? '' : 'missing'}`, title: 'Choose the picture', 'data-key': `${key}/pic`, onclick: () => pickIcon(task) }, iconEl(iconOf(task))),
  h('div', { class: 'words' },
    taskField('input', task, 'text', `${key}/text`, { class: 'name', 'aria-label': 'Task' }),
    taskField('input', task, 'note', `${key}/note`, { class: 'note', placeholder: 'Add a note', 'aria-label': 'Small note (a time, an amount)' })),
  h('div', { class: 'labels' },
    task.times > 1 && h('span', { class: 'pill', title: 'Circles' }, `×${task.times}`),
    hasDays(sheet) && task.days.length < 7 && h('span', { class: 'pill days-text' }, daysLabel(task.days))),
  h('div', { class: 'quick' },
    h('span', { class: 'grip', title: 'Drag to move', onpointerdown: (e) => startDrag(e, place), onclick: (e) => e.stopPropagation() }, ui('grip')),
    hasDays(sheet) && daysControl(task, key),
    circlesControl(task, key),
    iconButton('trash', 'Remove', key, () => removeTask(place))),
  h('button', {
    class: 'icon-btn more', title: 'More', 'aria-label': `More for ${task.text}`, 'aria-haspopup': 'menu', 'data-key': `${key}/more`, onclick: (e) => openMenu(e.currentTarget, place),
  }, ui('more')));
}

/** The last row of a group: type a name, Enter, and it is ready for another. */
const addRow = (sheet, group) => h('li', { class: 'add-row' }, h('label', {}, ui('plus'), h('input', {
  placeholder: 'Add task',
  'aria-label': `Add a task to ${sheet.title}`,
  enterkeyhint: 'done',
  'data-key': `${group}/new`,
  onfocus: () => !view.details && select(null),
  onkeydown: (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    add(e.target, sheet, group);
  },
  onblur: (e) => add(e.target, sheet, group),
})));

function add(input, sheet, group) {
  const name = input.value.trim();
  if (redrawing || !name) return;
  input.value = '';
  sheet.tasks.push(newTask(name));
  if (view.details) view.selected = { group, index: sheet.tasks.length - 1 };
  later(() => commit());
}

/** Everything about the selected task, next to the list. */
function taskDetails(all, { group, index }) {
  const sheet = all[group];
  const task = sheet.tasks[index];
  const place = { group, index };
  const { up, down } = steps(place);
  const rows = [...document.querySelectorAll('.task')].map((el) => el.dataset.row);
  const at = rows.indexOf(`${group}/${index}`);
  const goTo = (n) => () => {
    const [g, i] = rows[n].split('/').map(Number);
    select({ group: g, index: i });
    document.querySelector('.task.selected').scrollIntoView({ block: 'nearest' });
  };
  const prop = (icon, label, control) => h('div', { class: 'prop' }, ui(icon), h('span', {}, label), control);
  return [
    h('div', { class: 'details-head' },
      h('span', { class: 'details-title' }, 'Details'),
      iconButton('previous', 'Previous task', 'details', goTo(at - 1), at <= 0),
      iconButton('next', 'Next task', 'details', goTo(at + 1), at === rows.length - 1),
      iconButton('close', 'Close the details', 'details', () => showDetails(false))),
    h('div', { class: 'props' },
      taskField('textarea', task, 'text', 'details/text', { class: 'details-name', rows: 1, 'aria-label': 'Task' }),
      prop('repeat', 'Repeats', h('span', {}, REPEAT_NAMES[sheet.repeat])),
      prop('picture', 'Picture', h('button', { class: 'btn', 'data-key': 'details/picture', onclick: () => pickIcon(task) },
        knownSet.has(iconOf(task)) && iconEl(iconOf(task)), 'Change')),
      prop('circles', 'Circles', circlesControl(task, 'details')),
      prop('order', 'Order', h('div', { class: 'stepper' },
        iconButton('up', 'Up', 'details', () => moveTask(place, up), !up), iconButton('down', 'Down', 'details', () => moveTask(place, down), !down))),
      hasDays(sheet) && h('div', { class: 'prop stacked' }, ui('days'), h('span', {}, 'Days'), daysControl(task, 'details')),
      all.length > 1 && h('label', { class: 'prop stacked' }, ui('group'), h('span', {}, 'Group'), h('select', {
        class: 'input', 'data-key': 'details/group',
        onchange: (e) => {
          const n = Number(e.target.value);
          moveTask(place, { group: n, index: all[n].tasks.length });
        },
      }, all.map((s, n) => h('option', { value: String(n), selected: s === sheet }, `${s.title} · ${s.subtitle}`)))),
      h('label', { class: 'prop stacked' }, ui('file'), h('span', {}, 'Note'),
        taskField('textarea', task, 'note', 'details/note', { class: 'input', rows: 2, placeholder: 'A time, an amount…' })),
      h('button', { class: 'btn quiet del', 'data-key': 'details/trash', onclick: () => removeTask(place) }, ui('trash'), 'Remove task')),
  ];
}

function select(place) {
  if (view.selected?.group === place?.group && view.selected?.index === place?.index) return;
  view.selected = place;
  redraw(showSelected);
  scrollToSelected();
}

/** Marks the selected task in the list and fills in the details. Open details always have a task: if none, the first. */
function showSelected() {
  const rows = [...document.querySelectorAll('.task')];
  const { group, index } = view.selected || {};
  const row = rows.find((el) => el.dataset.row === `${group}/${index}`) || (view.details ? rows[0] : null);
  for (const el of rows) el.classList.toggle('selected', el === row);
  const open = view.details && !!row;
  document.body.classList.toggle('with-details', open);
  $('show-details').hidden = !rows.length;
  $('show-details').setAttribute('aria-expanded', open);
  view.selected = null;
  if (row) {
    const [g, i] = row.dataset.row.split('/').map(Number);
    view.selected = { group: g, index: i };
  }
  $('details').replaceChildren(...(open ? taskDetails(sheetsOf(model), view.selected).filter(Boolean) : []));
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
            h('div', { class: 'group-head' },
              h('h3', {}, sheet.title), h('p', {}, [sheet.subtitle, REPEAT_NAMES[sheet.repeat]].filter(Boolean).join(' · ')),
              h('span', {}, `${count} task${count === 1 ? '' : 's'}`)),
            h('ul', { class: 'task-list', 'data-group': String(group) }, sheet.tasks.map((t, i) => taskRow(t, sheet, group, i)), addRow(sheet, group)));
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
    h('div', { class: 'page-head with-button' }, h('h1', {}, 'Print'),
      h('button', { class: 'btn primary', onclick: () => window.print(), disabled: !chosen.length }, ui('print'), 'Print')),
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
      }), set.name)))),
    h('p', { class: 'hint' }, 'Print at 100% / Actual size, never “Fit to page”. Daily sheets: two-sided, flip on short edge',
      fromHalf ? ' (from the 17th: one-sided).' : '.', ' Weekly, monthly and seasonal: one-sided.',
      s.country ? '' : ' Choose your country in Setup to cross out bank holidays on workday tasks.'),
    h('div', { id: 'print' }, sheets));
}

function textScreen() {
  const draft = view.textDraft ?? local.doc?.text ?? '';
  // a textarea takes its text from inside it: a value attribute does nothing
  const area = h('textarea', { class: 'input file', 'aria-label': 'Task file', 'data-key': 'file', spellcheck: false, oninput: (e) => { view.textDraft = e.target.value; } }, draft);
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
  const screen = !local.doc && view.screen !== 'setup' ? startScreen()
    : view.screen === 'print' ? await printScreen(pages)
      : view.screen === 'text' ? textScreen()
        : view.screen === 'setup' ? await setupScreen()
          : pageScreen(pages);
  if (n !== rendering) return; // a newer one is on its way
  redraw(() => {
    $('nav').replaceChildren(...nav(pages).flat().filter(Boolean));
    $('main').replaceChildren(screen);
    showSelected();
  });
  showState();
}

let redrawing = false;
/** Draws something again and puts the focus back where it was, with anything half typed. */
function redraw(draw) {
  const active = document.activeElement;
  const key = view.focus ?? active?.dataset?.key;
  const typed = active?.dataset?.key && active.value !== active.defaultValue;
  const { value, selectionStart, selectionEnd } = active || {};
  redrawing = true;
  draw();
  redrawing = false;
  view.focus = undefined;
  const el = key && document.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (!el || el === document.activeElement) return;
  el.focus();
  if (!active.matches('input, textarea') || el.tagName !== active.tagName) return;
  if (typed) el.value = value;
  el.setSelectionRange(selectionStart, selectionEnd);
}

function showState() {
  const shared = {
    on: local.unsent ? 'Sending…' : 'Shared', connecting: 'Connecting…', password: 'Waiting for the shared password',
    error: `Saved on this device only. ${sync.problem}`,
  }[sync.state];
  $('state').textContent = shared || (local.doc ? 'Saved on this device' : '');
  $('state').classList.toggle('bad', sync.state === 'error');
  $('undo').disabled = !history.back.length;
  $('redo').disabled = !history.forward.length;
}

/** Runs after the browser has moved the focus on, and after a click has landed, so what was pressed is still there. */
let pressed = false;
const later = (fn) => (pressed ? document.addEventListener('released', () => setTimeout(fn), { once: true }) : setTimeout(fn));
document.addEventListener('pointerdown', () => {
  pressed = true;
}, true);
for (const end of ['pointerup', 'pointercancel']) {
  document.addEventListener(end, () => {
    pressed = false;
    document.dispatchEvent(new Event('released'));
  }, true);
}

$('menu').onclick = () => showMenu(!menuOpen());
matchMedia('(max-width: 760px)').onchange = () => showMenu(false);
$('show-details').onclick = () => showDetails(!view.details);
besideTasks.onchange = () => {
  view.details = besideTasks.matches && read('details', true);
  showSelected();
};
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('dialog').open) return;
  if (view.details && $('details').contains(document.activeElement)) showDetails(false);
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
