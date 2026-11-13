/**
 * Sync Engine — Çevrimdışı kuyruktaki op'ları /api/sync/batch endpoint'ine push eder.
 *
 * Kullanım:
 *   startSyncEngine();         // App mount olduğunda bir kere çağırılır.
 *   subscribe(fn)              // UI banner state güncellemesi için abone ol.
 *   triggerSync()              // Elle sync başlatmak istersen.
 */

import axios from 'axios';
import { getPendingOps, removeOp, markFailed, countPendingOps } from './offlineDB';

const API = process.env.REACT_APP_BACKEND_URL;
const BATCH_SIZE = 100;

// State: { online, syncing, pendingCount, lastSyncAt, lastError }
const state = {
  online: (typeof navigator !== 'undefined') ? navigator.onLine : true,
  syncing: false,
  pendingCount: 0,
  lastSyncAt: null,
  lastError: null,
};

const listeners = new Set();

function notify() {
  listeners.forEach((fn) => {
    try { fn({ ...state }); } catch (_e) { /* ignore */ }
  });
}

export function subscribe(fn) {
  listeners.add(fn);
  fn({ ...state }); // initial push
  return () => listeners.delete(fn);
}

export async function refreshPendingCount() {
  state.pendingCount = await countPendingOps();
  notify();
}

async function pingServer() {
  try {
    const token = localStorage.getItem('token');
    if (!token) return null; // henüz login değil → online state'i değiştirme
    await axios.get(`${API}/api/sync/ping`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 5000,
    });
    return true;
  } catch (_e) {
    return false;
  }
}

export async function triggerSync() {
  if (state.syncing) return;
  if (!state.online) return;

  const token = localStorage.getItem('token');
  if (!token) return;

  // Sunucuyla gerçekten konuşabiliyor muyuz?
  const canReach = await pingServer();
  if (canReach === false) {
    // navigator.onLine=true olsa da gerçek bağlantı yok
    state.online = false;
    notify();
    return;
  }
  if (canReach === null) return; // login değil

  const pending = await getPendingOps();
  if (pending.length === 0) {
    state.pendingCount = 0;
    notify();
    return;
  }

  state.syncing = true;
  state.pendingCount = pending.length;
  state.lastError = null;
  notify();

  try {
    for (let i = 0; i < pending.length; i += BATCH_SIZE) {
      const batch = pending.slice(i, i + BATCH_SIZE);
      const payload = {
        operations: batch.map((op) => ({
          op_id: op.op_id,
          entity: op.entity,
          action: op.action,
          data: op.data,
          client_ts: op.client_ts,
        })),
      };
      const resp = await axios.post(`${API}/api/sync/batch`, payload, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 60000,
      });
      const results = resp.data?.results || [];
      // ok & skipped: kuyruktan sil. conflict & error: failed olarak işaretle (kullanıcı görsün).
      for (const r of results) {
        if (r.status === 'ok' || r.status === 'skipped') {
          await removeOp(r.op_id);
          try {
            const { deleteLocalRecordsForOp } = await import('./offlineDB');
            await deleteLocalRecordsForOp(r.op_id);
          } catch { /* noop */ }
        } else {
          await markFailed(r.op_id, r.detail || r.status);
        }
      }
    }
    state.lastSyncAt = new Date().toISOString();
    try { localStorage.setItem('ekipmaniz_last_sync', state.lastSyncAt); } catch {}
  } catch (err) {
    state.lastError = err?.message || 'Sync başarısız';
    // Retry sonraki online eventinde
  } finally {
    state.syncing = false;
    state.pendingCount = await countPendingOps();
    notify();
  }
}

let _started = false;
export function startSyncEngine() {
  if (_started) return;
  _started = true;

  const onOnline = async () => {
    state.online = true;
    notify();
    // Kısa bir gecikme sonrası sync başlat (bağlantının stabilize olması için)
    setTimeout(triggerSync, 800);
  };
  const onOffline = () => {
    state.online = false;
    notify();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
  }

  // Initial state + pending sayısı
  refreshPendingCount();
  if (state.online) {
    setTimeout(triggerSync, 1500);
  }

  // Periyodik ping (5 dk) — navigator.onLine yanıltıcı olabildiği için
  setInterval(async () => {
    if (state.syncing) return;
    const reachable = await pingServer();
    if (reachable === null) return; // henüz login değil, geç
    if (reachable !== state.online) {
      state.online = reachable;
      notify();
      if (reachable) triggerSync();
    }
  }, 5 * 60 * 1000);
}
