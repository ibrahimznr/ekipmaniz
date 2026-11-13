/**
 * Offline DB — IndexedDB üzerinden pending op kuyruğu + okuma önbelleği + yerel kayıtlar.
 *
 * Stores:
 *  - pendingOps:   { op_id, entity, action, data, client_ts, status, attempts, last_error, created_at }
 *  - readCache:    { key, user_id, firma, url, params, data, fetched_at }   (keyPath: key; index by_user)
 *  - localRecords: çevrimdışı oluşturulan/değiştirilen kayıtların son hali
 *                  { entity, id, data, op_id, status }                     (keyPath: [entity, id])
 */

import { openDB } from 'idb';

const DB_NAME = 'ekipmaniz-offline';
const DB_VERSION = 2;
const STORE = 'pendingOps';
const READ_CACHE = 'readCache';
const LOCAL_RECORDS = 'localRecords';

let _dbPromise = null;

function getDB() {
  if (!_dbPromise) {
    _dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'op_id' });
          store.createIndex('by_status', 'status');
          store.createIndex('by_entity', 'entity');
          store.createIndex('by_created', 'created_at');
        }
        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains(READ_CACHE)) {
            const rc = db.createObjectStore(READ_CACHE, { keyPath: 'key' });
            rc.createIndex('by_user', 'user_id');
            rc.createIndex('by_fetched', 'fetched_at');
          }
          if (!db.objectStoreNames.contains(LOCAL_RECORDS)) {
            const lr = db.createObjectStore(LOCAL_RECORDS, { keyPath: ['entity', 'id'] });
            lr.createIndex('by_entity', 'entity');
            lr.createIndex('by_op', 'op_id');
          }
        }
      },
    });
  }
  return _dbPromise;
}

// ===== pendingOps API =====

export async function enqueueOp({ entity, action, data }) {
  const db = await getDB();
  const op = {
    op_id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    entity,
    action,
    data,
    client_ts: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
    last_error: null,
    created_at: new Date().toISOString(),
  };
  await db.put(STORE, op);
  return op;
}

export async function getPendingOps() {
  const db = await getDB();
  return db.getAllFromIndex(STORE, 'by_created');
}

export async function countPendingOps() {
  const db = await getDB();
  return db.count(STORE);
}

export async function removeOp(op_id) {
  const db = await getDB();
  await db.delete(STORE, op_id);
}

export async function markSyncing(op_id) {
  const db = await getDB();
  const op = await db.get(STORE, op_id);
  if (op) {
    op.status = 'syncing';
    op.attempts = (op.attempts || 0) + 1;
    await db.put(STORE, op);
  }
}

export async function markFailed(op_id, error) {
  const db = await getDB();
  const op = await db.get(STORE, op_id);
  if (op) {
    op.status = 'failed';
    op.last_error = String(error).slice(0, 500);
    await db.put(STORE, op);
  }
}

export async function clearAllOps() {
  const db = await getDB();
  await db.clear(STORE);
}

// Backward-compat shim (eski kod `refreshPendingCount()` çağırıyordu)
export async function refreshPendingCount() {
  try {
    const n = await countPendingOps();
    try { window.dispatchEvent(new CustomEvent('ekipmaniz:pending-count', { detail: n })); } catch {}
    return n;
  } catch { return 0; }
}

// ===== readCache API =====

export async function getReadCache(key) {
  const db = await getDB();
  return db.get(READ_CACHE, key);
}

export async function putReadCache(entry) {
  const db = await getDB();
  await db.put(READ_CACHE, entry);
}

export async function listReadCacheForUser(userId) {
  const db = await getDB();
  return db.getAllFromIndex(READ_CACHE, 'by_user', userId);
}

export async function deleteReadCacheForUser(userId) {
  const db = await getDB();
  const keys = await db.getAllKeysFromIndex(READ_CACHE, 'by_user', userId);
  const tx = db.transaction(READ_CACHE, 'readwrite');
  await Promise.all(keys.map((k) => tx.store.delete(k)));
  await tx.done;
}

export async function clearReadCache() {
  const db = await getDB();
  await db.clear(READ_CACHE);
}

// ===== localRecords API =====

export async function upsertLocalRecord({ entity, id, data, op_id, status }) {
  const db = await getDB();
  await db.put(LOCAL_RECORDS, { entity, id, data, op_id, status, updated_at: new Date().toISOString() });
}

export async function getLocalRecordsFor(entity) {
  const db = await getDB();
  return db.getAllFromIndex(LOCAL_RECORDS, 'by_entity', entity);
}

export async function deleteLocalRecord(entity, id) {
  const db = await getDB();
  await db.delete(LOCAL_RECORDS, [entity, id]);
}

export async function deleteLocalRecordsForOp(op_id) {
  const db = await getDB();
  const all = await db.getAllFromIndex(LOCAL_RECORDS, 'by_op', op_id);
  const tx = db.transaction(LOCAL_RECORDS, 'readwrite');
  await Promise.all(all.map((r) => tx.store.delete([r.entity, r.id])));
  await tx.done;
}

export async function clearLocalRecords() {
  const db = await getDB();
  await db.clear(LOCAL_RECORDS);
}

// Compat shims for Prompt A tools:
const offlineDB = {
  getPendingCount: countPendingOps,
  clearAll: async () => {
    await clearAllOps();
    await clearReadCache();
    await clearLocalRecords();
  },
};
export default offlineDB;
