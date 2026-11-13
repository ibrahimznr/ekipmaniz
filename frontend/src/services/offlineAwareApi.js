// offlineAwareApi — tüm form POST/PUT/DELETE'leri bu modülden geçer.
// Özellikler: online'da direkt istek, offline'da kuyruk, coalesce, base_updated_at, server_doc apply.
import axios from 'axios';
import { enqueueOp, refreshPendingCount, coalescePendingOps } from './offlineDB';
import { triggerSync } from './syncEngine';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

function isNetworkError(err) {
  if (!err) return false;
  if (err.code === 'ECONNABORTED') return true;
  if (!err.response) return true;
  return false;
}

/**
 * offlineAwareRequest — offline-first yazıcı.
 * @param {Object} opts
 *   method: 'POST'|'PUT'|'DELETE'
 *   url: '/raporlar' veya '/raporlar/{id}'
 *   data: payload (id dahil)
 *   entity: 'raporlar'|'makineler'|'iskele_bilesenleri'|'cephe_iskeleleri'|'metraj'|'gdraft'
 *   action: 'create'|'update'|'delete'
 *   base_updated_at: istemci son gördüğü updated_at (update için)
 *   force: conflict atla (kullanıcı "benimkini kullan" dediyse)
 */
export async function offlineAwareRequest({ method, url, data, entity, action, base_updated_at, force }) {
  const token = localStorage.getItem('token');
  const user = (() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; } })();
  const cfg = {
    method,
    url: url.startsWith('http') ? url : `${API}${url}`,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    timeout: 15000,
  };

  const writeLocal = async (op_id, status = 'pending') => {
    try {
      const { upsertLocalRecord } = await import('./offlineDB');
      const id = data?.id || op_id;
      await upsertLocalRecord({
        entity, id,
        data: action === 'delete' ? { ...data, id, _deleted: true } : { ...data, id },
        op_id, status,
      });
    } catch { /* noop */ }
  };

  // Online değilse doğrudan kuyruğa
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const op = await enqueueOp({ entity, action, data, base_updated_at, force, user_id: user?.id });
    if (entity) await writeLocal(op.op_id);
    try { await coalescePendingOps({ entity, record_id: data?.id }); } catch {}
    await refreshPendingCount();
    return { queued: true, op_id: op.op_id, status: 'queued' };
  }

  try {
    const resp = await axios(cfg);
    return { queued: false, data: resp.data, status: resp.status };
  } catch (err) {
    if (isNetworkError(err) && entity && action) {
      const op = await enqueueOp({ entity, action, data, base_updated_at, force, user_id: user?.id });
      await writeLocal(op.op_id);
      try { await coalescePendingOps({ entity, record_id: data?.id }); } catch {}
      await refreshPendingCount();
      setTimeout(triggerSync, 2000);
      return { queued: true, op_id: op.op_id, status: 'queued' };
    }
    throw err;
  }
}
