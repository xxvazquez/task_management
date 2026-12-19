// Keeps everything in the browser (IndexedDB) and tells the screens when something changes.
import { today } from './dates.js';
import { Holidays } from './holidays.js';
import { assignIds, buildList, parseTasks } from './tasks.js';

const DB = 'sticker-tracker';
export const BACKUP_VERSION = 1;
const defaultSettings = () => ({
  people: [{ id: 'a', name: 'Me' }, { id: 'b', name: 'Partner' }], country: '', daysOff: [], started: today(),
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
    replaceMarks: (entries) => run('marks', 'readwrite', (s) => {
      s.clear();
      for (const [key, value] of entries) s.put(value, key);
    }),
  };
}

/** A sticker's key: which task, the first day of its period, and which of the task's circles. */
export const markKey = (id, start, slot) => `${id}|${start}|${slot}`;

export class Store extends EventTarget {
  constructor(storage) {
    super();
    this.storage = storage;
    this.list = null; // { text, ids }
    this.settings = defaultSettings();
    this.holidays = new Holidays(storage);
    this.marks = new Map(); // markKey -> { p: person id, t: time, n: what was written }
    this.tasks = { sheets: [], errors: [], byId: new Map() };
    this.me = 'a';
    this.lastBackup = 0;
  }

  async load() {
    this.list = await this.storage.get('kv', 'list') || null;
    this.settings = { ...defaultSettings(), ...await this.storage.get('kv', 'settings') };
    this.me = await this.storage.get('kv', 'me') || 'a';
    this.lastBackup = await this.storage.get('kv', 'lastBackup') || 0;
    this.marks = new Map(await this.storage.all('marks'));
    this.build();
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

  build() {
    if (this.list) this.tasks = buildList(this.list.text, this.list.ids);
  }

  changed(what) {
    this.dispatchEvent(new CustomEvent('change', { detail: what }));
  }

  /** Saves a new task list. Returns the problems found; nothing is saved when there are any. */
  async setList(text) {
    const { sheets, errors } = parseTasks(text);
    if (!errors.length && !sheets.length) errors.push('There are no tasks in this file.');
    if (errors.length) return errors;
    const list = { text, ids: assignIds(sheets, this.list?.ids) };
    await this.storage.set('kv', 'list', list);
    await this.storage.set('kv', 'settings', this.settings); // fixes the start date
    this.list = list;
    this.build();
    this.changed('list');
    return [];
  }

  async setSettings(changes) {
    const settings = { ...this.settings, ...changes };
    await this.storage.set('kv', 'settings', settings);
    this.settings = settings;
    this.changed('settings');
  }

  async setMe(id) {
    this.me = id;
    await this.storage.set('kv', 'me', id);
    this.changed('me');
  }

  async stick(key, note = '') {
    const mark = { p: this.me, t: Date.now(), ...(note && { n: note }) };
    this.marks.set(key, mark);
    await this.storage.set('marks', key, mark);
    this.changed('marks');
  }

  async peel(key) {
    this.marks.delete(key);
    await this.storage.delete('marks', key);
    this.changed('marks');
  }

  /** Totals per person: { months, total, categories, tasks } for one month ("2026-12") or all ("") */
  count(month = '') {
    const empty = () => Object.fromEntries(this.settings.people.map((p) => [p.id, 0]));
    const result = { total: empty(), categories: new Map(), tasks: new Map(), months: new Set() };
    for (const [key, mark] of this.marks) {
      const [id, start] = key.split('|');
      result.months.add(start.slice(0, 7));
      if (month && !start.startsWith(month)) continue;
      const task = this.tasks.byId.get(id);
      const category = task?.sheet.category || 'Removed tasks';
      if (!result.categories.has(category)) result.categories.set(category, empty());
      result.categories.get(category)[mark.p] += 1;
      result.total[mark.p] += 1;
      if (task) {
        if (!result.tasks.has(id)) result.tasks.set(id, empty());
        result.tasks.get(id)[mark.p] += 1;
      }
    }
    return result;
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

  /** Replaces everything on this device with a backup. Throws when the file isn't a usable backup. */
  async restore(data) {
    const ok = data?.app === DB && data.version === BACKUP_VERSION && typeof data.list?.text === 'string'
      && data.list.ids && Array.isArray(data.settings?.people) && Array.isArray(data.settings.daysOff) && Array.isArray(data.marks)
      && data.marks.every((m) => Array.isArray(m) && typeof m[0] === 'string'
        && data.settings.people.some((p) => p.id === m[1]?.p));
    if (!ok) throw new Error('This is not a backup from this app.');
    await this.storage.set('kv', 'list', data.list);
    await this.storage.set('kv', 'settings', data.settings);
    await this.storage.replaceMarks(data.marks);
    await this.load();
    this.changed('list');
  }
}
