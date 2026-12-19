// A circle you can put a sticker on, and the two sticker animations.
import { sticker } from './components.js';
import { h } from './dom.js';
import { isDue } from './dates.js';
import { markKey } from './store.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A slight tilt, always the same for the same circle, so stickers look placed by hand. */
function tilt(key) {
  let n = 0;
  for (const c of key) n = (n * 31 + c.charCodeAt(0)) % 997;
  return (n % 25) - 12;
}

/** Plays a few separate frames, like an old handheld game: no smooth movement in between. */
function frames(el, steps, duration) {
  if (calm()) return Promise.resolve();
  return el.animate(steps.map((step) => ({ ...step, easing: 'steps(1)' })), { duration }).finished;
}

const land = (el) => frames(el, [
  { transform: 'translateY(-72px) scale(2)' }, { transform: 'translateY(-36px) scale(1.5)' }, { transform: 'scale(1.25, .75)' },
  { transform: 'translateY(-9px)' }, { transform: 'none' }, { filter: 'invert(1)' }, { filter: 'none' }, { filter: 'none' },
], 560);

const lift = (el) => frames(el, [
  { transform: 'scale(1.25, .75)' }, { transform: 'translateY(-24px)' }, { transform: 'translateY(-60px) scale(.5)' }, { opacity: 0 }, { opacity: 0 },
], 320);

const details = new WeakMap(); // circle -> what it stands for
const busy = new WeakMap(); // circle -> true while its sticker is coming off

function draw(store, el) {
  const { task, slot, key, period } = details.get(el);
  const mark = store.marks.get(key);
  const { people } = store.settings;
  const who = mark && people.find((p) => p.id === mark.p)?.name;
  el.replaceChildren(...(mark ? [sticker(people, mark.p, { design: mark.d || '', style: { '--tilt': `${tilt(key)}deg` } })] : []));
  el.setAttribute('aria-pressed', String(Boolean(mark)));
  el.setAttribute('aria-label', [
    task.text, task.times > 1 && `circle ${slot + 1}`, period, mark?.n, who && `sticker by ${who}`,
  ].filter(Boolean).join(', '));
}

/** One circle. "period" is the spoken date, e.g. "Monday 4 January". */
export function circle(store, { task, start, slot, period }) {
  if (!isDue(task.repeat, start, store.calendar)) {
    return h('span', { class: 'circle off', role: 'img', 'aria-label': 'Not needed' });
  }
  const key = markKey(task.id, start, slot);
  const el = h('button', { type: 'button', class: 'circle', 'data-key': key });
  details.set(el, { task, slot, key, period });
  draw(store, el);
  return el;
}

/** Redraws the circles that no longer match the stored stickers, wherever the change came from. */
export function refreshCircles(store, root) {
  for (const el of root.querySelectorAll('button.circle')) {
    if (!busy.get(el) && store.marks.has(details.get(el).key) !== Boolean(el.firstChild)) draw(store, el);
  }
}

async function tap(store, el, ask) {
  const { task, key } = details.get(el);
  if (busy.get(el)) return;
  if (store.marks.has(key)) {
    busy.set(el, true);
    await lift(el.firstChild);
    busy.set(el, false);
    await store.peel(key);
    return;
  }
  const note = task.write ? await ask(task) : '';
  if (note === null) return;
  const saving = store.stick(key, note);
  draw(store, el);
  land(el.firstChild);
  await saving;
}

/** Makes every circle inside root work. "ask" returns the text for a write-in task, or null to cancel. */
export function listenForTaps(store, root, ask) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest('button.circle');
    if (el) tap(store, el, ask);
  });
}
