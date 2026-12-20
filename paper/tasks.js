// The task file: reading it, writing it back, and working out which page each group of tasks goes on.
// The format is explained at the top of example-tasks.txt.

export const REPEATS = ['daily', 'weekdays', 'weekly', 'monthly', 'quarterly', 'twice-yearly'];
export const DAY_NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** Which kind of sheet a repeat prints on, in the order the sheets are listed. */
export const KIND_OF = {
  daily: 'daily', weekdays: 'daily', weekly: 'weekly', monthly: 'monthly', quarterly: 'seasonal', 'twice-yearly': 'seasonal',
};
export const KINDS = ['daily', 'weekly', 'monthly', 'seasonal'];

/** 'mon wed fri' or 'mon-fri' -> [0, 2, 4], or null when it can't be read. */
export function readDays(text) {
  const days = new Set();
  for (const part of text.trim().toLowerCase().split(/[\s,]+/)) {
    const ends = part.split('-').map((p) => DAY_NAMES.indexOf(p.slice(0, 3)));
    if (!part || ends.length > 2 || ends.includes(-1)) return null;
    for (let d = ends[0]; d <= ends.at(-1); d++) days.add(d);
  }
  return [...days].sort();
}

const daysText = (days) => days.map((d) => DAY_NAMES[d]).join(' ');
const isAll = (days) => days.length === 7;

export const newTask = (text = '') => ({ text, note: '', times: 1, days: [...ALL_DAYS], icon: '' });

/** Returns { head, categories, problems }. Problems are [line number, what is wrong]; those lines are left out. */
export function parse(text) {
  const head = [];
  const categories = [];
  const problems = [];
  const category = () => {
    if (!categories.length) categories.push({ name: '', sheets: [] });
    return categories.at(-1);
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const n = i + 1;
    if (line.startsWith('#') && !line.startsWith('##')) {
      if (!categories.length) head.push(raw.trimEnd());
      return;
    }
    if (!line) return;
    if (line.startsWith('====')) {
      categories.push({ name: line.replace(/^=+|=+$/g, '').trim(), sheets: [] });
    } else if (line.startsWith('##')) {
      const [title = '', subtitle = '', repeat = '', ...rest] = line.slice(2).split('|').map((p) => p.trim());
      if (!title || !REPEATS.includes(repeat.toLowerCase())) {
        problems.push([n, `A group needs "Title | Subtitle | repeat" (repeat: ${REPEATS.join(', ')})`]);
        return;
      }
      const sheet = { title, subtitle, repeat: repeat.toLowerCase(), page: '', band: '', print: '', others: 0, icon: '', tasks: [] };
      for (const field of rest) {
        const [key, value = ''] = field.split(/:(.*)/s).map((p) => p.trim());
        if (key === 'others' && /^\d$/.test(value)) sheet.others = Number(value);
        else if (['page', 'band', 'print', 'icon'].includes(key.toLowerCase())) sheet[key.toLowerCase()] = value;
        else if (field) problems.push([n, `Don't know "${field}"`]);
      }
      category().sheets.push(sheet);
    } else if (line.startsWith('-')) {
      const sheet = categories.at(-1)?.sheets.at(-1);
      if (!sheet) {
        problems.push([n, 'A task before any ## group']);
        return;
      }
      const [name, ...fields] = line.slice(1).split('|').map((p) => p.trim());
      const task = newTask(name);
      for (const field of fields) {
        const lower = field.toLowerCase();
        if (/^x\d$/.test(lower)) task.times = Number(lower.slice(1));
        else if (lower === 'not weekends') task.days = [0, 1, 2, 3, 4];
        else if (lower.startsWith('days:')) {
          const days = readDays(field.slice(5));
          if (days) task.days = days;
          else problems.push([n, 'Write days like "days: mon wed fri" or "days: mon-fri"']);
        } else if (lower.startsWith('icon:')) task.icon = field.slice(5).trim();
        else if (field) task.note = field;
      }
      if (name) sheet.tasks.push(task);
      else problems.push([n, 'A task without a name']);
    } else {
      problems.push([n, `Don't know what to do with "${line}"`]);
    }
  });
  return { head, categories, problems };
}

export function write({ head, categories }) {
  const out = head.length ? [...head, ''] : [];
  for (const { name, sheets } of categories) {
    if (name) out.push('', `==== ${name} ====`);
    for (const s of sheets) {
      const extra = ['page', 'band', 'print', 'icon'].filter((k) => s[k]).map((k) => `${k}: ${s[k]}`);
      if (s.others) extra.push(`others: ${s.others}`);
      out.push('', `## ${[s.title, s.subtitle, s.repeat, ...extra].join(' | ')}`);
      for (const t of s.tasks) {
        const fields = [t.text];
        if (t.note) fields.push(t.note);
        if (t.times > 1) fields.push(`x${t.times}`);
        if (!isAll(t.days)) fields.push(`days: ${daysText(t.days)}`);
        if (t.icon) fields.push(`icon: ${t.icon}`);
        out.push(`- ${fields.join(' | ')}`);
      }
    }
  }
  return `${out.join('\n').trim()}\n`;
}

export const sheetsOf = (model) => model.categories.flatMap((c) => c.sheets);

/**
 * The printed pages, in order: [{ name, kind, print, icon, others, sections: [{ band, rows: [{ task, sheet }] }] }].
 * A group goes on the page it names (its title when it names none); groups with the same band share a section.
 */
export function pagesOf(model) {
  const pages = new Map();
  for (const sheet of sheetsOf(model)) {
    const name = sheet.page || sheet.title;
    const kind = KIND_OF[sheet.repeat];
    const key = `${kind}/${name}`;
    if (!pages.has(key)) pages.set(key, { name, kind, print: '', icon: '', others: 0, sections: [] });
    const page = pages.get(key);
    page.print ||= sheet.print;
    page.icon ||= sheet.icon;
    page.others = Math.max(page.others, sheet.others);
    let section = page.sections.find((s) => s.band === sheet.band);
    if (!section) page.sections.push(section = { band: sheet.band, rows: [] });
    section.rows.push(...sheet.tasks.map((task) => ({ task, sheet })));
  }
  return [...pages.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/** The sets that print as one file: daily pages by their "print" name, then weekly, then monthly and seasonal together. */
export function printSets(pages) {
  const sets = new Map();
  for (const page of pages) {
    const name = page.kind === 'daily' ? page.print || 'Daily'
      : page.kind === 'weekly' ? 'Weekly' : 'Monthly and seasonal';
    if (!sets.has(name)) sets.set(name, { name, kind: page.kind === 'seasonal' ? 'monthly' : page.kind, pages: [] });
    sets.get(name).pages.push(page);
  }
  return [...sets.values()];
}
