// Keeps the store and the database the same. Every change is first saved on the device and noted as "to send",
// so nothing is lost offline. For each item (the list, the settings, one sticker) the last change sent wins.
//
// In the database: meta { salt, check }, list, settings, marks { secret name: sticker }. All but the salt is encrypted.
import {
  decrypt, encrypt, makeKeys, newSalt, secretName,
} from './crypto.js';

const BATCH = 400;

export class Sync extends EventTarget {
  /** connect: returns the remote side, see firebase.js */
  constructor(store, connect) {
    super();
    this.store = store;
    this.connect = connect;
    this.state = 'off'; // off, connecting, password, on, error
    this.problem = '';
    this.email = '';
    this.isNew = false; // nobody has chosen a password yet
    this.seen = new Map(); // secret name -> { text, key }: stickers already opened
    this.places = {}; // the encrypted list and settings that were last opened
    this.work = Promise.resolve();
    store.addEventListener('unsent', () => this.send());
  }

  set(state, problem = '') {
    this.state = state;
    this.problem = problem;
    this.dispatchEvent(new Event('change'));
  }

  fail(error) {
    console.warn(error);
    const code = String(error?.code || error?.message || error).toLowerCase();
    if (/popup-closed|cancelled-popup/.test(code)) this.set('off');
    else if (/permission.denied/.test(code)) this.set('error', 'This Google account has no access. Check the emails in the database rules.');
    else if (/unauthorized-domain/.test(code)) this.set('error', `Add ${location.hostname} to the authorised domains in Firebase.`);
    else if (/popup-blocked/.test(code)) this.set('error', 'The browser blocked the sign-in window. Allow pop-ups and try again.');
    else this.set('error', 'Can’t reach the shared tasks. Your changes are safe on this device.');
  }

  /** When the app opens: carry on if this device was syncing. */
  async resume() {
    if (!this.store.unsent) return;
    this.set('connecting');
    try {
      this.remote = await this.connect();
      const user = await this.remote.user();
      if (user) await this.join(user);
      else this.set('error', 'You are signed out. Sign in again to keep syncing.');
    } catch (error) {
      this.fail(error);
    }
  }

  /** From a tap on the button. */
  async signIn() {
    try {
      this.remote = await this.connect();
      const user = await this.remote.signIn();
      this.set('connecting');
      await this.join(user);
    } catch (error) {
      this.fail(error);
    }
  }

  async join(user) {
    this.email = user.email;
    const meta = await this.remote.get('meta');
    const saved = await this.store.storage.get('kv', 'keys');
    if (meta && saved?.salt === meta.salt && this.store.unsent) {
      this.begin(saved);
      return;
    }
    this.isNew = !meta;
    this.set('password');
  }

  /**
   * Opens the shared data with the password, or sets it the first time. Returns a problem to show, or ''.
   * "mayReplace" is asked when this device has tasks and the shared ones would take their place.
   */
  async unlock(password, mayReplace) {
    const { store, remote } = this;
    try {
      let meta = await remote.get('meta');
      const salt = meta?.salt || newSalt();
      const keys = await makeKeys(password, salt);
      if (meta) {
        try {
          await decrypt(keys, 'check', meta.check);
        } catch {
          return 'That is not the password.';
        }
      } else {
        meta = { salt, check: await encrypt(keys, 'check', 'ok') };
        if (!await remote.create('meta', meta)) {
          this.isNew = false;
          return 'A password was just set on another device. Use that one.';
        }
      }
      const shared = Boolean(await remote.get('list'));
      if (shared && store.list && !await mayReplace()) {
        await this.stop();
        return '';
      }
      await store.storage.set('kv', 'keys', { salt, keys });
      await store.track(!shared);
      this.begin({ salt, keys });
      return '';
    } catch (error) {
      this.fail(error);
      return '';
    }
  }

  begin({ salt, keys }) {
    this.unwatch?.();
    this.keys = keys;
    this.seen.clear();
    this.places = {};
    this.first = true;
    this.unwatch = this.remote.watch((root) => {
      this.latest = root;
      this.work = this.work.then(() => this.receive(salt)).catch((error) => this.fail(error));
    }, (error) => this.fail(error));
    this.send();
  }

  /** Takes over what changed in the database, except items that still have to be sent from here. */
  async receive(salt) {
    const root = this.latest;
    const { store, keys } = this;
    if (!root || !this.unwatch) return;
    this.latest = null;
    if (root.meta?.salt !== salt) {
      // Emptied or started again elsewhere: never take that as "everything was deleted"
      this.unwatch();
      this.unwatch = null;
      this.set('error', 'The shared tasks were reset. Sign in again.');
      return;
    }
    const changes = { marks: [] };
    for (const name of ['list', 'settings']) {
      if (root[name] && root[name] !== this.places[name]) {
        changes[name] = await decrypt(keys, name, root[name]);
        this.places[name] = root[name];
      }
    }
    const marks = root.marks || {};
    const fresh = Object.entries(marks).filter(([name, text]) => this.seen.get(name)?.text !== text);
    await Promise.all(fresh.map(async ([name, text]) => {
      const [key, mark] = await decrypt(keys, name, text);
      this.seen.set(name, { text, key });
      changes.marks.push([key, mark]);
    }));
    for (const [name, { key }] of [...this.seen]) {
      if (!(name in marks)) {
        this.seen.delete(name);
        changes.marks.push([key, null]);
      }
    }
    if (this.first) {
      // Stickers that were peeled off elsewhere while this device was away
      const here = new Set([...this.seen.values()].map((s) => s.key));
      for (const key of store.marks.keys()) if (!here.has(key)) changes.marks.push([key, null]);
      this.first = false;
    }
    await store.takeOver(changes);
    if (this.state !== 'on') this.set('on');
  }

  async send() {
    const { store, remote } = this;
    if (this.sending || !this.unwatch || !store.unsent?.size) return;
    this.sending = true;
    try {
      while (store.unsent?.size && this.unwatch) {
        const batch = [...store.unsent].slice(0, BATCH);
        const values = Object.fromEntries(await Promise.all(batch.map(async ([item]) => {
          if (item === 'list' || item === 'settings') return [item, await encrypt(this.keys, item, store[item])];
          const name = await secretName(this.keys, item);
          const mark = store.marks.get(item);
          return [`marks/${name}`, mark ? await encrypt(this.keys, name, [item, mark]) : null];
        })));
        await remote.update(values);
        await store.sent(batch);
        this.dispatchEvent(new Event('change'));
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.sending = false;
    }
  }

  /** Stops syncing on this device. Tasks and stickers stay here and in the database. */
  async stop() {
    this.unwatch?.();
    this.unwatch = null;
    await this.store.untrack();
    await this.store.storage.delete('kv', 'keys');
    await this.remote?.signOut();
    this.set('off');
  }
}
