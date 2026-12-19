// The building blocks every screen uses. Anything needed in two places belongs here.
import { h, icon } from './dom.js';
import { iconFor } from './icons.js';

export const button = (label, onclick, { main, ...props } = {}) => (
  h('button', { type: 'button', class: `button${main ? ' main' : ''}`, onclick, ...props }, label));

export const buttons = (...items) => h('div', { class: 'buttons' }, items);

/** A row of options with one chosen. */
export const choice = (label, options, value, onchange) => (
  h('div', { class: 'choice', role: 'group', 'aria-label': label }, options.map(([id, name]) => (
    h('button', { type: 'button', 'aria-pressed': String(id === value), onclick: () => onchange(id) }, name)))));

/** Previous / next around a label. */
export const stepper = (label, onstep, ...extra) => h('div', { class: 'stepper' },
  h('button', { type: 'button', 'aria-label': 'Previous', onclick: () => onstep(-1) }, '‹'),
  h('strong', { 'aria-live': 'polite' }, label),
  h('button', { type: 'button', 'aria-label': 'Next', onclick: () => onstep(1) }, '›'),
  extra);

export const checkbox = (label, checked, onchange) => h('label', {},
  h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), label);

export const select = (label, options, value, onchange) => h('label', { class: 'field' }, label,
  h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([id, name]) => (
    h('option', { value: id, selected: id === value }, name)))));

/** A sticker: the person's pattern with their initial. Also used as their badge. */
export function sticker(people, id, style) {
  const index = Math.max(0, people.findIndex((p) => p.id === id));
  return h('span', { class: `sticker s${index}`, style }, h('b', {}, (people[index].name.trim()[0] || '').toUpperCase()));
}

/** Icon, task and small note. "note" replaces the task's own note, e.g. with what was written. */
export const taskLabel = (row, note = row.note) => h('div', { class: 'label' }, icon(iconFor(row)),
  h('div', { class: 'text' }, h('div', { class: 'task' }, row.text), note && h('div', { class: 'note' }, note)));

/** Shows a dialog and waits for the answer: the text (or true), or null when cancelled. */
export function dialog({ title, text, input, ok = 'OK', cancel = true }) {
  const box = document.getElementById('dialog');
  const field = input && h('input', { type: 'text', 'aria-label': title, maxlength: '40', autocomplete: 'off' });
  box.replaceChildren(h('form', { method: 'dialog' },
    h('h2', {}, title), text && h('p', {}, text), field,
    buttons(cancel && button('Cancel', () => box.close('')), h('button', { class: 'button main', value: 'ok' }, ok))));
  box.returnValue = '';
  box.showModal();
  field?.focus();
  return new Promise((resolve) => {
    box.addEventListener('close', () => {
      if (box.returnValue !== 'ok') resolve(null);
      else resolve(field ? field.value.trim() : true);
    }, { once: true });
  });
}

export const message = (title, text) => dialog({ title, text, cancel: false });

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function pickFile(accept, use) {
  const input = h('input', { type: 'file', accept });
  input.addEventListener('change', async () => input.files[0] && use(await input.files[0].text()));
  input.click();
}
