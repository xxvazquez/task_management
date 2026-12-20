// The task list: pages with headings, and tasks under them.
//   page { id, name, kind, bands: [{ label, tasks: [task] }] }
//   task { id, text, note, times, icon, write, who, repeat, since }     who: a person's id, or '' when shared
import { KIND_OF, today } from './dates.js';

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('');

export const newPage = (name, kind) => ({ id: newId(), name, kind, bands: [{ label: '', tasks: [] }] });

export const newTask = (fields) => ({
  id: newId(), text: '', note: '', times: 1, icon: '', write: false, who: '', since: today(), ...fields,
});

export const tasksOf = (page) => page.bands.flatMap((b) => b.tasks);

/** The page with only the tasks that pass the test, without empty headings. */
export const pageWith = (page, test) => ({
  ...page, bands: page.bands.map((b) => ({ ...b, tasks: b.tasks.filter(test) })).filter((b) => b.tasks.length),
});

/**
 * Reads a task file (see example-tasks.txt). Returns { pages, people, errors }; "who" is a number (1 = first person)
 * or 0 for shared. Lines that can't be read are reported, never silently dropped.
 */
export function parseTasks(text) {
  const pages = [];
  const errors = [];
  let people = [];
  let band = null;
  let defaults = {};

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const fail = (message) => errors.push(`Line ${i + 1}: ${message}`);
    const person = (name) => {
      if (/^shared$/i.test(name)) return 0;
      const n = people.findIndex((p) => p.toLowerCase() === name.toLowerCase()) + 1;
      if (!n) fail(`"${name}" is not in the PEOPLE line`);
      return n;
    };
    if (!line || (line.startsWith('#') && !line.startsWith('##')) || line.startsWith('====') || /^start month:/i.test(line)) return;
    if (/^people:/i.test(line)) {
      people = line.slice(7).split(',').map((p) => p.trim()).filter(Boolean).slice(0, 2);
    } else if (line.startsWith('##')) {
      const [title = '', subtitle = '', repeatText = '', ...options] = line.slice(2).split('|').map((p) => p.trim());
      const repeat = repeatText.toLowerCase();
      band = null;
      if (!title || !KIND_OF[repeat]) {
        fail(`a group needs "## Title | Subtitle | repeat" (repeat: ${Object.keys(KIND_OF).join(', ')})`);
        return;
      }
      let name = [title, subtitle].filter(Boolean).join(': ');
      let label = '';
      defaults = { repeat, who: 0 };
      for (const option of options) {
        const [, key, value] = option.match(/^(page|band|for):\s*(.*)$/i) || [];
        if (/^page$/i.test(key)) name = value;
        else if (/^band$/i.test(key)) label = value;
        else if (/^for$/i.test(key)) defaults.who = person(value);
        else if (option) fail(`don't know what to do with "${option}"`);
      }
      const kind = KIND_OF[repeat];
      let page = pages.find((p) => p.name === name && p.kind === kind);
      if (!page) pages.push(page = { ...newPage(name, kind), bands: [] });
      band = page.bands.find((b) => b.label === label);
      if (!band) page.bands.push(band = { label, tasks: [] });
    } else if (line.startsWith('-')) {
      const [name, ...options] = line.slice(1).split('|').map((p) => p.trim());
      if (!band || !name) {
        fail(band ? 'this task has no name' : 'this task has no ## group above it');
        return;
      }
      const task = newTask({ text: name, ...defaults });
      for (const option of options) {
        if (/^x[1-3]$/i.test(option)) task.times = Number(option[1]);
        else if (/^icon:/i.test(option)) task.icon = option.slice(5).trim().toLowerCase();
        else if (/^for:/i.test(option)) task.who = person(option.slice(4).trim());
        else if (/^write$/i.test(option)) task.write = true;
        else if (option) task.note = option;
      }
      band.tasks.push(task);
    } else {
      fail(`don't know what to do with "${line.slice(0, 40)}"`);
    }
  });
  return { pages: pages.filter((p) => tasksOf(p).length), people, errors };
}

/** Gives imported tasks the ids they had before, so their stickers stay: first on the same page, then anywhere. */
export function keepIds(pages, before = []) {
  const flat = (list) => list.flatMap((page) => tasksOf(page).map((task) => ({ page: page.name, task })));
  const free = flat(before);
  const added = new Set(flat(pages));
  for (const samePage of [true, false]) {
    for (const entry of [...added]) {
      const i = free.findIndex((f) => f.task.text === entry.task.text && (!samePage || f.page === entry.page));
      if (i >= 0) {
        const [{ task }] = free.splice(i, 1);
        Object.assign(entry.task, { id: task.id, since: task.since });
        added.delete(entry);
      }
    }
  }
  return pages;
}

/** Changes the list in place. Each returns nothing; the store saves the result. */
export const edit = {
  /** Puts a task at the end of a heading, taking it away from where it was. */
  place(list, task, pageId, bandIndex) {
    const target = list.pages.find((p) => p.id === pageId).bands[bandIndex];
    const i = target.tasks.findIndex((t) => t.id === task.id);
    if (i >= 0) {
      target.tasks[i] = task;
      return;
    }
    for (const band of list.pages.flatMap((p) => p.bands)) band.tasks = band.tasks.filter((t) => t.id !== task.id);
    target.tasks.push(task);
  },
  /** Removed tasks are remembered, so their stickers still count. */
  remove(list, ids) {
    for (const band of list.pages.flatMap((p) => p.bands)) {
      list.gone.push(...band.tasks.filter((t) => ids.includes(t.id)));
      band.tasks = band.tasks.filter((t) => !ids.includes(t.id));
    }
  },
  move(items, id, step) {
    const i = items.findIndex((x) => x.id === id);
    if (items[i + step]) [items[i], items[i + step]] = [items[i + step], items[i]];
  },
};
