// Locks everything with the shared password before it leaves the device.
// The keys can be stored in the browser but never read out again.

const ROUNDS = 600000; // makes guessing the password slow
const bytes = (text) => new TextEncoder().encode(text);
const toBase64 = (data) => btoa(Array.from(new Uint8Array(data), (b) => String.fromCharCode(b)).join(''));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const newSalt = () => toBase64(crypto.getRandomValues(new Uint8Array(16)));

export async function makeKeys(password, salt) {
  const base = await crypto.subtle.importKey('raw', bytes(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations: ROUNDS }, base, 512);
  const [lock, names] = await Promise.all([
    crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']),
    crypto.subtle.importKey('raw', bits.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
  ]);
  return { lock, names };
}

/** "place" is where the value is stored; a value moved somewhere else won't open. */
export async function encrypt({ lock }, place, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(place) }, lock, bytes(JSON.stringify(value)));
  const all = new Uint8Array(iv.length + data.byteLength);
  all.set(iv);
  all.set(new Uint8Array(data), iv.length);
  return toBase64(all);
}

/** Throws when the password or the place is wrong. */
export async function decrypt({ lock }, place, text) {
  const all = fromBase64(text);
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12), additionalData: bytes(place) }, lock, all.slice(12));
  return JSON.parse(new TextDecoder().decode(data));
}

/** A name that says nothing about the task or the day, but is the same on every device. */
export async function secretName({ names }, text) {
  const hash = await crypto.subtle.sign('HMAC', names, bytes(text));
  return Array.from(new Uint8Array(hash, 0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
