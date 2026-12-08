"""Sync router pytest tests — idempotency, conflict, forbidden, rapor_no."""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_INSPECTOR_PASSWORD
import os
import uuid
import requests

BACKEND = os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8001"
API = f"{BACKEND}/api"

ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}


def _login(creds=ADMIN):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=10)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _ah(tok): return {"Authorization": f"Bearer {tok}"}


def _get_project_city():
    tok = _login()
    projeler = requests.get(f"{API}/projeler", headers=_ah(tok), timeout=10).json()
    assert projeler
    sehirler = requests.get(f"{API}/sehirler", headers=_ah(tok), timeout=10).json()
    return projeler[0]["id"], sehirler[0]["isim"], tok


def test_rapor_no_generated_offline_stripped():
    pid, sehir, tok = _get_project_city()
    rid = str(uuid.uuid4())
    op = {
        "op_id": str(uuid.uuid4()),
        "entity": "raporlar",
        "action": "create",
        "data": {
            "id": rid, "rapor_no": "OFFLINE-ABC123",
            "proje_id": pid, "sehir": sehir,
            "ekipman_adi": "Test Vinci",
            "kategori": "Vinç", "alt_kategori": None,
            "firma": "TEST Firma", "lokasyon": "Saha 1",
            "marka_model": "XYZ", "seri_no": "SN-1",
            "periyot": "1 Yıl", "gecerlilik_tarihi": "2027-01-01",
            "uygunluk": "Uygun",
        },
    }
    r = requests.post(f"{API}/sync/batch", headers=_ah(tok), json={"operations": [op]}, timeout=15)
    assert r.status_code == 200
    res = r.json()["results"][0]
    assert res["status"] == "ok", res
    sd = res["server_doc"]
    assert sd["rapor_no"] and not sd["rapor_no"].startswith("OFFLINE-"), sd["rapor_no"]
    assert sd["id"] == rid
    # Cleanup
    requests.delete(f"{API}/raporlar/{rid}", headers=_ah(tok), timeout=10)


def test_idempotency_replay():
    pid, sehir, tok = _get_project_city()
    rid = str(uuid.uuid4())
    oid = str(uuid.uuid4())
    op = {
        "op_id": oid, "entity": "raporlar", "action": "create",
        "data": {"id": rid, "proje_id": pid, "sehir": sehir, "ekipman_adi": "İdempotent",
                 "kategori": "Vinç", "firma": "TEST", "uygunluk": "Uygun"},
    }
    r1 = requests.post(f"{API}/sync/batch", headers=_ah(tok), json={"operations": [op]}, timeout=15).json()["results"][0]
    r2 = requests.post(f"{API}/sync/batch", headers=_ah(tok), json={"operations": [op]}, timeout=15).json()["results"][0]
    assert r1["status"] == "ok"
    assert r2.get("replayed") is True
    assert r2["server_doc"]["id"] == rid
    # DB'de 1 kayit var
    g = requests.get(f"{API}/raporlar/{rid}", headers=_ah(tok), timeout=10)
    assert g.status_code == 200
    requests.delete(f"{API}/raporlar/{rid}", headers=_ah(tok), timeout=10)


def test_update_conflict():
    pid, sehir, tok = _get_project_city()
    rid = str(uuid.uuid4())
    r_create = requests.post(f"{API}/sync/batch", headers=_ah(tok),
        json={"operations": [{"op_id": str(uuid.uuid4()), "entity": "raporlar", "action": "create",
            "data": {"id": rid, "proje_id": pid, "sehir": sehir, "ekipman_adi": "Conflict", "kategori": "Vinç", "firma": "TEST", "uygunluk": "Uygun"}}]},
        timeout=15).json()["results"][0]
    assert r_create["status"] == "ok"
    first_upd = r_create["server_doc"]["updated_at"]

    # Server-side update → updated_at degisir
    requests.put(f"{API}/raporlar/{rid}", headers=_ah(tok), json={"ekipman_adi": "Sunucu Degisikligi"}, timeout=10)

    # Client eski base_updated_at ile update gonderir → conflict
    op_u = {"op_id": str(uuid.uuid4()), "entity": "raporlar", "action": "update",
            "base_updated_at": first_upd,
            "data": {"id": rid, "ekipman_adi": "Istemci Degisikligi"}}
    r = requests.post(f"{API}/sync/batch", headers=_ah(tok), json={"operations": [op_u]}, timeout=15).json()["results"][0]
    assert r["status"] == "conflict", r
    assert r["server_doc"]["ekipman_adi"] == "Sunucu Degisikligi"

    # force=true ile ayni op (farkli op_id) → ok
    op_f = {"op_id": str(uuid.uuid4()), "entity": "raporlar", "action": "update",
            "force": True, "data": {"id": rid, "ekipman_adi": "Force Istemci"}}
    r2 = requests.post(f"{API}/sync/batch", headers=_ah(tok), json={"operations": [op_f]}, timeout=15).json()["results"][0]
    assert r2["status"] == "ok"
    assert r2["server_doc"]["ekipman_adi"] == "Force Istemci"
    requests.delete(f"{API}/raporlar/{rid}", headers=_ah(tok), timeout=10)


def test_forbidden_without_create_perm():
    # rapor_create yetkisi olmayan kullanici
    _login()
    admin_tok = _login()
    # Inspector al
    users = requests.get(f"{API}/auth/admin/users", headers=_ah(admin_tok), timeout=10).json().get("users", [])
    insp = next((u for u in users if u.get("role") == "inspector"), None)
    if not insp:
        return  # inspector yoksa test atla
    # rapor_create=False yap
    requests.put(f"{API}/auth/admin/users/{insp['id']}/permissions", headers=_ah(admin_tok),
                 json={"permissions": {"rapor_create": False, "rapor_view": True}}, timeout=10)

    # Inspector ile login
    # NOT: test_credentials'ten gercek password cekilebilir; burada password reset edilebiliyor sadece admin tarafindan.
    # Ortak test şifresi: TEST_INSPECTOR_PASSWORD (.env.test)
    try:
        itok = _login({"email": insp["email"], "password": TEST_INSPECTOR_PASSWORD})
    except AssertionError:
        return  # giris yapilamadi → atla

    pid, sehir, _ = _get_project_city()
    op = {"op_id": str(uuid.uuid4()), "entity": "raporlar", "action": "create",
          "data": {"id": str(uuid.uuid4()), "proje_id": pid, "sehir": sehir,
                   "ekipman_adi": "Yasaklı", "kategori": "Vinç", "firma": "TEST", "uygunluk": "Uygun"}}
    r = requests.post(f"{API}/sync/batch", headers=_ah(itok), json={"operations": [op]}, timeout=15).json()["results"][0]
    assert r["status"] == "forbidden", r
    # Yetkiyi geri ac
    requests.put(f"{API}/auth/admin/users/{insp['id']}/permissions", headers=_ah(admin_tok),
                 json={"permissions": {"rapor_create": True, "rapor_view": True}}, timeout=10)


def test_owner_mismatch_rejected_and_not_applied():
    """Aynı cihazda başka kullanıcının kuyruğu bu oturumla uygulanmaz (owner_user_id eşleşmeli)."""
    pid, sehir, tok = _get_project_city()
    rid = str(uuid.uuid4())
    op = {
        "op_id": str(uuid.uuid4()), "entity": "raporlar", "action": "create",
        "owner_user_id": "baska-kullanici-" + uuid.uuid4().hex[:8],
        "data": {"id": rid, "proje_id": pid, "sehir": sehir, "ekipman_adi": "Sahip uyuşmazlığı",
                 "kategori": "Vinç", "firma": "TEST", "uygunluk": "Uygun"},
    }
    r = requests.post(f"{API}/sync/batch", headers=_ah(tok), json={"operations": [op]}, timeout=15)
    assert r.status_code == 200
    res = r.json()["results"][0]
    assert res["status"] == "forbidden", res
    g = requests.get(f"{API}/raporlar/{rid}", headers=_ah(tok), timeout=10)
    assert g.status_code == 404
    # Kendi kimliğiyle gönderilen op normal işlenir
    me = requests.get(f"{API}/auth/me", headers=_ah(tok), timeout=10).json()
    op2 = {**op, "op_id": str(uuid.uuid4()), "owner_user_id": me["id"]}
    r2 = requests.post(f"{API}/sync/batch", headers=_ah(tok), json={"operations": [op2]}, timeout=15)
    assert r2.json()["results"][0]["status"] == "ok", r2.text
    requests.delete(f"{API}/raporlar/{rid}", headers=_ah(tok), timeout=10)
