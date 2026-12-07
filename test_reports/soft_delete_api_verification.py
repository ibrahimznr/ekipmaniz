#!/usr/bin/env python3
"""
Focused API verification for Soft Delete + Trash module.
Creates isolated test records, verifies soft-delete/list/restore/permanent-delete/auth/dashboard behavior,
and leaves a small amount of test trash + one active report for UI automation.
"""
import json
import os
import sys
import time
import uuid
from pathlib import Path

import requests


ROOT = Path("/app")
FRONTEND_ENV = ROOT / "frontend" / ".env"
OUT = ROOT / "test_reports" / "soft_delete_api_verification_result.json"
UI_SEED = ROOT / "test_reports" / "soft_delete_ui_seed.json"


def read_backend_url() -> str:
    env_url = os.environ.get("REACT_APP_BACKEND_URL")
    if env_url:
        return env_url.rstrip("/")
    for line in FRONTEND_ENV.read_text().splitlines():
        if line.startswith("REACT_APP_BACKEND_URL="):
            return line.split("=", 1)[1].strip().rstrip("/")
    raise RuntimeError("REACT_APP_BACKEND_URL not found")


BASE = f"{read_backend_url()}/api"
ADMIN_EMAIL = os.environ["TEST_ADMIN_EMAIL"]
ADMIN_PASSWORD = os.environ["TEST_ADMIN_PASSWORD"]
TEST_PASSWORD = os.environ.get("TEST_NEW_USER_PASSWORD", "")
RUN = int(time.time())

results = {"base": BASE, "checks": [], "created": {}, "left_for_ui": {}}


def record(name, ok, detail=None):
    results["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
    icon = "PASS" if ok else "FAIL"
    print(f"{icon}: {name} {('- ' + str(detail)) if detail else ''}")
    if not ok:
        raise AssertionError(f"{name}: {detail}")


def req(method, path, token=None, expected=None, **kwargs):
    headers = kwargs.pop("headers", {})
    if token:
        headers["Authorization"] = f"Bearer {token}"
    url = f"{BASE}{path}"
    r = requests.request(method, url, headers=headers, timeout=20, **kwargs)
    if expected is not None and r.status_code != expected:
        raise AssertionError(f"{method} {path} expected {expected}, got {r.status_code}: {r.text[:500]}")
    return r


def login(email, password):
    r = req("POST", "/auth/login", json={"email": email, "password": password}, expected=200)
    data = r.json()
    return data["access_token"], data["user"]


def ensure_user(admin_token, role):
    email = f"trash-{role}-{RUN}@example.com"
    username = f"trash_{role}_{RUN}"
    payload = {"username": username, "email": email, "password": TEST_PASSWORD, "password_confirm": TEST_PASSWORD, "role": role}
    r = req("POST", "/users", token=admin_token, json=payload)
    if r.status_code not in (200, 400):
        raise AssertionError(f"create user {role} failed: {r.status_code} {r.text[:300]}")
    token, user = login(email, TEST_PASSWORD)
    results["created"][f"{role}_user"] = user.get("id")
    return token


def ensure_project(admin_token):
    r = req("GET", "/projeler", token=admin_token, expected=200)
    projects = r.json()
    if projects:
        return projects[0]
    payload = {
        "proje_adi": f"Trash Test Project {RUN}",
        "firma_adi": "Trash Test Firma",
        "proje_kodu": f"TRASH-{RUN}",
        "lokasyon": "İstanbul",
        "durum": "Aktif",
        "aciklama": "Soft delete QA seed",
    }
    r = req("POST", "/projeler", token=admin_token, json=payload, expected=200)
    p = r.json()
    results["created"]["project"] = p.get("id")
    return p


def create_report(admin_token, project, label):
    payload = {
        "proje_id": project["id"],
        "sehir": "İstanbul",
        "ekipman_adi": f"{label} Ekipman {RUN}",
        "kategori": "Kaldırma Ekipmanı",
        "alt_kategori": "Vinç",
        "firma": project.get("firma_adi") or "Trash Test Firma",
        "lokasyon": "QA Alanı",
        "marka_model": "QA Model",
        "seri_no": f"QA-SERI-{label}-{RUN}",
        "periyot": "12 Aylık",
        "gecerlilik_tarihi": "2099-12-31",
        "aciklama": "Soft delete verification report",
        "uygunluk": "Uygun",
    }
    r = req("POST", "/raporlar", token=admin_token, json=payload, expected=200)
    return r.json()


def create_machine(admin_token, project):
    payload = {
        "proje_id": project["id"],
        "proje_adi": project.get("proje_adi") or "Trash Project",
        "makine_turu": f"QA Makine {RUN}",
        "firma": project.get("firma_adi") or "Trash Test Firma",
        "plaka_seri_no": f"QA-PLAKA-{RUN}",
        "durum": "Aktif",
        "aciklama": "Soft delete verification machine",
    }
    return req("POST", "/makineler", token=admin_token, json=payload, expected=200).json()


def create_iskele(admin_token, project):
    payload = {
        "proje_id": project["id"],
        "bileşen_adi": f"QA İskele Bileşeni {RUN}",
        "malzeme_kodu": f"QA-ISK-{RUN}",
        "bileşen_adedi": 3,
        "firma_adi": project.get("firma_adi") or "Trash Test Firma",
        "gecerlilik_tarihi": "2099-12-31",
        "uygunluk": "Uygun",
        "aciklama": "Soft delete verification scaffold component",
        "gorseller": [],
    }
    return req("POST", "/iskele-bilesenleri", token=admin_token, json=payload, expected=200).json()


def create_cephe(admin_token, project):
    payload = {
        "proje_id": project["id"],
        "proje_adi": project.get("proje_adi") or "Trash Project",
        "proje_muhendisi": "QA Engineer",
        "statik_raporu": True,
        "kurulum_projesi": True,
        "lokasyon": f"QA Cephe Lokasyon {RUN}",
        "blok_yapi_adi": f"QA Blok {RUN}",
        "yapi_yonu": "Kuzey",
        "gecerlilik_tarihi": "2099-12-31",
        "aciklama": "Soft delete verification facade scaffold",
        "durum": "Aktif",
    }
    return req("POST", "/cephe-iskeleleri", token=admin_token, json=payload, expected=200).json()


def create_message(admin_token):
    email = f"trash-message-{RUN}@example.com"
    payload = {"ad_soyad": f"QA Mesaj {RUN}", "email": email, "mesaj": "Soft delete visitor message seed"}
    req("POST", "/public/mesaj", json=payload, expected=201)
    msgs = req("GET", "/admin/mesajlar", token=admin_token, expected=200).json()
    match = next((m for m in msgs if m.get("email") == email), None)
    if not match:
        raise AssertionError("created visitor message not found in admin list")
    return match


def list_contains(token, path, item_id):
    arr = req("GET", path, token=token, expected=200).json()
    return any(x.get("id") == item_id for x in arr)


def trash_items(admin_token):
    data = req("GET", "/admin/trash", token=admin_token, expected=200).json()
    record("GET /admin/trash shape has count/items/auto_purge_days", all(k in data for k in ["count", "items", "auto_purge_days"]), data.keys())
    return data


def main():
    admin_token, admin_user = login(ADMIN_EMAIL, ADMIN_PASSWORD)
    record("admin login succeeds", admin_user.get("role") == "admin", admin_user)
    viewer_token = ensure_user(admin_token, "viewer")
    inspector_token = ensure_user(admin_token, "inspector")

    # Re-login admin after creating/logging in other users (only same-account logins invalidate sessions).
    admin_token, _ = login(ADMIN_EMAIL, ADMIN_PASSWORD)
    project = ensure_project(admin_token)

    for role, tok in [("viewer", viewer_token), ("inspector", inspector_token)]:
        r1 = req("GET", "/admin/trash", token=tok)
        r2 = req("GET", "/admin/trash/count", token=tok)
        record(f"{role} cannot access trash list/count", r1.status_code == 403 and r2.status_code == 403, f"list={r1.status_code}, count={r2.status_code}")

    initial = trash_items(admin_token)
    count_data = req("GET", "/admin/trash/count", token=admin_token, expected=200).json()
    record("GET /admin/trash/count returns total/by_type", "total" in count_data and "by_type" in count_data, count_data)

    # Dashboard exclusion proof for report soft-delete.
    stats0 = req("GET", "/dashboard/stats", token=admin_token, expected=200).json()
    report = create_report(admin_token, project, "API")
    results["created"]["api_report"] = report["id"]
    stats1 = req("GET", "/dashboard/stats", token=admin_token, expected=200).json()
    record("dashboard count increments for active report", stats1.get("total_raporlar") == stats0.get("total_raporlar") + 1, {"before": stats0.get("total_raporlar"), "after_create": stats1.get("total_raporlar")})

    machine = create_machine(admin_token, project)
    iskele = create_iskele(admin_token, project)
    cephe = create_cephe(admin_token, project)
    mesaj = create_message(admin_token)
    created = {
        "rapor": (report, "/raporlar", "/raporlar/{id}"),
        "makine": (machine, "/makineler", "/makineler/{id}"),
        "iskele": (iskele, "/iskele-bilesenleri", "/iskele-bilesenleri/{id}"),
        "cephe": (cephe, "/cephe-iskeleleri", "/cephe-iskeleleri/{id}"),
        "mesaj": (mesaj, "/admin/mesajlar", "/admin/mesajlar/{id}"),
    }
    results["created"].update({k: v[0]["id"] for k, v in created.items()})

    # Soft-delete all scoped types through their real DELETE endpoints.
    for item_type, (doc, list_path, delete_tpl) in created.items():
        r = req("DELETE", delete_tpl.format(id=doc["id"]), token=admin_token, expected=200)
        body = r.json()
        record(f"DELETE {item_type} returns soft_deleted", body.get("soft_deleted") is True, body)
        record(f"{item_type} no longer appears in active list", not list_contains(admin_token, list_path, doc["id"]), doc["id"])

    stats2 = req("GET", "/dashboard/stats", token=admin_token, expected=200).json()
    record("dashboard count drops back after report soft-delete", stats2.get("total_raporlar") == stats0.get("total_raporlar"), {"before": stats0.get("total_raporlar"), "after_delete": stats2.get("total_raporlar")})

    trash = trash_items(admin_token)
    by_key = {(it.get("item_type"), it.get("id")): it for it in trash["items"]}
    for item_type, (doc, _, _) in created.items():
        it = by_key.get((item_type, doc["id"]))
        record(f"trash contains deleted {item_type}", it is not None, doc["id"])
        record(f"trash {item_type} has visible metadata", bool(it.get("type_label") and it.get("name") and it.get("deleted_at") and it.get("deleted_by_username") is not None), it)

    # Restore report, verify active list and trash removal.
    r = req("POST", f"/admin/trash/restore/rapor/{report['id']}", token=admin_token, expected=200)
    record("restore report returns success message", "geri yüklendi" in (r.json().get("message") or ""), r.json())
    record("restored report appears again in /raporlar", list_contains(admin_token, "/raporlar", report["id"]), report["id"])
    trash_after_restore = trash_items(admin_token)
    record("restored report is removed from trash", not any(it.get("item_type") == "rapor" and it.get("id") == report["id"] for it in trash_after_restore["items"]), report["id"])

    # Permanent delete one soft-deleted item, verify it is gone from trash and active endpoint remains 404.
    r = req("DELETE", f"/admin/trash/permanent/makine/{machine['id']}", token=admin_token, expected=200)
    record("permanent delete soft-deleted machine succeeds", "kalıcı" in (r.json().get("message") or ""), r.json())
    trash_after_perm = trash_items(admin_token)
    record("permanently deleted machine removed from trash", not any(it.get("item_type") == "makine" and it.get("id") == machine["id"] for it in trash_after_perm["items"]), machine["id"])
    record("permanently deleted machine GET returns 404", req("GET", f"/makineler/{machine['id']}", token=admin_token).status_code == 404, machine["id"])

    # Leave active report for browser delete/restore flow and a few trash entries for UI permanent/empty flow.
    ui_report = create_report(admin_token, project, "UI")
    results["left_for_ui"] = {
        "active_report_id": ui_report["id"],
        "active_report_no": ui_report.get("rapor_no"),
        "active_report_name": ui_report.get("ekipman_adi"),
        "existing_trash_ids": [iskele["id"], cephe["id"], mesaj["id"]],
        "run": RUN,
    }

    OUT.write_text(json.dumps(results, ensure_ascii=False, indent=2, default=str))
    UI_SEED.write_text(json.dumps(results["left_for_ui"], ensure_ascii=False, indent=2, default=str))
    print(f"Wrote {OUT} and {UI_SEED}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        results["error"] = str(e)
        OUT.write_text(json.dumps(results, ensure_ascii=False, indent=2, default=str))
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)