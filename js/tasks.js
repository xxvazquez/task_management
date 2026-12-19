// Reads the task list (a plain text file) and keeps a stable id for every task.
import { KIND_OF } from './dates.js';

/** Returns { sheets, errors }. Lines that can't be read are reported, never silently dropped. */
export function parseTasks(text) {
  const sheets = [];
  const errors = [];
  let category = '';
  let sheet = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const fail = (message) => errors.push(`Line ${i + 1}: ${message}`);
    if (!line || (line.startsWith('#') && !line.startsWith('##')) || /^start month:/i.test(line)) return;
    if (line.startsWith('====')) {
      category = line.replace(/^[=\s]+|[=\s]+$/g, '');
      sheet = null;
    } else if (line.startsWith('##')) {
      const [title = '', subtitle = '', repeat = '', ...options] = line.slice(2).split('|').map((p) => p.trim());
      sheet = null;
      if (!title || !KIND_OF[repeat.toLowerCase()]) {
        fail(`a sheet needs "## Title | Subtitle | repeat" (repeat: ${Object.keys(KIND_OF).join(', ')})`);
        return;
      }
      sheet = { category: category || 'Tasks', title, subtitle, repeat: repeat.toLowerCase(), page: '', band: '', rows: [] };
      for (const option of options) {
        const m = option.match(/^(page|band):\s*(.*)$/i);
        if (m) sheet[m[1].toLowerCase()] = m[2];
        else if (option) fail(`don't know what to do with "${option}"`);
      }
      sheets.push(sheet);
    } else if (line.startsWith('-')) {
      if (!sheet) {
        fail('this task has no ## sheet above it');
        return;
      }
      const [name, ...options] = line.slice(1).split('|').map((p) => p.trim());
      if (!name) {
        fail('this task has no name');
        return;
      }
      const row = { text: name, note: '', times: 1, icon: '', write: false };
      for (const option of options) {
        if (/^x[1-9]$/i.test(option)) row.times = Number(option[1]);
        else if (/^icon:/i.test(option)) row.icon = option.slice(5).trim().toLowerCase();
        else if (/^write$/i.test(option)) row.write = true;
        else if (option) row.note = option;
      }
      sheet.rows.push(row);
    } else {
      fail(`don't know what to do with "${line.slice(0, 40)}"`);
    }
  });
  return { sheets: sheets.filter((s) => s.rows.length), errors };
}

/** Adds a unique key to every row: sheet + text + how many times it appeared before on that sheet. */
function keyed(sheets) {
  const result = [];
  for (const sheet of sheets) {
    const name = `${sheet.title}|${sheet.subtitle}`;
    const seen = new Map();
    for (const row of sheet.rows) {
      const n = seen.get(row.text) || 0;
      seen.set(row.text, n + 1);
      result.push({ sheet: name, text: row.text, key: `${name}|${row.text}|${n}`, row });
    }
  }
  return result;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('');

/**
 * Gives every task an id, keeping the ids of an earlier list so stickers stay with their task:
 * same sheet and text first, then a task moved to another sheet, then a reworded task.
 */
export function assignIds(sheets, before = {}) {
  const rows = keyed(sheets);
  const ids = {};
  const free = new Map(Object.entries(before));
  const take = (entry, oldKey) => {
    ids[entry.key] = free.get(oldKey);
    free.delete(oldKey);
  };
  for (const r of rows) if (free.has(r.key)) take(r, r.key);

  const textOf = (key) => key.split('|').slice(2, -1).join('|');
  const sheetOf = (key) => key.split('|').slice(0, 2).join('|');
  for (const r of rows.filter((x) => !ids[x.key])) {
    const matches = [...free.keys()].filter((k) => textOf(k) === r.text);
    if (matches.length === 1) take(r, matches[0]);
  }
  for (const sheet of new Set(rows.map((r) => r.sheet))) {
    const added = rows.filter((r) => r.sheet === sheet && !ids[r.key]);
    const removed = [...free.keys()].filter((k) => sheetOf(k) === sheet);
    // Only when it is clear which is which: one task went, one task came
    if (added.length === 1 && removed.length === 1) take(added[0], removed[0]);
  }
  for (const r of rows) ids[r.key] ||= newId();
  return ids;
}

/** Text + ids -> { sheets, errors, byId }, with the id on every row. */
export function buildList(text, ids) {
  const { sheets, errors } = parseTasks(text);
  const byId = new Map();
  for (const { key, row } of keyed(sheets)) row.id = ids[key];
  for (const sheet of sheets) for (const row of sheet.rows) byId.set(row.id, { row, sheet });
  return { sheets, errors, byId };
}

/** Groups sheets into pages: [{ name, kind, bands: [{ label, rows: [{ row, repeat }] }] }]. */
export function pagesOf(sheets, kind) {
  const pages = new Map();
  for (const sheet of sheets) {
    if (KIND_OF[sheet.repeat] !== kind) continue;
    const name = sheet.page || [sheet.title, sheet.subtitle].filter(Boolean).join(': ');
    if (!pages.has(name)) pages.set(name, { name, kind, bands: [] });
    const { bands } = pages.get(name);
    let band = bands.find((b) => b.label === sheet.band);
    if (!band) bands.push(band = { label: sheet.band, rows: [] });
    band.rows.push(...sheet.rows.map((row) => ({ row, repeat: sheet.repeat })));
  }
  return [...pages.values()];
}
