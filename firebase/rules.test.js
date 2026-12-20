// Checks database.rules.json in the Firebase emulator, both on its own and through the apps' own syncing code.
// Run with: npm run test:rules (needs Java and the dev dependencies; see README).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as app from 'firebase/app';
import * as auth from 'firebase/auth';
import * as db from 'firebase/database';
import { today } from '../demo/js/dates.js';
import { remote } from '../demo/js/firebase.js';
import { Sync as DemoSync } from '../demo/js/sync.js';
import { find, makeStore } from '../demo/test/store.js';
import { Sync as PaperSync } from '../paper/sync.js';

globalThis.location ||= { hostname: 'localhost' };
const PROJECT = 'demo-paper';
const ANN = 'ann@example.test';
const BOB = 'bob@example.test';
const EVE = 'eve@example.test';
const rules = readFileSync(new URL('database.rules.json', import.meta.url), 'utf8')
  .replaceAll('FIRST@EXAMPLE.COM', ANN).replaceAll('SECOND@EXAMPLE.COM', BOB);

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, database: { rules, host: '127.0.0.1', port: 9000 } });
});
after(() => env?.cleanup());

const as = (email, verified = true) => env.authenticatedContext(email, { email, email_verified: verified, firebase: { sign_in_provider: 'google.com' } }).database();
const nobody = () => env.unauthenticatedContext().database();
const meta = { salt: 'c2FsdA==', check: 'bG9ja2Vk' };

test('only the two accounts can read and write the shared list', async () => {
  await env.clearDatabase();
  for (const email of [ANN, BOB]) {
    await assertSucceeds(as(email).ref('spaces/paper/doc').set(`locked by ${email}`));
    await assertSucceeds(as(email).ref('spaces/paper').get());
  }
  for (const [who, database] of [['someone else', as(EVE)], ['an unverified email', as(ANN, false)], ['anonymous', nobody()]]) {
    await assertFails(database.ref('spaces/paper').get(), who);
    await assertFails(database.ref('spaces/paper/doc').get(), who);
    await assertFails(database.ref('spaces/paper/doc').set('x'), who);
    await assertFails(database.ref('spaces/paper/meta').set(meta), who);
  }
});

test('the password check can be set once, and never replaced or removed', async () => {
  await env.clearDatabase();
  await assertFails(as(ANN).ref('spaces/paper/meta').set({ salt: 'only' }));
  await assertSucceeds(as(ANN).ref('spaces/paper/meta').set(meta));
  await assertFails(as(BOB).ref('spaces/paper/meta').set({ salt: 'other', check: 'other' }));
  await assertFails(as(ANN).ref('spaces/paper/meta/salt').set('other'));
  await assertFails(as(ANN).ref('spaces/paper/meta').remove());
  await assertFails(as(ANN).ref('spaces/paper').remove());
  await assertFails(as(ANN).ref('spaces/paper').update({ meta: { salt: 'x', check: 'y' }, doc: 'z' }));
});

test('nothing else can be stored, and the list stays text', async () => {
  await env.clearDatabase();
  await assertFails(as(ANN).ref('spaces/paper/extra').set('x'));
  await assertFails(as(ANN).ref('spaces/paper/doc').set({ text: 'not locked' }));
  await assertSucceeds(as(ANN).ref('spaces/paper/doc').set('locked'));
  await assertFails(as(ANN).ref('spaces/paper/doc').remove());
  await assertFails(as(ANN).ref('spaces/other').set('x'));
  await assertFails(as(ANN).ref('/').get());
});

test('the demo keeps its own place, for the two accounts only', async () => {
  await env.clearDatabase();
  for (const email of [ANN, BOB]) {
    await assertSucceeds(as(email).ref('spaces/home').update({ meta, list: 'l', settings: 's', 'marks/abc': 'm' }));
    await assertSucceeds(as(email).ref('spaces/home/marks/abc').remove());
    await assertSucceeds(as(email).ref('spaces/home').get());
  }
  for (const database of [as(EVE), nobody()]) {
    await assertFails(database.ref('spaces/home').get());
    await assertFails(database.ref('spaces/home/list').set('x'));
  }
});

// ---- the apps' own code, signed in with Google through the emulator ----

let devices = 0;
async function account(email) {
  const project = app.initializeApp({ projectId: PROJECT, apiKey: 'fake', databaseURL: `http://127.0.0.1:9000/?ns=${PROJECT}` }, `device${++devices}`);
  const account = auth.getAuth(project);
  auth.connectAuthEmulator(account, 'http://127.0.0.1:9099', { disableWarnings: true });
  const database = db.getDatabase(project);
  db.connectDatabaseEmulator(database, '127.0.0.1', 9000);
  const credential = auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }));
  const { user } = await auth.signInWithCredential(account, credential);
  return { user, project, remote: (root) => ({ ...remote(auth, db, account, database, root), signIn: async () => user }) };
}

function local(doc = null, unsent = false) {
  return {
    doc, unsent, base: '', keys: null,
    async save(d, u) { Object.assign(this, { doc: d, unsent: u }); },
    async setBase(id) { this.base = id; },
    async setKeys(k) { this.keys = k; },
  };
}

const until = async (check, what) => {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  assert.fail(`never happened: ${what}`);
};

test('first set-up, sharing, a clash and a stranger, through the sheets app', async () => {
  await env.clearDatabase();
  const [ann, bob, eve] = await Promise.all([account(ANN), account(BOB), account(EVE)]);

  const annList = local({ text: '## A | B | daily\n- Read\n', settings: {} }, true);
  const annSync = new PaperSync(annList, async () => ann.remote('spaces/paper'), async () => true);
  await annSync.signIn();
  assert.equal(annSync.state, 'password');
  assert.equal(annSync.isNew, true);
  assert.equal(await annSync.unlock('a long shared password'), '');
  await until(() => !annList.unsent, 'the first list is sent');

  let asked = 0;
  const bobList = local();
  const bobSync = new PaperSync(bobList, async () => bob.remote('spaces/paper'), async () => { asked++; return false; });
  await bobSync.signIn();
  assert.equal(await bobSync.unlock('not the password'), 'That is not the password.');
  assert.equal(await bobSync.unlock('a long shared password'), '');
  await until(() => bobList.doc?.text === annList.doc.text, 'the list arrives');

  // What the database holds is locked: no task text in it
  let stored;
  await env.withSecurityRulesDisabled(async (c) => { stored = (await c.database().ref('spaces/paper').get()).val(); });
  assert.ok(stored.doc && stored.meta.salt);
  assert.doesNotMatch(JSON.stringify(stored), /Read/);

  // Both change it at the same moment: one wins, the other is asked, and both end with the same list
  await annList.save({ ...annList.doc, text: 'from ann\n' }, true);
  await bobList.save({ ...bobList.doc, text: 'from bob\n' }, true);
  await Promise.all([annSync.send(), bobSync.send()]);
  await until(() => !annList.unsent && !bobList.unsent && annList.doc.text === bobList.doc.text, 'both agree');
  assert.ok(asked <= 1); // Bob is asked only when Ann's change landed first; otherwise Ann takes his

  const eveSync = new PaperSync(local(), async () => eve.remote('spaces/paper'), async () => true);
  await eveSync.signIn();
  assert.equal(eveSync.state, 'error');
  assert.match(eveSync.problem, /no access/);

  await Promise.all([annSync.stop(), bobSync.stop()]);
  await Promise.all([ann, bob, eve].map((d) => app.deleteApp(d.project)));
});

test('the demo still shares tasks and stickers', async () => {
  await env.clearDatabase();
  const [ann, bob] = await Promise.all([account(ANN), account(BOB)]);
  const list = 'PEOPLE: Ann, Bob\n## Home | h | daily\n- Dishes\n';
  const annStore = await makeStore(list);
  const annSync = new DemoSync(annStore, async () => ann.remote('spaces/home'));
  await annSync.signIn();
  assert.equal(await annSync.unlock('correct horse battery', async () => true), '');
  await annStore.stick(`${find(annStore, 'Dishes').id}|${today()}|0`);
  await until(() => annStore.unsent?.size === 0, 'the demo sends');

  const bobStore = await makeStore('');
  const bobSync = new DemoSync(bobStore, async () => bob.remote('spaces/home'));
  await bobSync.signIn();
  assert.equal(await bobSync.unlock('correct horse battery', async () => true), '');
  await until(() => bobStore.marks.size === 1, 'the sticker arrives');

  await Promise.all([annSync.stop(), bobSync.stop()]);
  await Promise.all([ann, bob].map((d) => app.deleteApp(d.project)));
});
