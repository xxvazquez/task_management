// The Tasks screen: add, change, move and remove tasks and pages.
import { button, buttons, checkbox, dialog, radios, select, sticker, taskLabel, textField } from './components.js';
import { REPEATS } from './dates.js';
import { h, heading, icon } from './dom.js';
import { iconFor, iconNames } from './icons.js';
import { edit, newPage, newTask, tasksOf } from './tasks.js';

const owners = (store) => [['', 'Shared'], ...store.settings.people.map((p) => [p.id, p.name])];
const MOVES = { up: -1, down: 1 };
const moveActions = [['up', 'Move up'], ['down', 'Move down']];

const pictures = (names) => names.map((name) => [name, icon(name), name.replaceAll('-', ' ')]);

/** Lets a person choose their sticker. Stickers already on the sheets keep their picture. */
export async function chooseSticker(store, id) {
  const { people } = store.settings;
  const person = people.find((p) => p.id === id);
  const { creatures, icons } = await iconNames();
  const answer = await dialog({
    title: `${person.name}: choose a sticker`,
    body: radios('New stickers', 'design', [
      ['', sticker(people, id, { design: '' }), 'Initial'],
      ...[...creatures, ...icons].map((name) => [name, sticker(people, id, { design: name }), name.replaceAll('-', ' ')]),
    ], person.design, 'grid stickers'),
  });
  if (answer) await store.setPerson(id, { design: answer.data.design });
}

async function editTask(store, page, bandIndex, existing) {
  const last = page.bands[bandIndex].tasks.at(-1);
  // A new task starts like the one above it: same owner, same days
  const task = existing || newTask({ who: last?.who || '', repeat: last?.repeat || REPEATS[page.kind][0][0] });
  const { icons } = await iconNames();
  const places = store.list.pages.filter((p) => p.kind === page.kind)
    .flatMap((p) => p.bands.map((b, i) => [`${p.id} ${i}`, [p.name, b.label].filter(Boolean).join(': ')]));
  const answer = await dialog({
    title: existing ? 'Change task' : 'New task',
    ok: 'Save',
    body: [
      textField('Task', { name: 'text', value: task.text, required: true }),
      textField('Small note', { name: 'note', value: task.note }),
      radios('Whose?', 'who', owners(store), task.who),
      radios('Circles', 'times', [1, 2, 3].map((n) => [n, String(n)]), task.times),
      REPEATS[page.kind].length > 1 && radios('When?', 'repeat', REPEATS[page.kind], task.repeat),
      checkbox('Ask what it was when sticking', task.write, null, 'write'),
      places.length > 1 && select('Page', places, `${page.id} ${bandIndex}`, null, 'place'),
      h('details', {}, h('summary', {}, 'Icon ', icon(iconFor(task))),
        radios('', 'icon', [['', 'Auto', 'Automatic'], ...pictures(icons)], task.icon, 'grid')),
    ],
    actions: existing ? [...moveActions, ['delete', 'Delete']] : [],
  });
  if (!answer) return;
  const { action, data } = answer;
  if (MOVES[action]) {
    await store.editList((list) => {
      edit.move(list.pages.find((p) => p.id === page.id).bands[bandIndex].tasks, task.id, MOVES[action]);
    });
  } else if (action === 'delete') {
    if (await dialog({ title: `Delete “${task.text}”?`, text: 'Its stickers still count in Stats.', ok: 'Delete' })) {
      await store.editList((list) => edit.remove(list, [task.id]));
    }
  } else if (data.text.trim()) {
    const [pageId, band] = (data.place || `${page.id} ${bandIndex}`).split(' ');
    await store.editList((list) => edit.place(list, {
      ...task,
      text: data.text.trim(),
      note: data.note.trim(),
      who: data.who,
      times: Number(data.times),
      repeat: data.repeat || task.repeat,
      write: Boolean(data.write),
      icon: data.icon,
    }, pageId, Number(band)));
  }
}

async function editPage(store, kind, existing) {
  const page = existing || newPage('', kind);
  const whose = new Set(tasksOf(page).map((t) => t.who));
  const answer = await dialog({
    title: existing ? 'Change page' : 'New page',
    ok: 'Save',
    body: [
      textField('Name', { name: 'name', value: page.name, required: true }),
      page.bands.map((b, i) => textField(page.bands.length > 1 ? `Heading ${i + 1}` : 'Heading (optional)', { name: `band${i}`, value: b.label })),
      existing && textField('Add a heading', { name: 'added' }),
      tasksOf(page).length > 0 && radios('All tasks here', 'who', [...(whose.size > 1 ? [['mixed', 'Mixed']] : []), ...owners(store)],
        whose.size > 1 ? 'mixed' : [...whose][0]),
    ],
    actions: existing ? [...moveActions, ['delete', 'Delete']] : [],
  });
  if (!answer) return;
  const { action, data } = answer;
  if (MOVES[action]) {
    await store.editList((list) => {
      // Only pages of the same kind are neighbours on the screen
      const same = list.pages.filter((p) => p.kind === kind);
      edit.move(same, page.id, MOVES[action]);
      list.pages = [...list.pages.filter((p) => p.kind !== kind), ...same];
    });
  } else if (action === 'delete') {
    const n = tasksOf(page).length;
    if (await dialog({ title: `Delete “${page.name}”?`, text: `${n} ${n === 1 ? 'task' : 'tasks'} will go. Stickers still count in Stats.`, ok: 'Delete' })) {
      await store.editList((list) => {
        edit.remove(list, tasksOf(page).map((t) => t.id));
        list.pages = list.pages.filter((p) => p.id !== page.id);
      });
    }
  } else if (data.name.trim()) {
    await store.editList((list) => {
      if (!existing) list.pages.push(page);
      const target = list.pages.find((p) => p.id === page.id);
      target.name = data.name.trim();
      target.bands.forEach((b, i) => { b.label = data[`band${i}`].trim(); });
      if (data.added?.trim()) target.bands.push({ label: data.added.trim(), tasks: [] });
      // A heading whose name was cleared goes, unless tasks still need it
      if (target.bands.length > 1) target.bands = target.bands.filter((b) => b.label || b.tasks.length);
      if (data.who !== undefined && data.who !== 'mixed') for (const t of tasksOf(target)) t.who = data.who;
    });
  }
}

/** The pages of one kind, with everything on them clickable. */
export function editorCards(store, kind) {
  const names = Object.fromEntries(owners(store));
  return [
    h('div', { class: 'cards' }, store.list.pages.filter((p) => p.kind === kind).map((page) => h('section', { class: 'card' },
      h('div', { class: 'title' }, h('h2', {}, heading(page.name)), button('Edit', () => editPage(store, kind, page), { 'aria-label': `Edit ${page.name}` })),
      page.bands.map((band, i) => [
        band.label && h('h3', {}, band.label),
        h('ul', {}, band.tasks.map((task) => h('li', {},
          h('button', { type: 'button', class: 'row-button', onclick: () => editTask(store, page, i, task) },
            taskLabel(task), h('span', { class: 'who' }, names[task.who]))))),
        button('+ Add a task', () => editTask(store, page, i), { class: 'button add' }),
      ])))),
    buttons(button('+ Add a page', () => editPage(store, kind), { main: true })),
  ];
}
