from fastapi import APIRouter, HTTPException, Depends, Query
from pydantic import BaseModel, EmailStr, Field
from typing import List, Optional
from datetime import datetime, timezone
import uuid

from models import UserResponse, User
from routers.auth import get_current_user, get_password_hash
from database import db
from services.firma_names import resolve_user_firma
from services import user_lifecycle as ul
from services import roller as rs
from services import yetkili as yt

router = APIRouter(prefix="/users", tags=["Users"])

# İç rol kodları (değiştirmeyin): admin = Platform Yöneticisi (tüm firmalar), inspector = Müfettiş, viewer = Görüntüleyici
VALID_ROLES = {"admin", "inspector", "viewer"}


def _validate_role(role: str) -> str:
    if role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Geçersiz rol")
    return role


async def _rol_coz(role: Optional[str], rol_id: Optional[str]) -> dict:
    """İstenen rolü kullanıcı alanlarına çevirir: admin → {role: admin, rol_id: None};
    diğerleri → db.roller kaydından {rol_id, role (iç kod), permissions}.
    Eski istemciler `role: inspector|viewer` gönderebilir; aynı id'li sistem rolüne eşlenir."""
    if role == "admin":
        return {"role": "admin", "rol_id": None}
    if role:
        _validate_role(role)
    rid = rol_id or (role if role in ("inspector", "viewer") else None)
    rol = await rs.rol_getir(db, rid) if rid else await rs.varsayilan_rol(db)
    if not rol:
        raise HTTPException(status_code=400, detail="Rol seçimi zorunludur")
    return rs.kullanici_rol_alanlari(rol)


async def _audit(tip: str, actor: dict, hedef: dict, **detay):
    """Denetim kaydı (db.denetim_kayitlari). Şifre vb. hassas veri yazılmaz."""
    await db.denetim_kayitlari.insert_one({
        "id": str(uuid.uuid4()),
        "tip": tip,
        "tarih": datetime.now(timezone.utc).isoformat(),
        "yapan_id": actor.get("id"),
        "yapan_email": actor.get("email"),
        "hedef_id": hedef.get("id"),
        "hedef_email": hedef.get("email"),
        **detay,
    })

# Admin User Create/Update Models
class AdminUserCreate(BaseModel):
    username: str
    email: EmailStr
    password: str
    password_confirm: str
    role: str = "viewer"
    rol_id: Optional[str] = None
    firma_adi: Optional[str] = None
    # Periyodik kontrol yetkilisi bilgileri (rolde zorunluysa); boşsa kullanıcı ilk girişte doldurur
    yetkili_bilgileri: Optional[dict] = None
    # Yalnız platform admin: periyodik kontrol yetkilisi olarak bağlı olduğu PK firması ("" → kaldır)
    pk_firma_id: Optional[str] = None

class AdminUserUpdate(BaseModel):
    username: Optional[str] = None
    email: Optional[EmailStr] = None
    password: Optional[str] = None
    password_confirm: Optional[str] = None
    role: Optional[str] = None
    rol_id: Optional[str] = None
    firma_adi: Optional[str] = None
    # Periyodik kontrol yetkilisi bilgileri (rolde zorunluysa); boşsa kullanıcı ilk girişte doldurur
    yetkili_bilgileri: Optional[dict] = None
    # Yalnız platform admin: periyodik kontrol yetkilisi olarak bağlı olduğu PK firması ("" → kaldır)
    pk_firma_id: Optional[str] = None

async def _pk_firma_alani(role: str, istenen: Optional[str]) -> Optional[str]:
    """Admin için PK firması (var olmalı); admin olmayan kullanıcıda alan tutulmaz (firma_adi'dan çıkar)."""
    pid = (istenen or "").strip() or None
    if role != "admin" or not pid:
        return None
    if not await db.pk_firmalari.find_one({"id": pid}, {"_id": 1}):
        raise HTTPException(status_code=422, detail="Seçilen periyodik kontrol firması bulunamadı")
    return pid


def _yetkili_dogrula(bilgi: Optional[dict]) -> Optional[dict]:
    """Admin'in girdiği yetkili bilgileri: tamamen boşsa None (kullanıcı kendisi girer), kısmen doluysa
    eksiksiz ve geçerli olmalı (422)."""
    if not bilgi or not any(str(bilgi.get(k) or "").strip() for k in yt.ALANLAR):
        return None
    try:
        return yt.YetkiliBilgileri(**{k: bilgi.get(k) for k in yt.ALANLAR}).model_dump()
    except Exception as e:
        hatalar = getattr(e, "errors", lambda: [])()
        raise HTTPException(status_code=422, detail=(hatalar[0].get("msg", "").replace("Value error, ", "")
                                                    if hatalar else "Yetkili bilgileri geçersiz"))


@router.get("", response_model=List[UserResponse])
async def get_users(
    durum: Optional[str] = Query(None, description="aktif | pasif | silinmek_uzere | silindi"),
    current_user: dict = Depends(get_current_user),
):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    flt = {}
    if durum:
        if durum not in ul.HESAP_DURUMLARI:
            raise HTTPException(status_code=400, detail="Geçersiz durum")
        flt = {"hesap_durumu": {"$in": [None, ul.AKTIF]}} if durum == ul.AKTIF else {"hesap_durumu": durum}
    users = await db.users.find(flt, {"_id": 0, "password": 0, "active_session_token": 0, "verification_code": 0}).to_list(1000)
    adlar = await rs.rol_adlari(db)
    
    result = []
    for user in users:
        created = user.get("created_at")
        if isinstance(created, str):
            try:
                created = datetime.fromisoformat(created)
            except ValueError:
                created = datetime.now(timezone.utc)
        elif created is None:
            created = datetime.now(timezone.utc)
        result.append(UserResponse(
            id=user["id"],
            username=user.get("username", user["email"].split("@")[0]),
            email=user["email"],
            role=user["role"],
            rol_id=user.get("rol_id"),
            rol_adi=rs.rol_adi(user, adlar),
            firma_adi=user.get("firma_adi"),
            email_verified=user.get("email_verified", False),
            ad=user.get("ad"),
            soyad=user.get("soyad"),
            sehir=user.get("sehir"),
            dogum_tarihi=user.get("dogum_tarihi"),
            profil_resmi=user.get("profil_resmi"),
            telefon=user.get("telefon"),
            created_at=created,
            hesap_durumu=ul.hesap_durumu(user),
            silme_tarihi=user.get("silme_tarihi"),
            silme_talebi=user.get("silme_talebi"),
            yetkili_bilgileri=user.get("yetkili_bilgileri"),
            yetkili_bekleyen=bool(user.get("yetkili_bekleyen")),
            pk_firma_id=user.get("pk_firma_id"),
        ))
    
    return result

@router.post("", response_model=UserResponse)
async def admin_create_user(user_data: AdminUserCreate, current_user: dict = Depends(get_current_user)):
    """Admin tarafından kullanıcı oluşturma"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    if user_data.password != user_data.password_confirm:
        raise HTTPException(status_code=400, detail="Şifreler eşleşmiyor")
    
    if len(user_data.password) < 6:
        raise HTTPException(status_code=400, detail="Şifre en az 6 karakter olmalıdır")

    rol_alanlari = await _rol_coz(user_data.role, user_data.rol_id)
    role = rol_alanlari["role"]
    # Firma zorunlu; yalnızca Platform Yöneticisi (admin) için boş olabilir
    firma_adi = await resolve_user_firma(db, user_data.firma_adi, role)
    
    existing_email = await db.users.find_one({"email": user_data.email})
    if existing_email:
        raise HTTPException(status_code=400, detail="Bu email zaten kayıtlı")
    
    existing_username = await db.users.find_one({"username": user_data.username})
    if existing_username:
        raise HTTPException(status_code=400, detail="Bu kullanıcı adı zaten alınmış")
    
    user = User(
        username=user_data.username,
        email=user_data.email,
        password=get_password_hash(user_data.password),
        role=role,
        rol_id=rol_alanlari.get("rol_id"),
        permissions=rol_alanlari.get("permissions"),
        firma_adi=firma_adi,
        email_verified=True  # Admin oluşturduğu için doğrulanmış sayılır
    )
    
    doc = user.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    yb = _yetkili_dogrula(user_data.yetkili_bilgileri)
    if yb:
        doc["yetkili_bilgileri"] = {**yb, "guncelleyen": "admin", "updated_at": datetime.now(timezone.utc).isoformat()}
    doc["pk_firma_id"] = await _pk_firma_alani(role, user_data.pk_firma_id)
    await db.users.insert_one(doc)
    await _audit("kullanici_olusturuldu", current_user, doc, rol=role, rol_id=user.rol_id, firma_adi=firma_adi)
    if await yt.bayrak_guncelle(db, user.id):
        await yt.bildirim_gonder(db, user.id)
    
    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        role=user.role,
        rol_id=user.rol_id,
        rol_adi=rs.rol_adi(doc, await rs.rol_adlari(db)),
        permissions=user.permissions,
        firma_adi=firma_adi,
        email_verified=user.email_verified,
        created_at=user.created_at,
        yetkili_bilgileri=doc.get("yetkili_bilgileri"),
        pk_firma_id=doc.get("pk_firma_id"),
        yetkili_bekleyen=bool((await db.users.find_one({"id": user.id}, {"_id": 0, "yetkili_bekleyen": 1}) or {}).get("yetkili_bekleyen"))
    )

@router.put("/{user_id}", response_model=UserResponse)
async def admin_update_user(user_id: str, user_data: AdminUserUpdate, current_user: dict = Depends(get_current_user)):
    """Admin tarafından kullanıcı güncelleme"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    existing_user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not existing_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    
    update_data = {}
    
    if user_data.username and user_data.username != existing_user.get("username"):
        existing_username = await db.users.find_one({"username": user_data.username, "id": {"$ne": user_id}})
        if existing_username:
            raise HTTPException(status_code=400, detail="Bu kullanıcı adı zaten alınmış")
        update_data["username"] = user_data.username
    
    if user_data.email and user_data.email != existing_user.get("email"):
        existing_email = await db.users.find_one({"email": user_data.email, "id": {"$ne": user_id}})
        if existing_email:
            raise HTTPException(status_code=400, detail="Bu email zaten kayıtlı")
        update_data["email"] = user_data.email
    
    # Rol: yalnızca gerçekten değiştiyse uygulanır (aynı rol yeniden seçilirse kullanıcıya özel izinler korunur)
    istenen_admin = user_data.role == "admin"
    mevcut_rid = existing_user.get("rol_id") or (existing_user.get("role") if existing_user.get("role") != "admin" else None)
    rol_degisti = (
        (istenen_admin and existing_user.get("role") != "admin")
        or (not istenen_admin and user_data.rol_id and user_data.rol_id != mevcut_rid)
        or (not istenen_admin and not user_data.rol_id and user_data.role and (
            existing_user.get("role") == "admin" or user_data.role != mevcut_rid))
    )
    if rol_degisti:
        update_data.update(await _rol_coz(user_data.role, user_data.rol_id))
    new_role = update_data.get("role", existing_user.get("role"))

    # Firma: gönderilmediyse mevcut değer korunur; sonuçta admin dışı rolde firma zorunlu
    old_firma = existing_user.get("firma_adi") or None
    if user_data.firma_adi is not None:
        new_firma = await resolve_user_firma(db, user_data.firma_adi, new_role)
    else:
        new_firma = old_firma  # gönderilmediyse olduğu gibi kalır
        if new_role != "admin" and not new_firma:
            raise HTTPException(status_code=400, detail="Firma seçimi zorunludur")
    if new_firma != old_firma:
        update_data["firma_adi"] = new_firma
    
    # Şifre: boşsa değişmez
    if user_data.password:
        if user_data.password != user_data.password_confirm:
            raise HTTPException(status_code=400, detail="Şifreler eşleşmiyor")
        if len(user_data.password) < 6:
            raise HTTPException(status_code=400, detail="Şifre en az 6 karakter olmalıdır")
        update_data["password"] = get_password_hash(user_data.password)
    
    yb = _yetkili_dogrula(user_data.yetkili_bilgileri)
    if yb:
        update_data["yetkili_bilgileri"] = {**yb, "guncelleyen": "admin", "updated_at": datetime.now(timezone.utc).isoformat()}

    # PK firması: yalnız admin'de tutulur; gönderildiyse ya da rol değiştiyse yeniden hesaplanır
    if user_data.pk_firma_id is not None or rol_degisti:
        istenen_pk = user_data.pk_firma_id if user_data.pk_firma_id is not None else existing_user.get("pk_firma_id")
        yeni_pk = await _pk_firma_alani(new_role, istenen_pk)
        if yeni_pk != existing_user.get("pk_firma_id"):
            update_data["pk_firma_id"] = yeni_pk

    if update_data:
        await db.users.update_one({"id": user_id}, {"$set": update_data})
    if (rol_degisti or yb) and await yt.bayrak_guncelle(db, user_id):
        await yt.bildirim_gonder(db, user_id)
    if update_data:
        if "firma_adi" in update_data:
            await _audit("kullanici_firma_degisti", current_user, existing_user,
                         eski_firma=old_firma, yeni_firma=new_firma)
        if rol_degisti:
            await _audit("kullanici_rol_degisti", current_user, existing_user,
                         eski_rol=existing_user.get("role"), yeni_rol=update_data["role"],
                         eski_rol_id=existing_user.get("rol_id"), yeni_rol_id=update_data.get("rol_id"))
    
    updated_user = await db.users.find_one({"id": user_id}, {"_id": 0, "password": 0})
    
    created = updated_user.get("created_at")
    if isinstance(created, str):
        try:
            created = datetime.fromisoformat(created)
        except ValueError:
            created = datetime.now(timezone.utc)
    elif created is None:
        created = datetime.now(timezone.utc)
    return UserResponse(
        id=updated_user["id"],
        username=updated_user.get("username", updated_user["email"].split("@")[0]),
        email=updated_user["email"],
        role=updated_user["role"],
        rol_id=updated_user.get("rol_id"),
        rol_adi=rs.rol_adi(updated_user, await rs.rol_adlari(db)),
        permissions=updated_user.get("permissions"),
        firma_adi=updated_user.get("firma_adi"),
        email_verified=updated_user.get("email_verified", False),
        created_at=created,
        yetkili_bilgileri=updated_user.get("yetkili_bilgileri"),
        yetkili_bekleyen=bool(updated_user.get("yetkili_bekleyen")),
        pk_firma_id=updated_user.get("pk_firma_id"),
    )

# ======================================================================
# Kullanıcı yaşam döngüsü (pasifleştir / aktifleştir / sil-anonimleştir)
# Kurallar: services/user_lifecycle.py
# ======================================================================

class IslemBody(BaseModel):
    gerekce: Optional[str] = Field(default=None, max_length=500)


class SilBody(BaseModel):
    email_teyit: str
    gerekce: Optional[str] = Field(default=None, max_length=500)
    bekleme_gun: int = 0  # 0 = hemen, 30 = önce pasif, 30 gün sonra otomatik anonimleştirme


class TopluBody(BaseModel):
    user_ids: List[str]
    gerekce: Optional[str] = Field(default=None, max_length=500)


class SilmeTalebiBody(BaseModel):
    gerekce: Optional[str] = Field(default=None, max_length=500)


async def _hedef(user_id: str) -> dict:
    u = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not u:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    return u


# ---- kendi hesabı için silme talebi (her kullanıcı) ----

@router.get("/me/silme-talebi")
async def get_my_silme_talebi(current_user: dict = Depends(get_current_user)):
    return {"talep": current_user.get("silme_talebi")}


@router.post("/me/silme-talebi")
async def create_my_silme_talebi(body: SilmeTalebiBody, current_user: dict = Depends(get_current_user)):
    mevcut = current_user.get("silme_talebi") or {}
    if mevcut.get("durum") == "bekliyor":
        return {"message": "Talebiniz zaten iletildi", "talep": mevcut}
    talep = {"tarih": datetime.now(timezone.utc).isoformat(), "gerekce": (body.gerekce or "").strip() or None,
             "durum": "bekliyor"}
    await db.users.update_one({"id": current_user["id"]}, {"$set": {"silme_talebi": talep}})
    await ul.audit(db, "silme_talebi_olusturuldu", current_user, current_user, talep["gerekce"])
    # Adminlere bildirim (e-posta yazılmaz; kullanıcı adıyla — silinirse anonimleştirilir)
    from models.notification import Notification, NotificationType
    admins = await db.users.find({"role": "admin", "hesap_durumu": {"$nin": sorted(ul.KAPALI_DURUMLAR)}},
                                 {"_id": 0, "id": 1}).to_list(100)
    docs = []
    for a in admins:
        n = Notification(type=NotificationType.SYSTEM, title="Hesap silme talebi",
                         message=f"'{current_user.get('username')}' hesabının silinmesini talep etti. Kullanıcı Onayları sayfasından inceleyin.",
                         sender_id=current_user["id"], sender_username=current_user.get("username"), recipient_id=a["id"]).model_dump()
        n["created_at"] = n["created_at"].isoformat()
        docs.append(n)
    if docs:
        await db.notifications.insert_many(docs)
    return {"message": "Silme talebiniz yöneticiye iletildi", "talep": talep}


@router.delete("/me/silme-talebi")
async def cancel_my_silme_talebi(current_user: dict = Depends(get_current_user)):
    if (current_user.get("silme_talebi") or {}).get("durum") != "bekliyor":
        raise HTTPException(status_code=400, detail="Bekleyen bir silme talebiniz yok")
    await db.users.update_one({"id": current_user["id"]}, {"$unset": {"silme_talebi": ""}})
    await ul.audit(db, "silme_talebi_geri_alindi", current_user, current_user)
    return {"message": "Silme talebiniz geri alındı"}


@router.get("/silme-talepleri")
async def list_silme_talepleri(current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    flt = {"silme_talebi.durum": "bekliyor", "hesap_durumu": {"$ne": ul.SILINDI}}
    rows = await db.users.find(flt, {"_id": 0, "id": 1, "username": 1, "email": 1, "ad": 1, "soyad": 1,
                                      "firma_adi": 1, "role": 1, "hesap_durumu": 1, "silme_talebi": 1}).to_list(1000)
    return {"talepler": rows}


@router.post("/{user_id}/silme-talebi-reddet")
async def reject_silme_talebi(user_id: str, body: IslemBody, current_user: dict = Depends(get_current_user)):
    hedef = await _hedef(user_id)
    ul.assert_can_manage(current_user, hedef)
    if (hedef.get("silme_talebi") or {}).get("durum") != "bekliyor":
        raise HTTPException(status_code=400, detail="Bekleyen bir silme talebi yok")
    await db.users.update_one({"id": user_id}, {"$set": {"silme_talebi.durum": "reddedildi",
                                                         "silme_talebi.karar_tarihi": datetime.now(timezone.utc).isoformat()}})
    await ul.audit(db, "silme_talebi_reddedildi", current_user, hedef, body.gerekce)
    return {"message": "Silme talebi kapatıldı"}


# ---- yönetici işlemleri ----

@router.post("/{user_id}/pasiflestir")
async def pasiflestir_user(user_id: str, body: IslemBody, current_user: dict = Depends(get_current_user)):
    hedef = await _hedef(user_id)
    ul.assert_can_manage(current_user, hedef)
    if ul.hesap_durumu(hedef) == ul.PASIF:
        raise HTTPException(status_code=400, detail="Kullanıcı zaten pasif")
    await ul.pasiflestir(db, current_user, hedef, body.gerekce)
    return {"message": "Kullanıcı pasifleştirildi; oturumları kapatıldı"}


@router.post("/{user_id}/aktiflestir")
async def aktiflestir_user(user_id: str, body: IslemBody, current_user: dict = Depends(get_current_user)):
    hedef = await _hedef(user_id)
    ul.assert_can_manage(current_user, hedef)
    await ul.aktiflestir(db, current_user, hedef, body.gerekce)
    return {"message": "Kullanıcı aktifleştirildi"}


@router.post("/{user_id}/silme-iptal")
async def silme_iptal_user(user_id: str, body: IslemBody, current_user: dict = Depends(get_current_user)):
    hedef = await _hedef(user_id)
    ul.assert_can_manage(current_user, hedef)
    await ul.silme_iptal(db, current_user, hedef, body.gerekce)
    return {"message": "Planlanan silme iptal edildi; kullanıcı pasif kaldı"}


async def _sil(user_id: str, body: SilBody, current_user: dict) -> dict:
    hedef = await _hedef(user_id)
    ul.assert_can_manage(current_user, hedef)
    if ul.hesap_durumu(hedef) == ul.SILINDI:
        raise HTTPException(status_code=400, detail="Kullanıcı zaten silinmiş")
    if (body.email_teyit or "").strip().lower() != (hedef.get("email") or "").strip().lower():
        raise HTTPException(status_code=400, detail="E-posta teyidi eşleşmiyor")
    if body.bekleme_gun not in (0, ul.BEKLEME_GUN):
        raise HTTPException(status_code=400, detail=f"Bekleme süresi 0 veya {ul.BEKLEME_GUN} gün olabilir")
    if body.bekleme_gun:
        tarih = await ul.silme_planla(db, current_user, hedef, body.gerekce, body.bekleme_gun)
        return {"message": f"Kullanıcı pasifleştirildi; {ul.BEKLEME_GUN} gün sonra silinecek", "silme_tarihi": tarih}
    sonuc = await ul.anonimlestir(db, current_user, hedef, body.gerekce)
    return {"message": "Kullanıcı silindi (kişisel veriler anonimleştirildi)", **sonuc}


@router.post("/{user_id}/sil")
async def sil_user(user_id: str, body: SilBody, current_user: dict = Depends(get_current_user)):
    return await _sil(user_id, body, current_user)


@router.delete("/{user_id}")
async def delete_user(user_id: str, body: SilBody, current_user: dict = Depends(get_current_user)):
    """Eski yol; artık kalıcı ham silme yok — /sil ile aynı (e-posta teyidi zorunlu)."""
    return await _sil(user_id, body, current_user)


@router.post("/bulk-pasiflestir")
async def bulk_pasiflestir(body: TopluBody, current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    ok, atlanan = 0, []
    for uid in dict.fromkeys(body.user_ids):
        try:
            hedef = await _hedef(uid)
            ul.assert_can_manage(current_user, hedef)
            if ul.hesap_durumu(hedef) != ul.AKTIF:
                raise HTTPException(status_code=400, detail="Kullanıcı aktif değil")
            await ul.pasiflestir(db, current_user, hedef, body.gerekce)
            ok += 1
        except HTTPException as e:
            atlanan.append({"id": uid, "neden": e.detail})
    msg = f"{ok} kullanıcı pasifleştirildi" + (f", {len(atlanan)} atlandı" if atlanan else "")
    return {"message": msg, "pasiflestirilen": ok, "atlanan": atlanan}
