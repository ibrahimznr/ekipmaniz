/**
 * Offline DB — IndexedDB üzerinden pending op kuyruğu + okuma önbelleği + yerel kayıtlar.
 *
 * Stores:
 *  - pendingOps:   { op_id, user_id, firma, entity, action, data, client_ts, status, attempts, last_error, created_at }
 *  - readCache:    { key, user_id, firma, url, params, data, fetched_at }   (keyPath: key = user|firma|url|params)
 *  - localRecords: çevrimdışı oluşturulan/değiştirilen kayıtların son hali
 *                  { entity, id, user_id, firma, data, op_id, status }     (keyPath: [entity, id])
 *  - pendingFiles: { file_id, op_id, record_id, user_id, status, ... }
 *
 * Kullanıcı ayrımı (bkz. oturumSahibi.js): okuma fonksiyonları yalnızca o anki kullanıcı+firmanın
 * kayıtlarını döndürür; başka kullanıcının kuyruğu ne listelenir ne de senkronize edilir.
 */

import { openDB } from 'idb';
import { aktifSahip, sahibeAit, kullaniciyaAit } from './oturumSahibi';

const DB_NAME = 'ekipmaniz-offline';
const DB_VERSION = 4;
const STORE = 'pendingOps';
const READ_CACHE = 'readCache';
const LOCAL_RECORDS = 'localRecords';
const PENDING_FILES = 'pendingFiles';

let _dbPromise = null;

/**
 * v4 göçü: sahipsiz eski kayıtları damgala. readCache anahtarında firma yoktu → tamamen silinir
 * (yalnızca önbellek). Sahipsiz pendingOps, cihazda o an oturumu açık kullanıcıya atanır;
 * localRecords sahibini bağlı olduğu op'tan alır, sahibi bulunamayan yerel kayıt silinir.
 */
async function v4Gocu(tx) {
  const sahip = aktifSahip();
  if (tx.objectStoreNames.contains(READ_CACHE)) await tx.objectStore(READ_CACHE).clear();
  const ops = tx.objectStore(STORE);
  let c = await ops.openCursor();
  while (c) {
    const op = c.value;
    if (!op.user_id && sahip) await c.update({ ...op, user_id: sahip.user_id, firma: sahip.firma });
    else if (op.user_id && op.firma === undefined && sahip && String(op.user_id) === sahip.user_id) {
      await c.update({ ...op, firma: sahip.firma });
    }
    c = await c.continue();
  }
  if (!tx.objectStoreNames.contains(LOCAL_RECORDS)) return;
  let lc = await tx.objectStore(LOCAL_RECORDS).openCursor();
  while (lc) {
    const r = lc.value;
    const op = r.op_id ? await ops.get(r.op_id) : null;
    const uid = op?.user_id ? String(op.user_id) : null;
    if (!uid) {
      await lc.delete();
    } else {
      const firma = op.firma ?? (sahip && sahip.user_id === uid ? sahip.firma : null);
      await lc.update({ ...r, user_id: uid, firma });
    }
    lc = await lc.continue();
  }
}

function getDB() {
  if (!_dbPromise) {
    _dbPromise = openDB(DB_NAME, DB_VERSION, {
      async upgrade(db, oldVersion, _newVersion, tx) {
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
        if (oldVersion < 3) {
          if (!db.objectStoreNames.contains(PENDING_FILES)) {
            const pf = db.createObjectStore(PENDING_FILES, { keyPath: 'file_id' });
            pf.createIndex('by_op', 'op_id');
            pf.createIndex('by_record', 'record_id');
            pf.createIndex('by_status', 'status');
          }
        }
        if (oldVersion > 0 && oldVersion < 4) {
          await v4Gocu(tx);
        }
      },
    });
  }
  return _dbPromise;
}

// ===== pendingOps API =====

export async function enqueueOp({ entity, action, data, base_updated_at, force, user_id }) {
  const db = await getDB();
  const sahip = aktifSahip();
  const op = {
    op_id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    entity, action, data,
    // Kaydın okunduğu andaki updated_at ("" = kayıt yoktu; null = kontrol yok)
    base_updated_at: base_updated_at ?? null,
    force: !!force,
    user_id: user_id ? String(user_id) : (sahip?.user_id || null),
    firma: sahip?.firma ?? null,
    client_ts: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
    last_error: null,
    created_at: new Date().toISOString(),
  };
  await db.put(STORE, op);
  return op;
}

/** Aynı kayda ait pending op'ları birleştir (create+update→create, create+delete→sil, update+update→son). */
export async function coalescePendingOps({ entity, record_id }) {
  if (!entity || !record_id) return;
  const db = await getDB();
  const all = await db.getAllFromIndex(STORE, 'by_entity', entity);
  const same = all.filter((o) => kullaniciyaAit(o) && o.status === 'pending' && o.data?.id === record_id)
                  .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  if (same.length < 2) return;
  const hasCreate = same.find((o) => o.action === 'create');
  const lastDelete = [...same].reverse().find((o) => o.action === 'delete');
  if (hasCreate && lastDelete) {
    // create + delete → ikisini de sil
    for (const o of same) await db.delete(STORE, o.op_id);
    return;
  }
  const last = same[same.length - 1];
  // Tek bir op'u koru: create varsa create, yoksa son update. Çakışma kontrolü için ilk okunan
  // updated_at korunur (aradaki düzenlemeler aynı cihazda yapıldı).
  // Veri: tüm işlemler sırayla birleştirilir (kısmi güncellemelerde önceki alanlar kaybolmasın).
  const birlesik = same.reduce((acc, o) => ({ ...acc, ...(o.data || {}) }), {});
  const keeper = hasCreate
    ? { ...hasCreate, data: { ...hasCreate.data, ...birlesik } }
    : { ...last, data: birlesik, base_updated_at: same[0].base_updated_at ?? last.base_updated_at };
  for (const o of same) {
    if (o.op_id === keeper.op_id) continue;
    // Silinen op'a bağlı bekleyen dosyalar korunan op'a taşınır
    for (const f of await db.getAllFromIndex(PENDING_FILES, 'by_op', o.op_id)) {
      await db.put(PENDING_FILES, { ...f, op_id: keeper.op_id });
    }
    await db.delete(STORE, o.op_id);
  }
  await db.put(STORE, keeper);
}

/** Op verisini güncelle (ör. bekleyen fotoğraf yüklendikten sonra storage_path eklemek için). */
export async function updateOpData(op_id, data) {
  const db = await getDB();
  const op = await db.get(STORE, op_id);
  if (op) await db.put(STORE, { ...op, data });
}

// ===== pendingFiles API =====
// Çevrimdışıyken seçilen dosyalar (Blob) bir op'a bağlı bekler; senkronizasyonda op gönderilmeden
// önce `upload_url`'e yüklenir ve dönen {url, storage_path} op.data[field] dizisine eklenir.

export async function addPendingFile({ op_id, blob, name, type, upload_url, field, meta }) {
  const sahip = aktifSahip();
  const db = await getDB();
  const rec = {
    file_id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `f-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    op_id, blob, name: name || 'dosya', type: type || blob?.type || 'application/octet-stream',
    upload_url, field, meta: meta || {},
    user_id: sahip?.user_id || null, firma: sahip?.firma ?? null,
    status: 'pending', created_at: new Date().toISOString(),
  };
  await db.put(PENDING_FILES, rec);
  return rec;
}

export async function getPendingFilesForOp(op_id) {
  const db = await getDB();
  const all = await db.getAllFromIndex(PENDING_FILES, 'by_op', op_id);
  return all.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export async function removePendingFile(file_id) {
  const db = await getDB();
  await db.delete(PENDING_FILES, file_id);
}

/** Yalnızca o anki kullanıcının op'ları (giriş yoksa boş). */
export async function getPendingOps() {
  const sahip = aktifSahip();
  if (!sahip) return [];
  const db = await getDB();
  const all = await db.getAllFromIndex(STORE, 'by_created');
  return all.filter((o) => kullaniciyaAit(o, sahip));
}

export async function countPendingOps() {
  return (await getPendingOps()).length;
}

/** O anki kullanıcının gönderilmemiş kayıtları: pendingOps + pendingFiles. */
export async function countUnsyncedForCurrentUser() {
  const sahip = aktifSahip();
  if (!sahip) return 0;
  const ops = await getPendingOps();
  const opIds = new Set(ops.map((o) => o.op_id));
  const db = await getDB();
  const files = await db.getAll(PENDING_FILES);
  const dosyaSayisi = files.filter((f) => kullaniciyaAit(f, sahip) || (f.op_id && opIds.has(f.op_id))).length;
  return ops.length + dosyaSayisi;
}

/** Bir kullanıcının kuyruğunu (op + dosya + yerel kayıt) siler — "yine de çık ve sil". */
export async function deleteQueueForUser(userId) {
  if (!userId) return;
  const uid = String(userId);
  const db = await getDB();
  const ops = (await db.getAll(STORE)).filter((o) => String(o.user_id || '') === uid);
  const opIds = new Set(ops.map((o) => o.op_id));
  const files = (await db.getAll(PENDING_FILES))
    .filter((f) => String(f.user_id || '') === uid || (f.op_id && opIds.has(f.op_id)));
  const tx = db.transaction([STORE, PENDING_FILES], 'readwrite');
  await Promise.all([
    ...ops.map((o) => tx.objectStore(STORE).delete(o.op_id)),
    ...files.map((f) => tx.objectStore(PENDING_FILES).delete(f.file_id)),
  ]);
  await tx.done;
}

export async function removeOp(op_id) {
  const db = await getDB();
  await db.delete(STORE, op_id);
  for (const f of await db.getAllFromIndex(PENDING_FILES, 'by_op', op_id)) {
    await db.delete(PENDING_FILES, f.file_id);
  }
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

export async function markFailed(op_id, error, statusKind, server_doc) {
  const db = await getDB();
  const op = await db.get(STORE, op_id);
  if (op) {
    op.status = statusKind || 'failed'; // 'failed'|'conflict'|'forbidden'|'invalid'
    op.last_error = String(error).slice(0, 500);
    op.next_retry_at = null;
    if (server_doc !== undefined) op.server_doc = server_doc; // çakışmada sunucudaki güncel kayıt
    await db.put(STORE, op);
  }
}

/** Bir kayıt için çakışmada bekleyen işlem var mı? Varsa o kaydın sonraki işlemleri de bekler. */
export function cakismaliKayitAnahtarlari(ops) {
  return new Set(ops.filter((o) => o.status === 'conflict' && o.data?.id).map((o) => `${o.entity}|${o.data.id}`));
}

/**
 * Çakışmayı çöz.
 *  - 'benim': çakışan işlem ve aynı kayda sonradan eklenen bekleyen işlemler tek işlemde birleşir,
 *    force=true ile yeniden kuyruğa girer (sunucudaki sürümün üstüne yazılır).
 *  - 'sunucu': o kayda ait bütün yerel işlemler (ve bekleyen dosyaları) silinir; yerel kopya atılır.
 */
export async function cakismayiCoz(op_id, secim) {
  const db = await getDB();
  const op = await db.get(STORE, op_id);
  if (!op) return;
  const kayitId = op.data?.id;
  const ayniKayit = kayitId
    ? (await db.getAllFromIndex(STORE, 'by_entity', op.entity))
        .filter((o) => o.op_id !== op_id && o.data?.id === kayitId && kullaniciyaAit(o))
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    : [];
  if (secim === 'sunucu') {
    for (const o of [op, ...ayniKayit]) await removeOp(o.op_id);
    if (kayitId) { try { await db.delete(LOCAL_RECORDS, [op.entity, kayitId]); } catch { /* noop */ } }
    return;
  }
  let data = { ...op.data };
  for (const o of ayniKayit) {
    data = { ...data, ...o.data };
    for (const f of await db.getAllFromIndex(PENDING_FILES, 'by_op', o.op_id)) {
      await db.put(PENDING_FILES, { ...f, op_id });
    }
    await db.delete(STORE, o.op_id);
  }
  await db.put(STORE, {
    ...op, data, force: true, status: 'pending', next_retry_at: null, last_error: null,
    cozuldu_at: new Date().toISOString(),
  });
}

/** Uygulama açılışında stale 'syncing' op'ları 'pending'e çevir. */
export async function recoverStaleSyncing() {
  const db = await getDB();
  const all = await db.getAllFromIndex(STORE, 'by_status', 'syncing');
  for (const op of all) {
    op.status = 'pending';
    await db.put(STORE, op);
  }
  return all.length;
}

/** Ağ hatasında üstel backoff (30s, 2m, 10m, 30m). */
export async function scheduleBackoff(op_id, error) {
  const schedule = [30, 120, 600, 1800]; // saniye
  const db = await getDB();
  const op = await db.get(STORE, op_id);
  if (!op) return;
  const idx = Math.min((op.attempts || 1) - 1, schedule.length - 1);
  op.status = 'pending';
  op.last_error = String(error).slice(0, 500);
  op.next_retry_at = new Date(Date.now() + schedule[idx] * 1000).toISOString();
  await db.put(STORE, op);
}

/** 401 ile bekletilen op'ları hemen denenebilir yap (yeniden girişten sonra / 401 anında). */
export async function resetAuthBackoffForCurrentUser(opIds) {
  const db = await getDB();
  const hedef = opIds ? new Set(opIds) : null;
  for (const op of await getPendingOps()) {
    const yetkiHatasi = String(op.last_error || '').startsWith('401');
    if ((hedef && hedef.has(op.op_id)) || (!hedef && yetkiHatasi)) {
      await db.put(STORE, { ...op, status: op.status === 'syncing' ? 'pending' : op.status,
        next_retry_at: null, last_error: '401 — yeniden giriş bekleniyor' });
    }
  }
}

/**
 * "Tekrar dene": başarısız (failed) ve geçersiz (invalid) işlemleri yeniden kuyruğa al.
 * Geçici sunucu hatası ya da dosya yükleme hatası sonrası tek seçeneğin "at" (veri kaybı) olmaması için.
 * Çakışma ve yetki hataları kullanıcı kararı gerektirdiğinden dokunulmaz.
 */
export async function basarisizlariTekrarDene() {
  const db = await getDB();
  let n = 0;
  for (const op of await getPendingOps()) {
    if (op.status === 'failed' || op.status === 'invalid') {
      await db.put(STORE, { ...op, status: 'pending', next_retry_at: null });
      n += 1;
    }
  }
  return n;
}

export async function clearAllOps() {
  const db = await getDB();
  await db.clear(STORE);
}

export { getDB };

// Backward-compat shim (eski kod `refreshPendingCount()` çağırıyordu)
export async function refreshPendingCount() {
  try {
    const n = await countPendingOps();
    try { window.dispatchEvent(new CustomEvent('ekipmaniz:pending-count', { detail: n })); } catch {}
    return n;
  } catch { return 0; }
}

// ===== readCache API =====

/** Anahtarı çağıran üretir (user|firma|url|params); dönen kayıt yine sahibine göre doğrulanır. */
export async function getReadCache(key) {
  const db = await getDB();
  const entry = await db.get(READ_CACHE, key);
  return sahibeAit(entry) ? entry : undefined;
}

/** Giriş yapan kullanıcı dışındaki herkesin okuma önbelleğini sil (cihazda başkasının verisi kalmasın). */
export async function deleteReadCacheExceptUser(userId) {
  const uid = String(userId || '');
  const db = await getDB();
  const tx = db.transaction(READ_CACHE, 'readwrite');
  let c = await tx.store.openCursor();
  while (c) {
    if (String(c.value.user_id || '') !== uid) await c.delete();
    c = await c.continue();
  }
  await tx.done;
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
  const sahip = aktifSahip();
  if (!sahip) return; // giriş yokken yerel kayıt tutulmaz
  const db = await getDB();
  await db.put(LOCAL_RECORDS, {
    entity, id, data, op_id, status,
    user_id: sahip.user_id, firma: sahip.firma,
    updated_at: new Date().toISOString(),
  });
}

/** Yalnızca o anki kullanıcı+firmanın yerel kayıtları. */
export async function getLocalRecordsFor(entity) {
  const sahip = aktifSahip();
  if (!sahip) return [];
  const db = await getDB();
  const all = await db.getAllFromIndex(LOCAL_RECORDS, 'by_entity', entity);
  return all.filter((r) => sahibeAit(r, sahip));
}

/**
 * Tekil kayıt açılırken, bu kullanıcının henüz gönderilmemiş yerel değişikliğini (pending/conflict)
 * sunucu/önbellek verisinin üstüne koyar. Böylece aynı kaydın ikinci çevrimdışı düzenlemesi
 * birincisini silmez. Yoksa veriyi olduğu gibi döner.
 */
export async function yerelDegisikligiUygula(entity, id, veri) {
  try {
    const yerel = (await getLocalRecordsFor(entity)).find((lr) => lr.id === id && lr.status !== 'synced');
    if (!yerel || yerel.data?._deleted) return veri;
    return { ...(veri || {}), ...yerel.data, id, _localStatus: yerel.status || 'pending' };
  } catch {
    return veri;
  }
}

export async function deleteLocalRecordsForUser(userId) {
  const uid = String(userId || '');
  const db = await getDB();
  const tx = db.transaction(LOCAL_RECORDS, 'readwrite');
  let c = await tx.store.openCursor();
  while (c) {
    if (String(c.value.user_id || '') === uid) await c.delete();
    c = await c.continue();
  }
  await tx.done;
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
