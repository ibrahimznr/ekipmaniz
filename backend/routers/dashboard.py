from fastapi import APIRouter, HTTPException, Depends, Query
from datetime import datetime, timezone, timedelta
from typing import Optional
import os

from routers.auth import get_current_user
from services.permissions import apply_firma_scope
from database import db

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


def _parse_gecerlilik(gecerlilik_str):
    """Rapor gecerlilik_tarihi'ni date olarak çözümle; başarısız olursa None."""
    if not gecerlilik_str or not str(gecerlilik_str).strip():
        return None
    for fmt in ["%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"]:
        try:
            return datetime.strptime(str(gecerlilik_str), fmt).date()
        except ValueError:
            continue
    return None


@router.get("/stats")
async def get_dashboard_stats(
    project_id: Optional[str] = Query(None, description="Filter dashboard by proje_id"),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("role") not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Dashboard'a erişim yetkiniz yok")

    base_query = {"is_deleted": {"$ne": True}}
    # Legacy raporlar koleksiyonu firma alanı: "firma" (deny-by-default: firmasız non-admin hiçbir şey görmez)
    apply_firma_scope(base_query, current_user, "firma")
    if project_id and project_id not in ("all", ""):
        base_query["proje_id"] = project_id

    total_raporlar = await db.raporlar.count_documents(base_query)

    now = datetime.now(timezone.utc)
    start_of_month = datetime(now.year, now.month, 1, tzinfo=timezone.utc)
    monthly_query = {**base_query, "created_at": {"$gte": start_of_month.isoformat()}}
    monthly_raporlar = await db.raporlar.count_documents(monthly_query)

    uygun_count = await db.raporlar.count_documents({**base_query, "uygunluk": "Uygun"})
    uygun_degil_count = await db.raporlar.count_documents({**base_query, "uygunluk": "Uygun Değil"})

    now_date = now.date()
    thirty_days = (now + timedelta(days=30)).date()
    seven_days = (now + timedelta(days=7)).date()

    # Tek fetch: kategori/alt_kategori/uygunluk/gecerlilik_tarihi
    raporlar_full = await db.raporlar.find(
        base_query,
        {"kategori": 1, "alt_kategori": 1, "uygunluk": 1, "gecerlilik_tarihi": 1, "_id": 0},
    ).to_list(20000)

    expiring_30_days = 0
    expiring_7_days = 0
    # Kategori bazlı uygunluk breakdown: {kategori: {uygun, uygun_degil, bakim, total}}
    kategori_map = {}
    # Alt kategori bazlı breakdown: {(kategori, alt_kategori): {uygun, uygun_degil, bakim, total}}
    alt_map = {}

    for r in raporlar_full:
        kategori = (r.get("kategori") or "Belirtilmemiş").strip() or "Belirtilmemiş"
        alt_kategori = (r.get("alt_kategori") or "").strip() or "-"
        uygunluk = (r.get("uygunluk") or "").strip()
        gecerlilik = _parse_gecerlilik(r.get("gecerlilik_tarihi"))

        is_expiring_soon = False
        if gecerlilik:
            if now_date <= gecerlilik <= thirty_days:
                expiring_30_days += 1
                is_expiring_soon = True
            if now_date <= gecerlilik <= seven_days:
                expiring_7_days += 1

        # Bakım/Süresi Yaklaşan: uygunluk Uygun ise ama 30 gün içinde bitiyorsa
        if uygunluk == "Uygun":
            status_key = "bakim" if is_expiring_soon else "uygun"
        elif uygunluk == "Uygun Değil":
            status_key = "uygun_degil"
        else:
            status_key = "bakim" if is_expiring_soon else "uygun"

        k_bucket = kategori_map.setdefault(
            kategori, {"kategori": kategori, "uygun": 0, "uygun_degil": 0, "bakim": 0, "total": 0}
        )
        k_bucket[status_key] += 1
        k_bucket["total"] += 1

        alt_key = (kategori, alt_kategori)
        a_bucket = alt_map.setdefault(
            alt_key,
            {"kategori": kategori, "alt_kategori": alt_kategori, "uygun": 0, "uygun_degil": 0, "bakim": 0, "total": 0},
        )
        a_bucket[status_key] += 1
        a_bucket["total"] += 1

    # Kategori dağılımı (top 6, total desc)
    kategori_dagilim = sorted(
        [{"kategori": v["kategori"], "count": v["total"]} for v in kategori_map.values()],
        key=lambda x: x["count"],
        reverse=True,
    )[:6]

    # Kategori dağılımı (uygunluk breakdown, tümü)
    kategori_uygunluk_dagilim = sorted(
        list(kategori_map.values()), key=lambda x: x["total"], reverse=True
    )

    # Alt kategori dağılımı (tümü, top 20 by total)
    alt_kategori_dagilim = sorted(
        list(alt_map.values()), key=lambda x: x["total"], reverse=True
    )[:20]

    # İskele stats
    iskele_query = {"is_deleted": {"$ne": True}}
    apply_firma_scope(iskele_query, current_user)
    if project_id and project_id not in ("all", ""):
        iskele_query["proje_id"] = project_id

    total_pipeline = []
    if iskele_query:
        total_pipeline.append({"$match": iskele_query})
    total_pipeline.append({"$group": {"_id": None, "total": {"$sum": "$bileşen_adedi"}}})

    total_result = await db.iskele_bilesenleri.aggregate(total_pipeline).to_list(1)
    total_iskele = total_result[0]["total"] if total_result else 0

    uygun_pipeline = []
    if iskele_query:
        uygun_pipeline.append({"$match": iskele_query})
    uygun_pipeline.extend([
        {"$match": {"uygunluk": {"$regex": "^uygun$", "$options": "i"}}},
        {"$group": {"_id": None, "total": {"$sum": "$bileşen_adedi"}}}
    ])

    uygun_result = await db.iskele_bilesenleri.aggregate(uygun_pipeline).to_list(1)
    iskele_uygun = uygun_result[0]["total"] if uygun_result else 0

    uygun_degil_pipeline = []
    if iskele_query:
        uygun_degil_pipeline.append({"$match": iskele_query})
    uygun_degil_pipeline.extend([
        {"$match": {"uygunluk": {"$regex": "uygun.*(de[ğg]il|olmayan)", "$options": "i"}}},
        {"$group": {"_id": None, "total": {"$sum": "$bileşen_adedi"}}}
    ])

    uygun_degil_result = await db.iskele_bilesenleri.aggregate(uygun_degil_pipeline).to_list(1)
    iskele_uygun_degil = uygun_degil_result[0]["total"] if uygun_degil_result else 0

    iskele_pipeline = []
    if iskele_query:
        iskele_pipeline.append({"$match": iskele_query})
    iskele_pipeline.extend([
        {"$group": {"_id": "$bileşen_adi", "count": {"$sum": "$bileşen_adedi"}}},
        {"$sort": {"count": -1}},
        {"$project": {"bileşen_adi": "$_id", "count": 1, "_id": 0}}
    ])

    bilesen_dagilim = await db.iskele_bilesenleri.aggregate(iskele_pipeline).to_list(100)

    return {
        "total_raporlar": total_raporlar,
        "monthly_raporlar": monthly_raporlar,
        "uygun_count": uygun_count,
        "uygun_degil_count": uygun_degil_count,
        "expiring_30_days": expiring_30_days,
        "expiring_7_days": expiring_7_days,
        "kategori_dagilim": kategori_dagilim,
        "kategori_uygunluk_dagilim": kategori_uygunluk_dagilim,
        "alt_kategori_dagilim": alt_kategori_dagilim,
        "project_id": project_id or None,
        "iskele_stats": {
            "total": total_iskele,
            "uygun": iskele_uygun,
            "uygun_degil": iskele_uygun_degil,
            "uygunluk_orani": round((iskele_uygun / total_iskele * 100), 1) if total_iskele > 0 else 0,
            "bilesen_dagilim": bilesen_dagilim
        }
    }


@router.get("/storage-usage")
async def get_storage_usage(current_user: dict = Depends(get_current_user)):
    """
    Depolama kullanımı özeti:
      - media_bytes: Tüm medya dosyalarının toplam boyutu (MongoDB'deki dosya_boyutu alanı toplamı)
      - db_bytes: MongoDB veritabanı dataSize (rapor/proje/vs. metadata)
      - quota_bytes: STORAGE_QUOTA_MB env değerinden hesaplanır (MB → byte)
      - total_used_bytes: media_bytes + db_bytes
      - free_bytes: quota_bytes - total_used_bytes (negatif olamaz)
      - usage_percent: total_used_bytes / quota_bytes * 100
    """
    if current_user.get("role") not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Depolama bilgilerine erişim yetkiniz yok")

    # Medya toplamı (sum of dosya_boyutu)
    media_pipeline = [
        {"$group": {
            "_id": None,
            "total_bytes": {"$sum": {"$ifNull": ["$dosya_boyutu", 0]}},
            "count": {"$sum": 1}
        }}
    ]
    media_result = await db.medya_dosyalari.aggregate(media_pipeline).to_list(1)
    media_bytes = int(media_result[0]["total_bytes"]) if media_result else 0
    media_count = int(media_result[0]["count"]) if media_result else 0

    # MongoDB db stats
    try:
        stats = await db.command("dbStats", scale=1)
        db_bytes = int(stats.get("dataSize") or 0)
        db_storage_bytes = int(stats.get("storageSize") or 0)  # index+data on disk
    except Exception:
        db_bytes = 0
        db_storage_bytes = 0

    # Rapor sayısı (silinmişler hariç)
    rapor_count = await db.raporlar.count_documents(
        apply_firma_scope({"is_deleted": {"$ne": True}}, current_user, "firma")
    )

    # Kota — önce DB'deki admin ayarı, yoksa env fallback
    quota_setting = await db.ayarlar.find_one({"key": "storage_quota_mb"})
    if quota_setting and quota_setting.get("value"):
        try:
            quota_mb = int(quota_setting["value"])
        except (ValueError, TypeError):
            quota_mb = 0
    else:
        try:
            quota_mb = int(os.environ.get("STORAGE_QUOTA_MB") or 0)
        except ValueError:
            quota_mb = 0
    quota_bytes = quota_mb * 1024 * 1024

    total_used = media_bytes + db_bytes
    free = max(quota_bytes - total_used, 0) if quota_bytes else None
    usage_percent = (total_used / quota_bytes * 100) if quota_bytes else None

    return {
        "media_bytes": media_bytes,
        "media_count": media_count,
        "db_bytes": db_bytes,
        "db_storage_bytes": db_storage_bytes,
        "rapor_count": rapor_count,
        "quota_bytes": quota_bytes if quota_bytes else None,
        "quota_mb": quota_mb if quota_mb else None,
        "total_used_bytes": total_used,
        "free_bytes": free,
        "usage_percent": round(usage_percent, 2) if usage_percent is not None else None,
    }


class QuotaUpdate(__import__('pydantic').BaseModel):
    quota_mb: int


@router.put("/storage-quota")
async def update_storage_quota(payload: QuotaUpdate, current_user: dict = Depends(get_current_user)):
    """Depolama kotasını admin panelinden günceller (MB olarak). Yalnız admin."""
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Sadece admin depolama kotasını güncelleyebilir")
    if payload.quota_mb < 100 or payload.quota_mb > 1024 * 1024:
        raise HTTPException(status_code=400, detail="Kota 100 MB ile 1 TB arasında olmalıdır")

    now_iso = datetime.now(timezone.utc).isoformat()
    await db.ayarlar.update_one(
        {"key": "storage_quota_mb"},
        {"$set": {
            "key": "storage_quota_mb",
            "value": int(payload.quota_mb),
            "updated_at": now_iso,
            "updated_by": current_user.get("username"),
        }},
        upsert=True,
    )
    return {"ok": True, "quota_mb": int(payload.quota_mb)}
