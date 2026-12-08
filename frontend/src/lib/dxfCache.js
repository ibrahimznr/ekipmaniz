/* Paftalar için IndexedDB önbellek: son 10 dosya, toplam 300 MB.
 * Bir pafta (pafta_id + rev_no) benzersiz anahtar; eski kayıt hazırlanır.
 */
const DB_NAME = 'mek-pafta-cache';
const STORE = 'dxf';
const MAX_FILES = 10;
const MAX_TOTAL_BYTES = 300 * 1024 * 1024; // 300 MB

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'key' });
        os.createIndex('by_access', 'accessed_at');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function keyOf(paftaId, revNo) {
  return `${paftaId}::${revNo}`;
}

export async function getCachedDxf(paftaId, revNo) {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      const os = tx.objectStore(STORE);
      const req = os.get(keyOf(paftaId, revNo));
      req.onsuccess = () => {
        const row = req.result;
        if (row) {
          // Erişim zamanını güncelle (LRU)
          row.accessed_at = Date.now();
          os.put(row);
        }
        resolve(row || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function putCachedDxf(paftaId, revNo, meta, blob) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const os = tx.objectStore(STORE);
      const row = {
        key: keyOf(paftaId, revNo),
        pafta_id: paftaId,
        rev_no: revNo,
        dosya_adi: meta?.dosya_adi || null,
        dosya_turu: meta?.dosya_turu || null,
        size: blob.size,
        blob,
        cached_at: Date.now(),
        accessed_at: Date.now(),
      };
      os.put(row);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    await enforceLimits();
  } catch (e) {
    // Sessizce yut — önbellek opsiyonel
  }
}

async function enforceLimits() {
  const db = await openDB();
  const rows = await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
  // Erişim tarihine göre eskiden yeniye sırala
  rows.sort((a, b) => (a.accessed_at || 0) - (b.accessed_at || 0));
  let totalBytes = rows.reduce((s, r) => s + (r.size || 0), 0);
  const toDelete = [];
  // Dosya adedi limiti
  while (rows.length - toDelete.length > MAX_FILES) {
    toDelete.push(rows[toDelete.length].key);
  }
  // Boyut limiti
  for (const r of rows) {
    if (totalBytes <= MAX_TOTAL_BYTES) break;
    if (!toDelete.includes(r.key)) {
      toDelete.push(r.key);
      totalBytes -= r.size || 0;
    }
  }
  if (toDelete.length === 0) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    const os = tx.objectStore(STORE);
    toDelete.forEach(k => os.delete(k));
    tx.oncomplete = resolve;
    tx.onerror = resolve;
  });
}

export async function listCachedKeys() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

/** Tüm pafta önbelleğini sil (çıkışta / farklı kullanıcı girişinde). */
export async function clearDxfCache() {
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    db.close();
  } catch {
    /* IndexedDB yok / erişilemiyor */
  }
}
