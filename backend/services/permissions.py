"""
Kullanıcı bazlı yetki (permission) sistemi.
Admin tüm yetkilere sahiptir. Diğer roller kullanıcı düzeyinde açılıp kapatılabilir.
"""
from fastapi import HTTPException

# Yetki anahtarları — frontend UI ile birebir eşleşmeli
PERMISSION_KEYS = [
    "rapor_view",      "rapor_create",
    "iskele_view",     "iskele_create",
    "cephe_view",      "cephe_create",
    "metraj_view",     "metraj_create",
    "metraj_onay_view", "metraj_onay_create",
    "gdraft_view",     "gdraft_create",
    "duyuru_view",     "duyuru_create",
    "mekanik_view",    "mekanik_create",
    "mek_blok_view",   "mek_blok_create",
    "mek_pafta_view",  "mek_pafta_create",
    "mek_imalat_view", "mek_imalat_create",
    "mek_ncr_view",    "mek_ncr_create",
    "mek_test_view",   "mek_test_create",
    "mek_onay_view",   "mek_onay_create",
    "mek_mahal_view",  "mek_mahal_create",
    "mek_malzeme_view","mek_malzeme_create",
    "mek_sevkiyat_view","mek_sevkiyat_create",
    "mek_dxf_view",    "mek_dxf_create",
    "periyodik_view",  "periyodik_create",
    "periyodik_onay_view", "periyodik_onay_create",
]

PERMISSION_LABELS = {
    "rapor_view":     "Ekipman Görüntüleme",
    "rapor_create":   "Ekipman Ekleme",
    "iskele_view":    "İskele Bileşeni Görüntüleme",
    "iskele_create":  "İskele Bileşeni Ekleme",
    "cephe_view":     "Cephe İskelesi Görüntüleme",
    "cephe_create":   "Cephe İskelesi Ekleme",
    "metraj_view":    "Metraj Cetveli Görüntüleme",
    "metraj_create":  "Metraj Cetveli Ekleme",
    "metraj_onay_view":   "Metraj Düzeltme ve Onay Görüntüleme",
    "metraj_onay_create": "Metraj Düzeltme ve Onay (proje mühendisi / şef)",
    "gdraft_view":    "G-Draft Röleve Görüntüleme",
    "gdraft_create":  "G-Draft Röleve Ekleme",
    "duyuru_view":    "Duyurular Görüntüleme",
    "duyuru_create":  "Duyurular Ekleme",
    "mekanik_view":   "Mekanik Tesisat Görüntüleme",
    "mekanik_create": "Mekanik Tesisat Ekleme",
    "mek_blok_view":  "Mek. Blok/Kat Görüntüleme",
    "mek_blok_create":"Mek. Blok/Kat Ekleme",
    "mek_pafta_view": "Mek. Pafta Görüntüleme",
    "mek_pafta_create":"Mek. Pafta Ekleme",
    "mek_imalat_view":"Mek. İmalat Görüntüleme",
    "mek_imalat_create":"Mek. İmalat Ekleme",
    "mek_ncr_view":   "Mek. Uygunsuzluk Görüntüleme",
    "mek_ncr_create": "Mek. Uygunsuzluk Ekleme",
    "mek_test_view":  "Mek. Test Görüntüleme",
    "mek_test_create":"Mek. Test Ekleme",
    "mek_onay_view":  "Mek. Malzeme Onayı Görüntüleme",
    "mek_onay_create":"Mek. Malzeme Onayı Ekleme",
    "mek_mahal_view": "Mek. Mahal Listesi Görüntüleme",
    "mek_mahal_create":"Mek. Mahal Listesi Ekleme",
    "mek_malzeme_view":"Mek. Daire Malzeme Listesi Görüntüleme",
    "mek_malzeme_create":"Mek. Daire Malzeme Listesi Ekleme",
    "mek_sevkiyat_view":"Mek. Sevkiyat/Numune Görüntüleme",
    "mek_sevkiyat_create":"Mek. Sevkiyat/Numune Ekleme",
    "mek_dxf_view":   "Mek. DXF Metraj ve Konum Görüntüleme",
    "mek_dxf_create": "Mek. DXF Metraj ve Konum Ekleme",
    "periyodik_view":   "Periyodik Kontrol İş Emri Görüntüleme",
    "periyodik_create": "Periyodik Kontrol İş Emri Ekleme",
    "periyodik_onay_view":   "Periyodik Kontrol Muayene Onayı Görüntüleme",
    "periyodik_onay_create": "Periyodik Kontrol Muayene Onayı Ekleme",
}

# Arayüz için modül grupları: [{baslik, view, create}] (rol düzenleme ekranı)
PERMISSION_GROUPS = [
    {"baslik": PERMISSION_LABELS[v].replace(" Görüntüleme", ""), "view": v, "create": v[: -len("_view")] + "_create"}
    for v in PERMISSION_KEYS if v.endswith("_view")
]

# Yeni kullanıcı için güvenli varsayılanlar
def default_permissions() -> dict:
    return {
        # Görüntüleme varsayılan True
        "rapor_view": True, "iskele_view": True, "cephe_view": True,
        "metraj_view": True, "metraj_onay_view": True, "gdraft_view": True, "duyuru_view": True,
        "mekanik_view": True, "mek_blok_view": True, "mek_pafta_view": True,
        "mek_imalat_view": True, "mek_ncr_view": True, "mek_test_view": True,
        "mek_onay_view": True, "mek_mahal_view": True, "mek_malzeme_view": True,
        "mek_sevkiyat_view": True, "mek_dxf_view": True,
        "periyodik_view": True, "periyodik_onay_view": True,
        # Oluşturma varsayılan False (admin açar)
        "rapor_create": False, "iskele_create": False, "cephe_create": False,
        "metraj_create": False, "metraj_onay_create": False, "gdraft_create": False, "duyuru_create": False,
        "mekanik_create": False, "mek_blok_create": False, "mek_pafta_create": False,
        "mek_imalat_create": False, "mek_ncr_create": False, "mek_test_create": False,
        "mek_onay_create": False, "mek_mahal_create": False, "mek_malzeme_create": False,
        "mek_sevkiyat_create": False, "mek_dxf_create": False,
        "periyodik_create": False, "periyodik_onay_create": False,
    }


def has_permission(user: dict, key: str) -> bool:
    """Admin her zaman True. Diğer roller için user.permissions[key], yoksa default."""
    if not user:
        return False
    if user.get("role") == "admin":
        return True
    perms = user.get("permissions") or {}
    if key in perms:
        return bool(perms[key])
    return default_permissions().get(key, False)


def require_permission(user: dict, key: str):
    """Yetki yoksa 403 fırlatır. Admin bypass."""
    if not has_permission(user, key):
        label = PERMISSION_LABELS.get(key, key)
        raise HTTPException(
            status_code=403,
            detail=f"Bu işlem için yetkiniz yok ({label}). Yönetici ile iletişime geçin."
        )


# ============== Firma scope helper (centralized) ==============
# Kuralı: admin → None (filtre yok); firma_adi atanmış kullanıcı → firma_adi;
# firma_adi boş non-admin kullanıcı → asla eşleşmeyen sentinel ("__NO_FIRMA_DENY__")
# Böylece admin tarafından oluşturulan ama henüz firmaya atanmamış kullanıcı hiçbir firma
# verisini göremez (güvenli-varsayılan).
_NO_FIRMA_DENY = "__NO_FIRMA_DENY__"

# Periyodik kontrol (PK) firması kapsamı: kullanıcının firması bir PK firmasıysa (pk_firmalari kısa adı
# ya da unvanı), Müşteri Portalı'nda o PK firmasına atanmış müşteri firmaları (portal_firmalari.pk_firma_id)
# da kullanıcının kapsamına girer. `get_current_user` her istekte `user["_firma_kapsami"]` alanını
# `firma_kapsami_hesapla` ile doldurur (kendi firması ilk sırada); veritabanına yazılmaz.
KAPSAM_ALANI = "_firma_kapsami"


async def pk_firmasi_bul(firma_adi):
    """Ad (kısa ad / unvan, Türkçe karakter ve büyük-küçük harf duyarsız) bir PK firmasıyla eşleşirse o firma."""
    if not firma_adi:
        return None
    from database import db
    from services.firma_names import normalize_firma
    n = normalize_firma(firma_adi)
    async for f in db.pk_firmalari.find({}, {"_id": 0, "id": 1, "unvan": 1, "kisa_ad": 1}):
        if n in (normalize_firma(f.get("kisa_ad")), normalize_firma(f.get("unvan"))):
            return f
    return None


async def kullanicinin_pk_firmasi(user: dict):
    """Kullanıcının periyodik kontrol yetkilisi olarak bağlı olduğu PK firması (en fazla bir):
    platform admin'de `pk_firma_id`, diğerlerinde firması bir PK firmasıysa o."""
    if not user:
        return None
    from database import db
    if user.get("role") == "admin":
        pid = user.get("pk_firma_id")
        return await db.pk_firmalari.find_one({"id": pid}, {"_id": 0, "id": 1, "unvan": 1, "kisa_ad": 1}) if pid else None
    return await pk_firmasi_bul(user.get("firma_adi"))


async def firma_kapsami_hesapla(user: dict) -> list:
    """Non-admin kullanıcının erişebildiği firma adları: kendi firması + (PK firmasıysa) atanmış müşteriler."""
    fa = (user or {}).get("firma_adi")
    if not fa or user.get("role") == "admin":
        return [fa] if fa else []
    from database import db
    pk = await pk_firmasi_bul(fa)
    if not pk:
        return [fa]
    musteriler = [k["firma_adi"] async for k in db.portal_firmalari.find(
        {"pk_firma_id": pk["id"]}, {"_id": 0, "firma_adi": 1}) if k.get("firma_adi")]
    return [fa] + sorted({m for m in musteriler if m != fa})


async def musterinin_pk_firma_adlari(musteri_firma) -> list:
    """Müşteri firmasına atanmış PK firmasının olası kullanıcı firma adları (kısa ad, unvan)."""
    if not musteri_firma:
        return []
    from database import db
    k = await db.portal_firmalari.find_one({"firma_adi": musteri_firma, "pk_firma_id": {"$nin": [None, ""]}},
                                           {"_id": 0, "pk_firma_id": 1})
    if not k:
        return []
    f = await db.pk_firmalari.find_one({"id": k["pk_firma_id"]}, {"_id": 0, "unvan": 1, "kisa_ad": 1})
    return [a for a in ((f or {}).get("kisa_ad"), (f or {}).get("unvan")) if a]


def firma_kapsaminda(user: dict, firma) -> bool:
    """Python tarafında karşılaştırma: admin her firmayı, diğerleri kapsamındakileri görür."""
    if not user:
        return False
    if user.get("role") == "admin":
        return True
    fa = user.get("firma_adi")
    if not fa or not firma:
        return False
    return firma in (user.get(KAPSAM_ALANI) or [fa])


def firma_scope(user: dict):
    """Router'larda `_firma_scope` yerine kullanılacak merkezi yardımcı.
    Dönüş değeri `None` ise filtre eklenmez (admin); aksi halde
    `flt['firma_adi'] = firma_scope(user)` uygulanmalı.
    """
    if not user:
        return _NO_FIRMA_DENY
    if user.get("role") == "admin":
        return None
    fa = user.get("firma_adi")
    if not fa:
        return _NO_FIRMA_DENY
    kapsam = user.get(KAPSAM_ALANI) or []
    if len(kapsam) > 1:
        # PK firması kullanıcısı: kendi firması + atanmış müşteriler (Mongo filtresinde değer olarak kullanılır)
        return {"$in": list(kapsam)}
    return fa


def apply_firma_scope(flt: dict, user: dict, field_name: str = "firma_adi") -> dict:
    """Bir Mongo filtresine firma scope'u uygular ve değiştirilen filtreyi döndürür.
    - Admin → filtreye dokunmaz.
    - firma_adi dolu non-admin → `flt[field_name] = <firma>`.
    - firma_adi boş non-admin → `flt[field_name] = "__NO_FIRMA_DENY__"` (hiçbir kayıt dönmez; deny-by-default).

    field_name parametresi legacy koleksiyonlar için: raporlar/makineler/excel `firma` kullanıyor;
    mek_* ve iskele `firma_adi` kullanıyor.
    TODO(firma-migration): Legacy koleksiyonlarda alan adı "firma" iken kullanıcı tarafında
    "firma_adi". İleride normalize edilerek `firma_adi`'ya göç (trim + case-fold + Türkçe
    karakter) yapılmalı. Bu sırada eşleşmeyen kayıtlar için migrasyon raporu üretilecek.
    """
    scope = firma_scope(user)
    if scope is not None:
        flt[field_name] = scope
    return flt


def assert_same_firma(user: dict, firma_adi):
    """Non-admin bir kullanıcı sadece kendi firmasının projelerine yazmalı.
    `firma_adi` None ise 403.
    """
    if not user:
        raise HTTPException(status_code=401, detail="Kimlik doğrulanamadı")
    if user.get("role") == "admin":
        return
    if not firma_kapsaminda(user, firma_adi):
        raise HTTPException(
            status_code=403,
            detail="Bu işlem için kendi firmanızın projesini seçmelisiniz."
        )


def user_write_firma(user: dict, requested_firma_adi=None):
    """Yeni kayıt oluştururken document'e yazılacak firma_adi'yı belirler.
    - Admin: `requested_firma_adi` varsa onu, yoksa None kullanır (admin tüm firmalara kayıt atabilir).
    - Non-admin: kendi `user.firma_adi`'sını kullanır; istenen firma yalnızca kullanıcının kapsamındaysa
      (PK firmasına atanmış müşteri) o yazılır, aksi halde yok sayılır.
    firma_adi boş non-admin kullanıcı için `__NO_FIRMA_DENY__` döner (kayıt pratik olarak kimliksiz kalır;
    çağıran endpoint 403 vermelidir).
    """
    if not user:
        return _NO_FIRMA_DENY
    if user.get("role") == "admin":
        return requested_firma_adi
    fa = user.get("firma_adi")
    if not fa:
        return _NO_FIRMA_DENY
    if requested_firma_adi and requested_firma_adi != fa and requested_firma_adi in (user.get(KAPSAM_ALANI) or []):
        return requested_firma_adi
    return fa


def require_write_firma(user: dict, requested_firma_adi=None):
    """`user_write_firma` + deny-by-default: firması olmayan non-admin için 403.
    Yeni kayıt oluştururken veya bir kaydın `firma_adi` alanını güncellerken kullanılır;
    non-admin'in gönderdiği firma her zaman yok sayılır, kendi firması yazılır.
    """
    fa = user_write_firma(user, requested_firma_adi)
    if fa == _NO_FIRMA_DENY:
        raise HTTPException(
            status_code=403,
            detail="Hesabınız bir firmaya atanmamış; kayıt oluşturamaz veya değiştiremezsiniz. Yönetici ile iletişime geçin."
        )
    return fa


# ───────────────────── Proje üzerinden firma scope'u ─────────────────────
# Kendi firma alanı olmayan koleksiyonlar (operatorler, metraj_cetvelleri, cephe_iskeleleri…)
# kaydın `proje_id`'si üzerinden scope'lanır: projeler.firma_adi kullanıcının firmasıyla eşleşmeli.

async def scoped_proje_ids(user: dict):
    """Admin → None (filtre yok). Diğerleri → kullanıcının firmasına ait proje id listesi
    (firmasız non-admin için boş liste)."""
    scope = firma_scope(user)
    if scope is None:
        return None
    from database import db
    docs = await db.projeler.find({"firma_adi": scope}, {"_id": 0, "id": 1}).to_list(None)
    return [d["id"] for d in docs if d.get("id")]


async def apply_proje_scope(flt: dict, user: dict, field_name: str = "proje_id") -> dict:
    """Filtreyi, `field_name` kullanıcının firmasının projelerinden biri olacak şekilde daraltır."""
    ids = await scoped_proje_ids(user)
    if ids is None:
        return flt
    cur = flt.get(field_name)
    if cur is None:
        flt[field_name] = {"$in": ids}
    elif isinstance(cur, dict):
        flt.setdefault("$and", []).append({field_name: {"$in": ids}})
    elif cur not in ids:
        flt[field_name] = _NO_FIRMA_DENY
    return flt


async def scoped_proje(user: dict, proje_id, projection: dict = None) -> dict:
    """Projeyi firma scope'u ile getirir; başka firmanınsa veya yoksa 404."""
    from database import db
    flt = apply_firma_scope({"id": proje_id or ""}, user)
    proje = await db.projeler.find_one(flt, projection or {"_id": 0})
    if not proje:
        raise HTTPException(status_code=404, detail="Proje bulunamadı")
    return proje
