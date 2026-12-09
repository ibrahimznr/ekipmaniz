"""Eski Metraj Cetveli uçları (/api/metraj/…) — cetveller metraj listelerine taşındıktan sonra.

Okuma uçları (liste, tekil, Excel) arşiv için açık kalır; tüm yazma uçları 410 Gone döner.
Yeni metraj modeli: tests/test_metraj_liste.py.
"""
import os
import uuid
from datetime import datetime, timezone

import pytest
import requests
from pymongo import MongoClient

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


@pytest.fixture(scope="module")
def admin():
    r = requests.post(f"{API}/auth/login", json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}, timeout=30)
    assert r.status_code == 200, r.text
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


@pytest.fixture(scope="module")
def eski_cetvel():
    cid = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    _db.metraj_cetvelleri.insert_one({
        "id": cid, "firma_adi": f"TEST_ESKI_{cid[:8]}", "baslik": "TEST eski cetvel", "aciklama": "",
        "satirlar": [{"id": str(uuid.uuid4()), "poz_no": "1", "malzeme_adi": "Boru", "birim": "m", "miktar": 2.5,
                      "birim_fiyat": 10, "toplam": 25, "sira_no": 1}],
        "genel_toplam": 25, "created_at": now, "updated_at": now,
    })
    yield cid
    liste = _db.metraj_listeleri.find_one({"eski_cetvel_id": cid}, {"id": 1})
    if liste:
        _db.metraj_kalemleri.delete_many({"liste_id": liste["id"]})
        _db.metraj_listeleri.delete_one({"id": liste["id"]})
    _db.metraj_cetvelleri.delete_one({"id": cid})


def test_okuma_uclari_acik(admin, eski_cetvel):
    assert any(c["id"] == eski_cetvel for c in admin.get(f"{API}/metraj/", timeout=30).json())
    r = admin.get(f"{API}/metraj/{eski_cetvel}", timeout=30)
    assert r.status_code == 200 and r.json()["satirlar"][0]["miktar"] == 2.5
    assert admin.get(f"{API}/metraj/{eski_cetvel}/export-excel", timeout=30).status_code == 200
    assert admin.get(f"{API}/metraj/birimler/liste", timeout=30).status_code == 200


@pytest.mark.parametrize("method,yol,govde", [
    ("POST", "/metraj/", {"baslik": "x"}),
    ("PUT", "/metraj/{id}", {"baslik": "x"}),
    ("DELETE", "/metraj/{id}", None),
    ("POST", "/metraj/{id}/satir", {"malzeme_adi": "x"}),
    ("PUT", "/metraj/{id}/satir/{sid}", {"miktar": 9}),
    ("DELETE", "/metraj/{id}/satir/{sid}", None),
    ("POST", "/metraj/{id}/satir/{sid}/duplicate", None),
    ("PUT", "/metraj/{id}/bulk-update", []),
])
def test_yazma_uclari_410(admin, eski_cetvel, method, yol, govde):
    sid = _db.metraj_cetvelleri.find_one({"id": eski_cetvel})["satirlar"][0]["id"]
    r = admin.request(method, API + yol.format(id=eski_cetvel, sid=sid), json=govde, timeout=30)
    assert r.status_code == 410, f"{method} {yol}: {r.status_code} {r.text[:200]}"
    assert "taşındı" in r.json()["detail"]
    doc = _db.metraj_cetvelleri.find_one({"id": eski_cetvel})
    assert doc["baslik"] == "TEST eski cetvel" and len(doc["satirlar"]) == 1
