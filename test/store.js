// A store that lives in memory, for the tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Store } from '../js/store.js';

export const example = readFileSync(new URL('../example-tasks.txt', import.meta.url), 'utf8');

export const makeStore = async (text = example) => {
  const data = { kv: new Map(), marks: new Map() };
  const store = new Store({
    get: async (s, k) => data[s].get(k),
    set: async (s, k, v) => data[s].set(k, structuredClone(v)),
    delete: async (s, k) => data[s].delete(k),
    all: async (s) => [...data[s]],
    changeMarks: async (entries, clear) => {
      if (clear) data.marks.clear();
      for (const [k, v] of entries) if (v) data.marks.set(k, structuredClone(v)); else data.marks.delete(k);
    },
  });
  if (text) assert.deepEqual(await store.importTasks(text), []);
  return store;
};

export const find = (store, text) => [...store.byId.values()].find((x) => x.task.text === text).task;
