// Keeps the task list the same on every device. It is saved on this device first, so nothing is lost offline,
// then sent locked with the shared password. In the database: meta { salt, check } and doc, all but the salt encrypted.
// doc is { text, settings, at }: the whole list, so the last change sent wins. When both devices changed it,
// the person chooses which to keep.
import { decrypt, encrypt, makeKeys, newSalt } from '../demo/js/crypto.js';

export class Sync extends EventTarget {
  /**
   * local: { doc, unsent, base, keys, save(doc, unsent), setBase(at), setKeys(keys) } (see app.js)
   * connect: returns the remote side, see demo/js/firebase.js
   * choose(theirs): asked when both sides changed; returns true to take theirs.
   */
  constructor(local, connect, choose) {
    super();
    Object.assign(this, { local, connect, choose });
    this.state = 'off'; // off, connecting, password, on, error
    this.problem = '';
    this.email = '';
    this.isNew = false;
    this.work = Promise.resolve();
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

  /** When the page opens: carry on if this device was syncing. */
  async resume() {
    if (!this.local.keys) return;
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
    const saved = this.local.keys;
    if (meta && saved?.salt === meta.salt) {
      this.begin(saved);
      return;
    }
    this.isNew = !meta;
    this.set('password');
  }

  /** Opens the shared list with the password, or sets it the first time. Returns a problem to show, or ''. */
  async unlock(password) {
    try {
      let meta = await this.remote.get('meta');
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
        if (!await this.remote.create('meta', meta)) {
          this.isNew = false;
          return 'A password was just set on another device. Use that one.';
        }
      }
      await this.local.setKeys({ salt, keys });
      await this.local.setBase(0); // the first time, both sides count as changed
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
    this.unwatch = this.remote.watch((root) => {
      this.latest = root;
      this.work = this.work.then(() => this.receive(salt)).catch((error) => this.fail(error));
    }, (error) => this.fail(error));
  }

  async receive(salt) {
    const root = this.latest;
    const { local } = this;
    if (!root || !this.unwatch) return;
    this.latest = null;
    if (root.meta?.salt !== salt) {
      // Emptied or started again elsewhere: never take that as "everything was deleted"
      this.unwatch();
      this.unwatch = null;
      this.set('error', 'The shared tasks were reset. Sign in again.');
      return;
    }
    const theirs = root.doc ? await decrypt(this.keys, 'doc', root.doc) : null;
    if (this.state !== 'on') this.set('on');
    if (!theirs || theirs.at === local.base) {
      await this.send();
      return;
    }
    if (local.unsent && local.doc.text !== theirs.text && !await this.choose(theirs)) {
      // Keep this device's list: it goes on top of theirs
      await local.setBase(theirs.at);
      await this.send();
      return;
    }
    await local.save(theirs, false);
    await local.setBase(theirs.at);
    this.dispatchEvent(new Event('received'));
  }

  /** Sends this device's list, if it changed. */
  async send() {
    const { local } = this;
    if (!this.unwatch || !local.unsent || this.sending) return;
    this.sending = true;
    try {
      const doc = { ...local.doc, at: Date.now() };
      await this.remote.update({ doc: await encrypt(this.keys, 'doc', doc) });
      await local.setBase(doc.at);
      if (local.doc.text === doc.text && local.doc.settings === doc.settings) await local.save(local.doc, false);
      this.dispatchEvent(new Event('change'));
    } catch (error) {
      this.fail(error);
    } finally {
      this.sending = false;
    }
    if (local.unsent) this.send(); // changed again while sending
  }

  /** Stops syncing on this device. The list stays here and in the database. */
  async stop() {
    this.unwatch?.();
    this.unwatch = null;
    await this.local.setKeys(null);
    await this.remote?.signOut();
    this.set('off');
  }
}
