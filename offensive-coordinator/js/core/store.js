// Persistent storage layer. Everything lives in localStorage under one versioned key.
// Collections are plain arrays of records with `id`, `createdAt`, `updatedAt`.
const KEY = 'boc.v1';
const COLLECTIONS = ['identities', 'plays', 'players', 'scouting', 'gamePlans', 'customSystems', 'analyticsRuns', 'settings'];

const listeners = new Set();

function empty() {
  const s = { schema: 1, activeIdentityId: null, settings: {} };
  for (const c of COLLECTIONS) if (c !== 'settings') s[c] = [];
  return s;
}

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw);
    const base = empty();
    return { ...base, ...parsed };
  } catch (err) {
    console.warn('Store load failed, starting empty', err);
    return empty();
  }
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Store save failed', err);
    throw new Error('Could not save: storage is full or unavailable.');
  }
  listeners.forEach((fn) => fn(state));
}

export const uid = (prefix = 'id') =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const now = () => new Date().toISOString();

export const store = {
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  all(collection) {
    return state[collection] || [];
  },
  get(collection, id) {
    return (state[collection] || []).find((r) => r.id === id) || null;
  },
  // Insert or update by id. Updating never creates a duplicate.
  upsert(collection, record) {
    const list = state[collection];
    const t = now();
    if (!record.id) {
      record = { ...record, id: uid(collection.slice(0, 3)), createdAt: t, updatedAt: t };
      list.push(record);
    } else {
      const idx = list.findIndex((r) => r.id === record.id);
      if (idx >= 0) {
        record = { ...list[idx], ...record, updatedAt: t };
        list[idx] = record;
      } else {
        record = { ...record, createdAt: record.createdAt || t, updatedAt: t };
        list.push(record);
      }
    }
    persist();
    return record;
  },
  remove(collection, id) {
    state[collection] = state[collection].filter((r) => r.id !== id);
    persist();
  },
  setActiveIdentity(id) {
    state.activeIdentityId = id;
    persist();
  },
  activeIdentity() {
    return store.get('identities', state.activeIdentityId) || store.all('identities')[0] || null;
  },
  exportJSON() {
    return JSON.stringify(state, null, 2);
  },
  importJSON(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || parsed.schema !== 1) throw new Error('Not a valid coordinator export.');
    state = { ...empty(), ...parsed };
    persist();
  },
  reset() {
    state = empty();
    persist();
  },
};
