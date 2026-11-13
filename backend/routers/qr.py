"""
QR Yönlendirme Router

Endpoint'ler:
  POST /api/qr                 → Yeni QR bind oluştur (bir hedefe bağlı yeni qr_id üret)
  GET  /api/qr/{qr_id}/info    → QR'ın hangi hedefe bağlı olduğunu döner (JSON)
  GET  /api/qr/{qr_id}         → Frontend'e 302 redirect ile yönlendir (public)
  PUT  /api/qr/rebind          → Mevcut qr_id'yi yeni hedefe bağla
"""

from fastapi import APIRouter, HTTPException, Depends, Request
from fastapi.responses import RedirectResponse, StreamingResponse
from datetime import datetime, timezone
import io

import qrcode
from qrcode.constants import ERROR_CORRECT_M

from database import db
from models import QRYonlendirme, QRYonlendirmeCreate, QRYonlendirmeRebind
from routers.auth import get_current_user


router = APIRouter(prefix="/qr", tags=["QR"])


ALLOWED_HEDEF_TIPLERI = {
    "rapor", "iskele", "makine", "operator", "gdraft", "cephe_iskelesi", "mek_konum"
}


def _hedef_frontend_path(hedef_tipi: str, hedef_id: str) -> str:
    """Frontend route eşleştirmesi (SPA'daki sayfalara doğru yönlendirme)."""
    mapping = {
        "rapor": f"/rapor/{hedef_id}",         # PublicRaporView route
        "iskele": f"/iskele-bilesenleri?id={hedef_id}",
        "makine": f"/makineler?id={hedef_id}",
        "operator": f"/operatorler?id={hedef_id}",
        "gdraft": f"/gdraft?id={hedef_id}",
        "cephe_iskelesi": f"/cephe-iskeleleri?id={hedef_id}",
        "mek_konum": f"/mek/imalat?konum={hedef_id}",
    }
    return mapping.get(hedef_tipi, f"/rapor/{hedef_id}")


@router.post("")
async def create_qr_binding(
    data: QRYonlendirmeCreate,
    current_user: dict = Depends(get_current_user),
):
    """Yeni bir QR bind oluştur. Eğer aynı hedef için zaten bind varsa mevcut olanı döner."""
    if data.hedef_tipi not in ALLOWED_HEDEF_TIPLERI:
        raise HTTPException(status_code=400, detail=f"Geçersiz hedef_tipi: {data.hedef_tipi}")

    # Idempotency: aynı hedefe zaten bind varsa onu döner (yeni qr_id üretmez).
    existing = await db.qr_yonlendirmeleri.find_one(
        {"hedef_tipi": data.hedef_tipi, "hedef_id": data.hedef_id},
        {"_id": 0},
    )
    if existing:
        return {
            "qr_id": existing["qr_id"],
            "hedef_tipi": existing["hedef_tipi"],
            "hedef_id": existing["hedef_id"],
            "bridge_path": f"/api/qr/{existing['qr_id']}",
            "existing": True,
        }

    doc = QRYonlendirme(
        hedef_tipi=data.hedef_tipi,
        hedef_id=data.hedef_id,
        created_by=current_user.get("id"),
    )
    to_store = doc.model_dump()
    to_store["created_at"] = to_store["created_at"].isoformat()
    to_store["updated_at"] = to_store["updated_at"].isoformat()
    await db.qr_yonlendirmeleri.insert_one(to_store)

    return {
        "qr_id": doc.qr_id,
        "hedef_tipi": doc.hedef_tipi,
        "hedef_id": doc.hedef_id,
        "bridge_path": f"/api/qr/{doc.qr_id}",
        "existing": False,
    }


@router.get("/{qr_id}/image")
async def qr_image(qr_id: str, request: Request):
    """Bridge URL için QR PNG üretir (public).
    Kullanım: <img src="/api/qr/{qr_id}/image" /> — sahaya basılabilir."""
    binding = await db.qr_yonlendirmeleri.find_one({"qr_id": qr_id}, {"_id": 0})
    if not binding:
        raise HTTPException(status_code=404, detail="QR bulunamadı")

    scheme = request.url.scheme
    host = request.headers.get("host") or request.url.netloc
    bridge_url = f"{scheme}://{host}/api/qr/{qr_id}"

    qr = qrcode.QRCode(
        version=None,
        error_correction=ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(bridge_url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="image/png",
        headers={
            "Content-Disposition": f'inline; filename="qr_{qr_id}.png"',
            "Cache-Control": "public, max-age=300",
        },
    )


@router.get("/{qr_id}/info")
async def get_qr_info(qr_id: str):
    """QR'ın hangi hedefe bağlı olduğunu döner (public, auth gerektirmez).
    Frontend genel modaldeki 'bağla' akışında hedef ön-izlemesi için kullanılır."""
    binding = await db.qr_yonlendirmeleri.find_one({"qr_id": qr_id}, {"_id": 0})
    if not binding:
        raise HTTPException(status_code=404, detail="QR bulunamadı")
    return binding


@router.put("/rebind")
async def rebind_qr(
    data: QRYonlendirmeRebind,
    current_user: dict = Depends(get_current_user),
):
    """Mevcut bir qr_id'yi yeni bir hedefe bağla. Sahadaki fiziki karekod aynı kalır,
    ama artık bu QR yeni veri kaydını açar."""
    if data.hedef_tipi not in ALLOWED_HEDEF_TIPLERI:
        raise HTTPException(status_code=400, detail=f"Geçersiz hedef_tipi: {data.hedef_tipi}")

    existing = await db.qr_yonlendirmeleri.find_one({"qr_id": data.qr_id})
    if not existing:
        raise HTTPException(status_code=404, detail="QR bulunamadı — önce oluşturulmalı")

    await db.qr_yonlendirmeleri.update_one(
        {"qr_id": data.qr_id},
        {"$set": {
            "hedef_tipi": data.hedef_tipi,
            "hedef_id": data.hedef_id,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    return {
        "qr_id": data.qr_id,
        "hedef_tipi": data.hedef_tipi,
        "hedef_id": data.hedef_id,
        "message": "QR yeni hedefe bağlandı",
    }


@router.get("/{qr_id}")
async def redirect_qr(qr_id: str, request: Request):
    """
    Public köprü endpoint — kullanıcı fiziki QR taradığında buraya gelir.
    Frontend'in ilgili detay sayfasına 302 yönlendirme yapar.
    """
    binding = await db.qr_yonlendirmeleri.find_one({"qr_id": qr_id}, {"_id": 0})
    if not binding:
        # Public bir 404 sayfası (frontend'de handle edilebilir); şimdilik text
        raise HTTPException(status_code=404, detail="QR eşleşmesi bulunamadı")

    hedef_tipi = binding.get("hedef_tipi") or ""
    hedef_id = binding.get("hedef_id") or ""

    # Frontend URL'ini kur (Host header'ından public origin türetiyoruz)
    scheme = request.url.scheme
    host = request.headers.get("host") or request.url.netloc
    # Preview/prod ingress'i /api/* backend'e yönlendirdiği için,
    # frontend root'a redirect ederken /api ön eki kullanmıyoruz.
    frontend_path = _hedef_frontend_path(hedef_tipi, hedef_id)
    target_url = f"{scheme}://{host}{frontend_path}"
    return RedirectResponse(url=target_url, status_code=302)
