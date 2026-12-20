import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sync } from '../paper/sync.js';

globalThis.location ||= { hostname: 'localhost' };

/** One database shared by several devices. */
function database() {
  const data = {};
  const watchers = new Set();
  const tell = () => watchers.forEach((w) => w(structuredClone(data)));
  return async () => ({
    user: async () => ({ email: 'a@example.com' }),
    signIn: async () => ({ email: 'a@example.com' }),
    signOut: async () => {},
    get: async (path) => structuredClone(data[path] ?? null),
    create: async (path, value) => {
      if (data[path]) return false;
      data[path] = value;
      tell();
      return true;
    },
    update: async (values) => {
      Object.assign(data, values);
      tell();
    },
    swap: async (path, expected, value) => {
      if ((data[path] ?? null) !== expected) return false;
      data[path] = value;
      tell();
      return true;
    },
    watch: (onValue) => {
      watchers.add(onValue);
      onValue(structuredClone(data));
      return () => watchers.delete(onValue);
    },
  });
}

function device(doc = null, unsent = false) {
  return {
    doc, unsent, base: '', keys: null,
    async save(d, u) { Object.assign(this, { doc: d, unsent: u }); },
    async setBase(id) { this.base = id; },
    async setKeys(k) { this.keys = k; },
  };
}

const settle = (sync) => new Promise((resolve) => setTimeout(resolve, 20)).then(() => sync.work);

async function join(connect, local, choose = async () => true) {
  const sync = new Sync(local, connect, choose);
  await sync.signIn();
  assert.equal(await sync.unlock('a long password'), '');
  await settle(sync);
  return sync;
}

test('a list made on one device arrives on the other, locked on the way', async () => {
  const connect = database();
  const mine = device({ text: '## A | B | daily\n- Read\n', settings: { country: '', started: '2026-12-01' } }, true);
  const a = await join(connect, mine);
  assert.equal(mine.unsent, false);
  const raw = await (await connect()).get('doc');
  assert.doesNotMatch(raw, /Read/);

  const theirs = device();
  const b = await join(connect, theirs);
  assert.equal(theirs.doc.text, mine.doc.text);

  await theirs.save({ ...theirs.doc, text: '## A | B | daily\n- Read\n- Walk\n' }, true);
  await b.send();
  await settle(a);
  assert.match(mine.doc.text, /Walk/);
});

test('when both changed, the person chooses', async () => {
  const connect = database();
  await join(connect, device({ text: 'one\n', settings: {} }, true));
  let asked = 0;
  const other = device({ text: 'two\n', settings: {} }, true);
  await join(connect, other, async () => { asked++; return false; });
  assert.equal(asked, 1);
  assert.equal(other.doc.text, 'two\n');
  assert.equal(other.unsent, false); // kept, and sent on top
});

test('a wrong password is refused', async () => {
  const connect = database();
  await join(connect, device());
  const sync = new Sync(device(), connect, async () => true);
  await sync.signIn();
  assert.equal(sync.state, 'password');
  assert.equal(await sync.unlock('not it at all'), 'That is not the password.');
});

for (const winner of ['a', 'b']) {
  test(`two devices sending at the same moment never lose a change silently (${winner} is first)`, async () => {
    const connect = database();
    const asked = [];
    const keepMine = (name) => async () => { asked.push(name); return false; };
    const a = device({ text: 'start\n', settings: {} }, true);
    const syncA = await join(connect, a, keepMine('a'));
    const b = device();
    const syncB = await join(connect, b, keepMine('b'));
    await a.save({ ...a.doc, text: 'from a\n' }, true);
    await b.save({ ...b.doc, text: 'from b\n' }, true);

    // The second one's write waits for the first one's, so who wins isn't left to chance
    const [first, second] = winner === 'a' ? [syncA, syncB] : [syncB, syncA];
    const loser = winner === 'a' ? 'b' : 'a';
    let written;
    const firstWrote = new Promise((resolve) => { written = resolve; });
    const { swap: swapFirst } = first.remote;
    const { swap: swapSecond } = second.remote;
    first.remote.swap = async (...args) => {
      const done = await swapFirst(...args);
      written();
      return done;
    };
    second.remote.swap = async (...args) => {
      await firstWrote;
      return swapSecond(...args);
    };
    await Promise.all([syncA.send(), syncB.send()]);
    await settle(syncA);
    await settle(syncB);
    await settle(syncA);
    // Only one list can win, so the other one is asked; it keeps its own here, and both devices end with it
    assert.deepEqual(asked, [loser]);
    assert.equal(a.doc.text, `from ${loser}\n`);
    assert.equal(b.doc.text, `from ${loser}\n`);
  });
}

test('a failed write is not shown as shared, and is not retried in a loop', async () => {
  const connect = database();
  const a = device({ text: 'start\n', settings: {} }, true);
  const sync = await join(connect, a);
  let tries = 0;
  sync.remote.swap = async () => { tries++; throw new Error('offline'); };
  await a.save({ ...a.doc, text: 'changed\n' }, true);
  await sync.send();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(tries, 1);
  assert.equal(a.unsent, true);
  assert.equal(sync.state, 'error');
});
