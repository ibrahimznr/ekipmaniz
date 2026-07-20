from fastapi import APIRouter, HTTPException, Depends, Query
from datetime import datetime, timezone, timedelta
from typing import Optional

from routers.auth import get_current_user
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

    base_query = {}
    user_firma = current_user.get("firma_adi")
    if user_firma and current_user.get("role") == "viewer":
        base_query["firma"] = user_firma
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
    iskele_query = {}
    if current_user.get("role") == "viewer" and current_user.get("firma_adi"):
        iskele_query["firma_adi"] = current_user.get("firma_adi")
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
