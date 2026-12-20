import test from 'node:test';
import assert from 'node:assert/strict';
import { decrypt, encrypt, makeKeys, newSalt } from '../js/crypto.js';
import { today } from '../js/dates.js';
import { Sync } from '../js/sync.js';
import { find, makeStore } from './store.js';

const LIST = 'PEOPLE: Ann, Bob\n## Home | h | daily\n- Dishes\n- Sweep\n';
const PASSWORD = 'correct horse battery';

/** A database in memory, shared by several devices. */
function database() {
  const root = {};
  const devices = new Set();
  const tell = (d) => d.online && d.onValue?.(structuredClone(Object.keys(root).length ? root : null));
  return {
    root,
    tellAll: () => devices.forEach(tell),
    device() {
      const d = { online: true, onValue: null, refuse: false };
      devices.add(d);
      const api = {
        user: async () => ({ email: 'ann@example.com' }),
        signIn: async () => ({ email: 'ann@example.com' }),
        signOut: async () => {},
        get: async (path) => {
          if (d.refuse) throw Object.assign(new Error('Permission denied'), { code: 'PERMISSION_DENIED' });
          return structuredClone(root[path] ?? null);
        },
        create: async (path, value) => (root[path] ? false : Boolean(root[path] = value)),
        update: async (values) => {
          if (!d.online) throw new Error('offline');
          for (const [path, value] of Object.entries(values)) {
            const [name, key] = path.split('/');
            if (!key) root[name] = value;
            else if (value === null) delete root.marks?.[key];
            else (root.marks ||= {})[key] = value;
          }
          devices.forEach(tell);
        },
        watch: (onValue) => {
          d.onValue = onValue;
          tell(d);
          return () => { d.onValue = null; };
        },
      };
      return Object.assign(d, { connect: async () => api, reconnect: () => { d.online = true; tell(d); } });
    },
  };
}

const until = async (check) => {
  for (let i = 0; i < 400; i += 1) {
    if (check()) return;
    await new Promise((r) => { setTimeout(r, 5); });
  }
  assert.fail(`never happened: ${check}`);
};

async function device(db, text) {
  const remote = db.device();
  const store = await makeStore(text);
  const sync = new Sync(store, remote.connect);
  await sync.signIn();
  return { remote, store, sync };
}

async function pair() {
  const db = database();
  const one = await device(db, LIST);
  assert.equal(one.sync.isNew, true);
  assert.equal(await one.sync.unlock(PASSWORD), '');
  await until(() => one.store.unsent.size === 0 && one.sync.state === 'on');
  const two = await device(db, '');
  assert.equal(two.sync.isNew, false);
  assert.equal(await two.sync.unlock('wrong password'), 'That is not the password.');
  assert.equal(await two.sync.unlock(PASSWORD), '');
  await until(() => two.store.list);
  return { db, one, two, key: (slot = 0, task = 'Dishes') => `${find(one.store, task).id}|${today()}|${slot}` };
}

test('a locked value only opens with the same password, in the same place', async () => {
  const salt = newSalt();
  const keys = await makeKeys(PASSWORD, salt);
  const text = await encrypt(keys, 'list', { a: 'ąę' });
  assert.deepEqual(await decrypt(await makeKeys(PASSWORD, salt), 'list', text), { a: 'ąę' });
  await assert.rejects(decrypt(keys, 'settings', text));
  await assert.rejects(decrypt(await makeKeys('something else', salt), 'list', text));
});

test('tasks, settings, stickers and stats are the same on both devices', async () => {
  const { db, one, two, key } = await pair();
  assert.equal(two.store.settings.people[1].name, 'Bob');
  await one.store.stick(key());
  await two.store.setMe('b');
  await two.store.stick(key(0, 'Sweep'));
  await until(() => one.store.marks.size === 2 && two.store.marks.size === 2);
  assert.deepEqual(one.store.stats(), two.store.stats());
  assert.deepEqual(one.store.stats().shared.total, { a: 1, b: 1 });
  await two.store.peel(key());
  await until(() => one.store.marks.size === 1);
  await two.store.editList((list) => { list.pages[0].name = 'Our home'; });
  await until(() => one.store.list.pages[0].name === 'Our home');
  // Nothing readable is stored, and no task or day shows in the names
  const stored = JSON.stringify(db.root);
  for (const word of ['Dishes', 'Our home', 'Ann', 'Bob', today(), find(one.store, 'Dishes').id]) assert.ok(!stored.includes(word), word);
});

test('changes made offline arrive later, and peeled stickers stay off', async () => {
  const { one, two, key } = await pair();
  await one.store.stick(key());
  await until(() => two.store.marks.size === 1);
  two.remote.online = false;
  await two.store.stick(key(0, 'Sweep'));
  await until(() => two.sync.state === 'error');
  await one.store.peel(key());
  assert.equal(two.store.marks.size, 2);
  two.remote.online = true;
  // The app was closed and opened again
  const again = new Sync(two.store, two.remote.connect);
  await again.resume();
  await until(() => one.store.marks.size === 1 && two.store.marks.size === 1 && two.store.unsent.size === 0);
  assert.ok(one.store.marks.has(key(0, 'Sweep')));
});

test('an emptied database never empties a device', async () => {
  const { db, one, key } = await pair();
  await one.store.stick(key());
  await until(() => one.store.unsent.size === 0);
  delete db.root.meta;
  delete db.root.list;
  delete db.root.marks;
  db.tellAll();
  await until(() => one.sync.state === 'error');
  assert.equal(one.store.marks.size, 1);
  assert.ok(one.store.list);
});

test('shared tasks only replace the ones here when allowed', async () => {
  const { db } = await pair();
  const three = await device(db, '## Mine | m | daily\n- Own task\n');
  await three.sync.unlock(PASSWORD, async () => false);
  assert.equal(three.sync.state, 'off');
  assert.ok(find(three.store, 'Own task'));
  await three.sync.signIn();
  await three.sync.unlock(PASSWORD, async () => true);
  await until(() => three.store.list.pages[0].name === 'Home: h');
});

test('an account without access is told so', async () => {
  const db = database();
  const remote = db.device();
  remote.refuse = true;
  const sync = new Sync(await makeStore(LIST), remote.connect);
  await sync.signIn();
  assert.equal(sync.state, 'error');
  assert.match(sync.problem, /no access/);
});
