"""
Ekstralar — paylaşılabilir anonim linkler ve giriş ekranı ayarı.

Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir. Geçici admin kullanıcısı oluşturulur
(gerçek admin oturumunu düşürmemek için TEST_ADMIN_* kullanılmaz).
"""
from __future__ import annotations

import os
import secrets
import sys
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _helpers import _pwd  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
E = f"{API}/ekstralar"
RUN = uuid.uuid4().hex[:8]
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def _kullanici(anahtar, rol):
    email = f"test-ekstra-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({"id": uid, "username": f"ekstra-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
                          "role": rol, "firma_adi": f"TEST_EKSTRA_{RUN}", "email_verified": True, "is_approved": True,
                          "permissions": {}, "created_at": _now()})
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return uid, s


@pytest.fixture(scope="module")
def env():
    eski_ayar = _db.ekstra_ayarlari.find_one({"id": "giris_ekrani"})
    eski_linkler = [p["id"] for p in _db.ekstra_paylasimlar.find({"aktif": True})]
    adm_id, adm = _kullanici("adm", "admin")
    ins_id, ins = _kullanici("ins", "inspector")
    sahip = f"ekstra-adm-{RUN}"
    _db.vocabulary.insert_many([{"id": str(uuid.uuid4()), "user_id": sahip, "word": w, "meaning": m, "sentence": "",
                                 "word_type": "noun", "added_date": _now(), "review_count": 0}
                                for w, m in [("apple", "elma"), ("house", "ev"), ("water", "su"), ("book", "kitap"),
                                             ("chair", "sandalye"), ("window", "pencere")]])
    yield {"adm": adm, "ins": ins, "anon": requests.Session(), "sahip": sahip}
    _db.vocabulary.delete_many({"user_id": sahip})
    _db.ekstra_paylasimlar.delete_many({"olusturan": adm_id})
    _db.ekstra_paylasimlar.update_many({"id": {"$in": eski_linkler}}, {"$set": {"aktif": True}, "$unset": {"iptal_tarihi": ""}})
    if eski_ayar:
        _db.ekstra_ayarlari.replace_one({"id": "giris_ekrani"}, eski_ayar)
    else:
        _db.ekstra_ayarlari.delete_one({"id": "giris_ekrani"})
    _db.users.delete_many({"id": {"$in": [adm_id, ins_id]}})
    _db.user_sessions.delete_many({"user_id": {"$in": [adm_id, ins_id]}})


def test_yonetim_yalniz_admin(env):
    for s, kod in ((env["anon"], 401), (env["ins"], 403)):
        assert s.get(f"{E}/paylasimlar").status_code == kod
        assert s.post(f"{E}/paylasimlar", json={"uygulama": "zeka"}).status_code == kod
        assert s.delete(f"{E}/paylasimlar/zeka").status_code == kod
        assert s.put(f"{E}/giris-ekrani", json={"uygulamalar": ["zeka"]}).status_code == kod
    assert env["adm"].post(f"{E}/paylasimlar", json={"uygulama": "yok"}).status_code == 422
    dun = (date.today() - timedelta(days=2)).isoformat()
    assert env["adm"].post(f"{E}/paylasimlar", json={"uygulama": "zeka", "son_kullanma": dun}).status_code == 422


def test_link_olustur_yenile_iptal(env):
    adm, anon = env["adm"], env["anon"]
    l1 = _ok(adm.post(f"{E}/paylasimlar", json={"uygulama": "zeka"}), "link")
    assert len(l1["token"]) >= 30 and l1["gecerli"]
    e = _ok(anon.get(f"{E}/public/erisim", params={"token": l1["token"]}), "erişim")
    assert e == {"uygulama": "zeka", "ad": "Zeka oyunu", "kaynak": "link"}
    # yenileme: eski link çalışmaz
    l2 = _ok(adm.post(f"{E}/paylasimlar", json={"uygulama": "zeka"}), "yenile")
    assert anon.get(f"{E}/public/erisim", params={"token": l1["token"]}).status_code == 404
    assert anon.get(f"{E}/public/erisim", params={"token": l2["token"]}).status_code == 200
    liste = _ok(adm.get(f"{E}/paylasimlar"), "liste")
    zeka = next(u for u in liste["uygulamalar"] if u["kod"] == "zeka")
    assert zeka["link"]["token"] == l2["token"]
    # iptal
    _ok(adm.delete(f"{E}/paylasimlar/zeka"), "iptal")
    assert anon.get(f"{E}/public/erisim", params={"token": l2["token"]}).status_code == 404
    # süresi dolmuş link
    l3 = _ok(adm.post(f"{E}/paylasimlar", json={"uygulama": "bir_islem", "son_kullanma": date.today().isoformat()}), "l3")
    assert anon.get(f"{E}/public/erisim", params={"token": l3["token"]}).status_code == 200
    _db.ekstra_paylasimlar.update_one({"token": l3["token"]}, {"$set": {"son_kullanma": "2020-01-01"}})
    assert anon.get(f"{E}/public/erisim", params={"token": l3["token"]}).status_code == 404
    assert anon.get(f"{E}/public/erisim", params={"token": "uydurma"}).status_code == 404
    assert anon.get(f"{E}/public/erisim").status_code == 404


def test_kelime_salt_okunur(env):
    adm, anon = env["adm"], env["anon"]
    l = _ok(adm.post(f"{E}/paylasimlar", json={"uygulama": "kelime"}), "kelime link")
    p = {"token": l["token"]}
    assert _ok(anon.get(f"{E}/public/erisim", params=p), "erişim")["kelime_sayisi"] == 6
    kel = _ok(anon.get(f"{E}/public/kelime/kelimeler", params=p), "kelimeler")
    assert [k["word"] for k in kel][:2] == ["apple", "book"] and "user_id" not in kel[0] and "review_count" not in kel[0]
    assert _ok(anon.get(f"{E}/public/kelime/arama", params={**p, "q": "aple"}), "arama")["suggestions"][0]["word"] == "apple"
    quiz = _ok(anon.get(f"{E}/public/kelime/quiz", params=p), "quiz")
    assert len(quiz) == 5 and all("correct_answer" not in q for q in quiz)
    kelime = {k["id"]: k["word"] for k in kel}
    cevap = [{"word_id": quiz[0]["word_id"], "answer": kelime[quiz[0]["word_id"]].upper()},
             {"word_id": quiz[1]["word_id"], "answer": "yanlış"}]
    s = _ok(anon.post(f"{E}/public/kelime/quiz/kontrol", params=p, json={"answers": cevap}), "kontrol")
    assert s["score"] == 1 and s["total"] == 2
    # sahibin istatistiklerine yazılmaz
    assert _db.vocabulary.count_documents({"user_id": env["sahip"], "review_count": {"$gt": 0}}) == 0
    pr = _ok(anon.post(f"{E}/public/kelime/pratik", params=p, json={"sentence": "I like apples."}), "pratik")
    assert len(pr["target_words"]) == 3 and pr["feedback"]
    # başka uygulamanın linkiyle kelime verisi alınamaz
    z = _ok(adm.post(f"{E}/paylasimlar", json={"uygulama": "zeka"}), "zeka")
    assert anon.get(f"{E}/public/kelime/kelimeler", params={"token": z["token"]}).status_code == 404
    # ziyaretçinin yazma ucu yok; mevcut vocabulary uçları giriş ister
    assert anon.post(f"{API}/vocabulary", json={"word": "x", "meaning": "y"}).status_code == 401
    _ok(adm.delete(f"{E}/paylasimlar/kelime"), "iptal")
    assert anon.get(f"{E}/public/kelime/quiz", params=p).status_code == 404


def test_giris_ekrani(env):
    adm, anon = env["adm"], env["anon"]
    _ok(adm.put(f"{E}/giris-ekrani", json={"uygulamalar": []}), "boş")
    assert _ok(anon.get(f"{E}/public/giris-ekrani"), "liste")["uygulamalar"] == []
    assert anon.get(f"{E}/public/erisim", params={"uygulama": "cekilis"}).status_code == 404
    assert adm.put(f"{E}/giris-ekrani", json={"uygulamalar": ["yok"]}).status_code == 422
    _ok(adm.put(f"{E}/giris-ekrani", json={"uygulamalar": ["kelime", "cekilis"]}), "kaydet")
    assert _ok(anon.get(f"{E}/public/giris-ekrani"), "liste2")["uygulamalar"] == [
        {"kod": "cekilis", "ad": "Çekiliş"}, {"kod": "kelime", "ad": "İngilizce kelime"}]
    assert _ok(anon.get(f"{E}/public/erisim", params={"uygulama": "cekilis"}), "giriş erişim")["kaynak"] == "giris"
    assert anon.get(f"{E}/public/erisim", params={"uygulama": "zeka"}).status_code == 404
    assert len(_ok(anon.get(f"{E}/public/kelime/quiz", params={"uygulama": "kelime"}), "quiz")) == 5
