// offlineAwareApi — tüm form POST/PUT/DELETE'leri bu modülden geçer.
// Özellikler: online'da direkt istek, offline'da kuyruk, coalesce, base_updated_at, server_doc apply.
import axios from 'axios';
import { enqueueOp, refreshPendingCount, coalescePendingOps, addPendingFile, getPendingOps } from './offlineDB';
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
 *   files: [{ file, name, upload_url, field, meta }] — gönderimden önce yüklenecek dosyalar
 *          (ör. NCR fotoğrafı: upload_url '/mek-ncr/upload-foto', field 'tespit_fotograflari').
 *          Çevrimiçiyse hemen yüklenir ve {...meta, url, storage_path} data[field]'a eklenir;
 *          ağ yoksa dosyalar op'a bağlı olarak pendingFiles'a yazılır, senkronizasyonda yüklenir.
 *   bekleyen_kontrol: (op) => boolean — isteğe bağlı. Kuyrukta bu koşula uyan işlem varsa yeni yazma da
 *          sıraya girer (ör. metraj düzeltmesi: aynı kalemin eklenmesi/düzeltmesi kuyruktaysa önce o gitmeli).
 */
async function dosyaYukle(uploadUrl, f, headers) {
  const fd = new FormData();
  fd.append('file', f.file, f.name || f.file?.name || 'dosya');
  const r = await axios.post(uploadUrl.startsWith('http') ? uploadUrl : `${API}${uploadUrl}`, fd, { headers, timeout: 60000 });
  return { ...(f.meta || {}), ...(r.data || {}) }; // yükleme ucunun döndürdüğü tüm alanlar (dosya_id, url, storage_path)
}

export async function offlineAwareRequest({ method, url, data, entity, action, base_updated_at, force, files, bekleyen_kontrol }) {
  const token = localStorage.getItem('token');
  const user = (() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; } })();
  const cfg = {
    method,
    url: url.startsWith('http') ? url : `${API}${url}`,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    timeout: 15000,
  };
  // Çevrimiçi düzenlemede de çakışma kontrolü: sunucu, kayıt bu değerden sonra değiştiyse 409 döner
  if (base_updated_at !== undefined && base_updated_at !== null && !force) {
    cfg.params = { base_updated_at };
  }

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

  data = data && typeof data === 'object' ? { ...data } : data; // çağıranın nesnesi değişmesin
  let bekleyenDosyalar = [...(files || [])];

  const kuyruga = async () => {
    const op = await enqueueOp({ entity, action, data, base_updated_at, force, user_id: user?.id });
    for (const f of bekleyenDosyalar) {
      await addPendingFile({
        op_id: op.op_id, blob: f.file, name: f.name || f.file?.name, type: f.file?.type,
        upload_url: f.upload_url, field: f.field, meta: f.meta,
      });
    }
    return op;
  };

  // Online değilse doğrudan kuyruğa
  if (typeof navigator !== 'undefined' && !navigator.onLine && entity && action) {
    const op = await kuyruga();
    if (entity) await writeLocal(op.op_id);
    try { await coalescePendingOps({ entity, record_id: data?.id }); } catch {}
    await refreshPendingCount();
    return { queued: true, op_id: op.op_id, status: 'queued' };
  }

  // Aynı kayıt için kuyrukta gönderilmemiş işlem varsa yeni yazma da kuyruğa girer: sırayı atlayıp
  // doğrudan gönderilirse kuyruktaki eski işlem kendi değişikliğimizle çakışır (oluşturma
  // kuyruktaysa düzenleme 404 alır). Birleştirilip sırayla gönderilir.
  if (entity && action && (data?.id || bekleyen_kontrol)) {
    let bekleyen = false;
    try {
      bekleyen = (await getPendingOps()).some((o) => (data?.id && o.entity === entity && o.data?.id === data.id)
        || (bekleyen_kontrol && bekleyen_kontrol(o)));
    } catch { /* noop */ }
    if (bekleyen) {
      const op = await kuyruga();
      await writeLocal(op.op_id);
      try { await coalescePendingOps({ entity, record_id: data?.id }); } catch {}
      await refreshPendingCount();
      setTimeout(triggerSync, 300);
      return { queued: true, op_id: op.op_id, status: 'queued' };
    }
  }

  try {
    // Önce dosyalar; her başarılı yükleme data[field]'a eklenir, kalanlar kuyruk için tutulur
    while (bekleyenDosyalar.length) {
      const f = bekleyenDosyalar[0];
      const yuklenen = await dosyaYukle(f.upload_url, f, cfg.headers);
      data[f.field] = [...(data[f.field] || []), yuklenen];
      bekleyenDosyalar = bekleyenDosyalar.slice(1);
    }
    cfg.data = data;
    const resp = await axios(cfg);
    return { queued: false, data: resp.data, status: resp.status };
  } catch (err) {
    // 409: kayıt başka yerde değişmiş → değişiklik kaybolmasın, "Çakışma" olarak bekletilir ve
    // çakışma ekranı açılır (Benimkini kullan / Sunucudakini kullan)
    const ayrinti = err?.response?.data?.detail;
    if (err?.response?.status === 409 && ayrinti?.code === 'CONFLICT' && entity && action) {
      const op = await kuyruga();
      const { markFailed } = await import('./offlineDB');
      await markFailed(op.op_id, ayrinti.message || 'Çakışma', 'conflict', ayrinti.server_doc ?? null);
      await writeLocal(op.op_id, 'conflict');
      await refreshPendingCount();
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ekipmaniz:cakisma'));
      return { queued: true, conflict: true, op_id: op.op_id, status: 'conflict' };
    }
    if (isNetworkError(err) && entity && action) {
      const op = await kuyruga();
      await writeLocal(op.op_id);
      try { await coalescePendingOps({ entity, record_id: data?.id }); } catch {}
      await refreshPendingCount();
      setTimeout(triggerSync, 2000);
      return { queued: true, op_id: op.op_id, status: 'queued' };
    }
    throw err;
  }
}
