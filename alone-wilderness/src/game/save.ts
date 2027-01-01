// IndexedDB persistence with checksums so corrupt or half-written saves are detected, not loaded.
const DB_NAME = 'alone-the-wilderness';
const STORE = 'saves';
const VERSION = 1;
export const SAVE_FORMAT = 2;

export interface SaveEnvelope {
  format: number;
  savedAt: number;
  label: string;
  checksum: string;
  body: string; // JSON of the game snapshot
}

export interface SlotInfo {
  key: string;
  ok: boolean;
  label: string;
  savedAt: number;
  error?: string;
}

function fnv(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0') + ':' + str.length.toString(16);
}

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB is unavailable in this browser.')); return; }
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not open save database.'));
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Save transaction aborted.'));
  }));
}

export async function writeSave(key: string, label: string, snapshot: object): Promise<void> {
  const body = JSON.stringify(snapshot);
  const env: SaveEnvelope = { format: SAVE_FORMAT, savedAt: Date.now(), label, checksum: fnv(body), body };
  await tx('readwrite', (s) => s.put(env, key));
}

export async function readSave(key: string): Promise<{ ok: true; env: SaveEnvelope; snapshot: Record<string, unknown> } | { ok: false; error: string }> {
  let raw: unknown;
  try {
    raw = await tx('readonly', (s) => s.get(key));
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (!raw) return { ok: false, error: 'Empty slot.' };
  const env = raw as SaveEnvelope;
  if (typeof env !== 'object' || env.format !== SAVE_FORMAT || typeof env.body !== 'string') {
    return { ok: false, error: 'Unrecognised save format.' };
  }
  if (fnv(env.body) !== env.checksum) return { ok: false, error: 'Save data is damaged (checksum mismatch).' };
  try {
    const snapshot = JSON.parse(env.body) as Record<string, unknown>;
    if (!snapshot || typeof snapshot !== 'object') throw new Error('bad');
    return { ok: true, env, snapshot };
  } catch {
    return { ok: false, error: 'Save data could not be read.' };
  }
}

export async function listSaves(keys: string[]): Promise<SlotInfo[]> {
  const out: SlotInfo[] = [];
  for (const key of keys) {
    const r = await readSave(key);
    if (r.ok) out.push({ key, ok: true, label: r.env.label, savedAt: r.env.savedAt });
    else if (r.error === 'Empty slot.') out.push({ key, ok: false, label: 'Empty', savedAt: 0 });
    else out.push({ key, ok: false, label: 'Damaged', savedAt: 0, error: r.error });
  }
  return out;
}

export async function deleteSave(key: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(key));
}
