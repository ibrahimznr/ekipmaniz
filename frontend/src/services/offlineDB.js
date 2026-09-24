/**
 * Offline DB — IndexedDB üzerinden pending op kuyruğu.
 *
 * Store: `pendingOps` — { op_id, entity, action, data, client_ts, status, attempts, last_error, created_at }
 * status:  "pending" | "syncing" | "failed"
 */

import { openDB } from 'idb';

const DB_NAME = 'ekipmaniz-offline';
const DB_VERSION = 1;
const STORE = 'pendingOps';

let _dbPromise = null;

function getDB() {
  if (!_dbPromise) {
    _dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'op_id' });
          store.createIndex('by_status', 'status');
          store.createIndex('by_entity', 'entity');
          store.createIndex('by_created', 'created_at');
        }
      },
    });
  }
  return _dbPromise;
}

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
