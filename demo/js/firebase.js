// Google sign-in and the database. The library is only loaded when syncing is used.

// Not a secret: it only says which project to talk to. The database rules decide who gets in.
const CONFIG = {
  apiKey: 'AIzaSyCdGze-6f1CnUa4Qp6beV6DoxXg1pMyhsY',
  authDomain: 'sticker-tracker-37429.firebaseapp.com',
  databaseURL: 'https://sticker-tracker-37429-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'sticker-tracker-37429',
  appId: '1:161307353051:web:3182aad47bbe3716e4d1fe',
};
const LIBRARY = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';

let loading;
/**
 * Loading early keeps the sign-in window from being blocked: it has to open right after the tap.
 * root: where this app keeps its data in the database.
 */
export function connect(root = 'spaces/home') {
  loading ||= Promise.all(['app', 'auth', 'database'].map((part) => import(`${LIBRARY}${part}.js`))).then(([app, auth, db]) => {
    const project = app.initializeApp(CONFIG);
    db.forceWebSockets(); // the other way loads scripts from the database, which the page doesn't allow
    return remote(auth, db, auth.getAuth(project), db.getDatabase(project), root);
  }).catch((error) => {
    loading = null; // so the next try loads again
    throw error;
  });
  return loading;
}

/** What the apps use of the account and the database. The rules tests run it against the emulator. */
export function remote(auth, db, account, database, root) {
  const base = db.ref(database, root);
  const at = (path) => (path ? db.child(base, path) : base);
  return {
    /** Who is still signed in from last time, or null. */
    user: async () => {
      await account.authStateReady();
      return account.currentUser;
    },
    signIn: async () => (await auth.signInWithPopup(account, new auth.GoogleAuthProvider())).user,
    signOut: () => auth.signOut(account),
    get: async (path) => (await db.get(at(path))).val(),
    /** Writes only when nothing is there yet. Returns whether it did. */
    create: async (path, value) => (await db.runTransaction(at(path), (now) => (now === null ? value : undefined))).committed,
    /** Writes only when the value there is still "expected" (null: nothing). Returns whether it did. */
    swap: async (path, expected, value) => (await db.runTransaction(at(path), (now) => ((now ?? null) === expected ? value : undefined), { applyLocally: false })).committed,
    /** Writes several places at once; null removes. */
    update: (values) => db.update(base, values),
    watch: (onValue, onError) => db.onValue(base, (snapshot) => onValue(snapshot.val()), onError),
  };
}
