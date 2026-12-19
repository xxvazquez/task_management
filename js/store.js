// Keeps everything in the browser (IndexedDB) and tells the screens when something changes.
import { countDue, periodStart, today } from './dates.js';
import { Holidays } from './holidays.js';
import { keepIds, parseTasks, tasksOf } from './tasks.js';

const DB = 'sticker-tracker';
export const BACKUP_VERSION = 2;
/** design: an icon name, or '' for the person's initial */
const defaultSettings = () => ({
  people: [{ id: 'a', name: 'Me', design: '' }, { id: 'b', name: 'Partner', design: '' }], country: '', daysOff: [], started: today(),
});

/** The simple key-value storage the store writes to. Tests use a plain object with the same methods. */
export async function openBrowserStorage() {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('kv');
      open.result.createObjectStore('marks');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const run = (store, mode, action) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
  return {
    get: (store, key) => run(store, 'readonly', (s) => s.get(key)),
    set: (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key)),
    delete: (store, key) => run(store, 'readwrite', (s) => s.delete(key)),
    async all(store) {
      const [keys, values] = await Promise.all([
        run(store, 'readonly', (s) => s.getAllKeys()), run(store, 'readonly', (s) => s.getAll()),
      ]);
      return keys.map((key, i) => [key, values[i]]);
    },
    /** Several stickers at once; a missing value removes one. */
    changeMarks: (entries, clear) => run('marks', 'readwrite', (s) => {
      if (clear) s.clear();
      for (const [key, value] of entries) {
        if (value) s.put(value, key);
        else s.delete(key);
      }
    }),
  };
}

/** A sticker's key: which task, the first day of its period, and which of the task's circles. */
export const markKey = (id, start, slot) => `${id}|${start}|${slot}`;

export class Store extends EventTarget {
  constructor(storage) {
    super();
    this.storage = storage;
    this.list = null; // { pages, gone: removed tasks }
    this.settings = defaultSettings();
    this.holidays = new Holidays(storage);
    this.marks = new Map(); // markKey -> { p: person id, t: time, d: design, n: what was written }
    this.byId = new Map(); // task id -> { task, page }; page is undefined for removed tasks
    this.me = 'a';
    this.lastBackup = 0;
    this.unsent = null; // when syncing: 'list', 'settings' or markKey -> number of its last change
    this.changes = 0;
  }

  async load() {
    const list = await this.storage.get('kv', 'list');
    this.list = list?.pages ? list : null;
    this.settings = { ...defaultSettings(), ...await this.storage.get('kv', 'settings') };
    this.me = await this.storage.get('kv', 'me') || 'a';
    this.lastBackup = await this.storage.get('kv', 'lastBackup') || 0;
    this.marks = new Map(await this.storage.all('marks'));
    const unsent = await this.storage.get('kv', 'unsent');
    this.unsent = unsent ? new Map(unsent.map((item) => [item, 0])) : null;
    this.index();
  }

  // ---- syncing, see sync.js ----

  /** Notes what still has to be sent to the other devices. */
  async touch(...items) {
    if (!this.unsent) return;
    this.changes += 1;
    for (const item of items) this.unsent.set(item, this.changes);
    await this.storage.set('kv', 'unsent', [...this.unsent.keys()]);
    this.dispatchEvent(new Event('unsent'));
  }

  /** Starts noting changes. "everything": also send what is here already. */
  async track(everything) {
    this.unsent = new Map();
    await this.storage.set('kv', 'unsent', []);
    if (everything && this.list) await this.touch('list', 'settings', ...this.marks.keys());
  }

  async untrack() {
    this.unsent = null;
    await this.storage.delete('kv', 'unsent');
  }

  /** Forgets sent items, unless they changed again in the meantime. */
  async sent(batch) {
    if (!this.unsent) return;
    for (const [item, change] of batch) if (this.unsent.get(item) === change) this.unsent.delete(item);
    await this.storage.set('kv', 'unsent', [...this.unsent.keys()]);
  }

  /** Takes over changes from another device: { list, settings, marks: [[markKey, mark or null]] }. */
  async takeOver({ list, settings, marks }) {
    const waiting = this.unsent || new Map();
    if (settings && !waiting.has('settings')) {
      await this.storage.set('kv', 'settings', settings);
      this.settings = { ...defaultSettings(), ...settings };
    }
    if (list && !waiting.has('list')) {
      await this.storage.set('kv', 'list', list);
      this.list = list;
      this.index();
    }
    const news = marks.filter(([key, mark]) => !waiting.has(key) && (mark || this.marks.has(key)));
    if (news.length) {
      await this.storage.changeMarks(news);
      for (const [key, mark] of news) {
        if (mark) this.marks.set(key, mark);
        else this.marks.delete(key);
      }
    }
    if (list || settings) this.changed('list');
    else if (news.length) this.changed('marks');
  }

  set settings(settings) {
    this.saved = settings;
    /** What the date functions need to know. Built once, because every circle asks for it. */
    this.calendar = { ...settings, holiday: (iso) => this.holidays.has(settings.country, iso) };
  }

  get settings() {
    return this.saved;
  }

  /** Looks up the bank holidays for these years, and redraws when they arrive. */
  async loadHolidays(years) {
    if (await this.holidays.load(this.settings.country, years)) this.changed('holidays');
  }

  index() {
    this.byId = new Map((this.list?.gone || []).map((task) => [task.id, { task }]));
    for (const page of this.list?.pages || []) for (const task of tasksOf(page)) this.byId.set(task.id, { task, page });
  }

  changed(what) {
    this.dispatchEvent(new CustomEvent('change', { detail: what }));
  }

  async saveList(list, withSettings = !this.list) {
    await this.storage.set('kv', 'list', list);
    if (withSettings) await this.storage.set('kv', 'settings', this.settings); // the first time this fixes the start date
    this.list = list;
    this.index();
    await this.touch('list', ...(withSettings ? ['settings'] : []));
    this.changed('list');
  }

  async editList(change) {
    const list = structuredClone(this.list || { pages: [], gone: [] });
    change(list);
    await this.saveList(list);
  }

  /** Replaces the list with a task file. Returns the problems found; nothing is saved when there are any. */
  async importTasks(text) {
    const { pages, people, errors } = parseTasks(text);
    if (!errors.length && !pages.length) errors.push('There are no tasks in this file.');
    if (errors.length) return errors;
    if (people.length) {
      this.settings = { ...this.settings, people: this.settings.people.map((p, i) => ({ ...p, name: people[i] || p.name })) };
    }
    for (const task of pages.flatMap(tasksOf)) task.who = this.settings.people[task.who - 1]?.id || '';
    const before = this.list || { pages: [], gone: [] };
    keepIds(pages, [...before.pages, { name: '', bands: [{ tasks: before.gone }] }]);
    const kept = new Set(pages.flatMap(tasksOf).map((t) => t.id));
    await this.saveList({ pages, gone: [...before.pages.flatMap(tasksOf), ...before.gone].filter((t) => !kept.has(t.id)) }, true);
    return [];
  }

  async setSettings(changes) {
    const settings = { ...this.settings, ...changes };
    await this.storage.set('kv', 'settings', settings);
    this.settings = settings;
    await this.touch('settings');
    this.changed('settings');
  }

  setPerson(id, changes) {
    return this.setSettings({ people: this.settings.people.map((p) => (p.id === id ? { ...p, ...changes } : p)) });
  }

  async setMe(id) {
    this.me = id;
    await this.storage.set('kv', 'me', id);
    this.changed('me');
  }

  /** A personal task always gets its owner's sticker. */
  async stick(key, note = '') {
    const p = this.byId.get(key.split('|')[0])?.task.who || this.me;
    const { design } = this.settings.people.find((x) => x.id === p);
    const mark = { p, t: Date.now(), ...(design && { d: design }), ...(note && { n: note }) };
    this.marks.set(key, mark);
    await this.storage.set('marks', key, mark);
    await this.touch(key);
    this.changed('marks');
  }

  async peel(key) {
    this.marks.delete(key);
    await this.storage.delete('marks', key);
    await this.touch(key);
    this.changed('marks');
  }

  /**
   * Stickers of one month ("2026-12") or all (""). Shared tasks are compared between people;
   * personal ones are measured against how often they were due so far.
   */
  stats(month = '') {
    const { people } = this.settings;
    const months = new Set();
    const counts = new Map(); // task id -> { person id: stickers }
    for (const [key, mark] of this.marks) {
      const [id, start] = key.split('|');
      if (!this.byId.has(id)) continue;
      months.add(start.slice(0, 7));
      if (month && !start.startsWith(month)) continue;
      if (!counts.has(id)) counts.set(id, {});
      counts.get(id)[mark.p] = (counts.get(id)[mark.p] || 0) + 1;
    }
    const zero = () => Object.fromEntries(people.map((p) => [p.id, 0]));
    const shared = { total: zero(), groups: new Map() };
    const personal = Object.fromEntries(people.map((p) => [p.id, { done: 0, met: 0, due: 0, groups: new Map() }]));
    const group = (groups, name, start) => groups.get(name) || groups.set(name, { ...start, tasks: [] }).get(name);

    for (const [id, { task, page }] of this.byId) {
      const count = { ...zero(), ...counts.get(id) };
      const name = page?.name || 'Removed tasks';
      if (!task.who) {
        if (!counts.has(id)) continue;
        const g = group(shared.groups, name, { total: zero() });
        g.tasks.push({ text: task.text, total: count });
        for (const p of people) for (const t of [g.total, shared.total]) t[p.id] += count[p.id];
      } else if (page || counts.has(id)) {
        const mine = personal[task.who];
        const done = people.reduce((n, p) => n + count[p.id], 0);
        const due = page && !task.write ? this.due(task, page.kind, month) : 0;
        group(mine.groups, name, {}).tasks.push({ text: task.text, done, due });
        mine.done += done;
        mine.met += Math.min(done, due);
        mine.due += due;
      }
    }
    return { months: [...months].sort().reverse(), shared, personal };
  }

  /** How many stickers a task could have had by today. */
  due(task, kind, month) {
    const began = periodStart(kind, task.since, this.calendar);
    return task.times * countDue(kind, task.repeat, began, today(), month, this.calendar);
  }

  backup() {
    return {
      app: DB, version: BACKUP_VERSION, saved: new Date().toISOString(),
      list: this.list, settings: this.settings, marks: [...this.marks],
    };
  }

  async backupSaved() {
    this.lastBackup = Date.now();
    await this.storage.set('kv', 'lastBackup', this.lastBackup);
    this.changed('backup');
  }

  /** Replaces everything with a backup, on the synced devices too. Throws when the file isn't a usable backup. */
  async restore(data) {
    const ok = data?.app === DB && data.version === BACKUP_VERSION && Array.isArray(data.list?.gone)
      && Array.isArray(data.list.pages) && data.list.pages.every((p) => p.bands?.every((b) => Array.isArray(b.tasks)))
      && Array.isArray(data.settings?.people) && Array.isArray(data.settings.daysOff) && Array.isArray(data.marks)
      && data.marks.every((m) => Array.isArray(m) && typeof m[0] === 'string'
        && data.settings.people.some((p) => p.id === m[1]?.p));
    if (!ok) throw new Error('This is not a backup from this app.');
    await this.storage.set('kv', 'list', data.list);
    await this.storage.set('kv', 'settings', data.settings);
    await this.storage.changeMarks(data.marks, true);
    const before = [...this.marks.keys()];
    await this.load();
    await this.touch('list', 'settings', ...before, ...this.marks.keys());
    this.changed('list');
  }
}
