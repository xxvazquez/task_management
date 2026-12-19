// The building blocks every screen uses. Anything needed in two places belongs here.
import { h, icon } from './dom.js';
import { iconFor } from './icons.js';

export const button = (label, onclick, { main, ...props } = {}) => (
  h('button', { type: 'button', class: `button${main ? ' main' : ''}`, onclick, ...props }, label));

export const buttons = (...items) => h('div', { class: 'buttons' }, items);

export const choice = (label, options, value, onchange) => (
  h('div', { class: 'choice', role: 'group', 'aria-label': label }, options.map(([id, name]) => (
    h('button', { type: 'button', 'aria-pressed': String(id === value), onclick: () => onchange(id) }, name)))));

export const stepper = (label, onstep, ...extra) => h('div', { class: 'stepper' },
  h('button', { type: 'button', 'aria-label': 'Previous', onclick: () => onstep(-1) }, '‹'),
  h('strong', { 'aria-live': 'polite' }, label),
  h('button', { type: 'button', 'aria-label': 'Next', onclick: () => onstep(1) }, '›'),
  extra);

export const checkbox = (label, checked, onchange, name) => h('label', {},
  h('input', { type: 'checkbox', checked, name, onchange: onchange && ((e) => onchange(e.target.checked)) }), label);

export const select = (label, options, value, onchange, name) => h('label', { class: 'field' }, label,
  h('select', { name, onchange: onchange && ((e) => onchange(e.target.value)) }, options.map(([id, text]) => (
    h('option', { value: id, selected: id === value }, text)))));

export const textField = (label, props) => h('label', { class: 'field' }, label,
  h('input', { type: 'text', autocomplete: 'off', maxlength: '60', ...props }));

/** The top of a screen: its name and the controls that belong to all of it. */
export const screenHead = (title, ...controls) => h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'controls' }, controls));

/** A titled box. */
export const panel = (title, ...content) => h('section', { class: 'card' }, h('h2', {}, title), content);

/** A question in a form with one answer. Options are [value, what to show, spoken name]. */
export const radios = (label, name, options, value, look = '') => h('fieldset', { class: `radios ${look}` }, h('legend', {}, label),
  h('div', {}, options.map(([id, content, spoken]) => h('label', {},
    h('input', { type: 'radio', name, value: String(id), checked: String(id) === String(value), 'aria-label': spoken }),
    h('span', {}, content)))));

/** A sticker: the person's pattern with their initial or chosen picture. Also used as their badge. */
export function sticker(people, id, { design, style } = {}) {
  const index = Math.max(0, people.findIndex((p) => p.id === id));
  const picture = design ?? people[index].design;
  return h('span', { class: `sticker s${index}${picture ? ' picture' : ''}`, style },
    picture ? icon(picture) : h('b', {}, (people[index].name.trim()[0] || '').toUpperCase()));
}

/** Icon, task and small note. "note" replaces the task's own note, e.g. with what was written. */
export const taskLabel = (task, note = task.note) => h('div', { class: 'label' }, icon(iconFor(task)),
  h('div', { class: 'text' }, h('div', { class: 'task' }, task.text), note && h('div', { class: 'note' }, note)));

/**
 * Shows a dialog and waits: null when cancelled, otherwise { action, data }. "action" is 'ok' or the id of one of
 * the extra actions ([id, label]); "data" holds the values of the form fields in the body.
 */
export function dialog({ title, text, body, ok = 'OK', cancel = true, actions = [] }) {
  const box = document.getElementById('dialog');
  const form = h('form', { method: 'dialog' },
    h('h2', {}, title), text && h('p', {}, text), body,
    buttons(h('button', { class: 'button main', value: 'ok' }, ok), cancel && button('Cancel', () => box.close('')),
      actions.map(([id, label]) => h('button', { class: 'button', value: id, formNoValidate: true }, label))));
  box.replaceChildren(form);
  box.returnValue = '';
  box.showModal();
  box.scrollTop = 0;
  return new Promise((resolve) => {
    box.addEventListener('close', () => {
      resolve(box.returnValue ? { action: box.returnValue, data: Object.fromEntries(new FormData(form)) } : null);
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
