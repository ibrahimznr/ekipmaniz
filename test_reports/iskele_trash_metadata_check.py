#!/usr/bin/env python3
"""Focused regression check for İskele Bileşeni Trash metadata fields."""
import os
import json, time, requests
from pathlib import Path

BASE = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001") + "/api"
OUT = Path("/app/test_reports/iskele_trash_metadata_check_result.json")

def req(method, path, token=None, **kwargs):
    headers = kwargs.pop("headers", {})
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return requests.request(method, f"{BASE}{path}", headers=headers, timeout=20, **kwargs)

token = req("POST", "/auth/login", json={"email": os.environ["TEST_ADMIN_EMAIL"], "password": os.environ["TEST_ADMIN_PASSWORD"]}).json()["access_token"]
projects = req("GET", "/projeler", token=token).json()
p = projects[0]
run = int(time.time())
expected_name = f"QA İskele Metadata {run}"
expected_code = f"QA-ISK-META-{run}"
payload = {
    "proje_id": p["id"],
    "bileşen_adi": expected_name,
    "malzeme_kodu": expected_code,
    "bileşen_adedi": 1,
    "firma_adi": p.get("firma_adi") or "Trash Test Firma",
    "gecerlilik_tarihi": "2099-12-31",
    "uygunluk": "Uygun",
    "aciklama": "Trash metadata verification",
    "gorseller": [],
}
created = req("POST", "/iskele-bilesenleri", token=token, json=payload).json()
req("DELETE", f"/iskele-bilesenleri/{created['id']}", token=token)
trash = req("GET", "/admin/trash", token=token).json()
item = next(i for i in trash["items"] if i["item_type"] == "iskele" and i["id"] == created["id"])
issue_confirmed = item.get("name") != expected_name or item.get("code") != expected_code
result = {
    "expected_name": expected_name,
    "expected_code": expected_code,
    "actual_trash_item": item,
    "issue_confirmed": issue_confirmed,
    "verdict": "metadata_bug_present" if issue_confirmed else "metadata_ok",
}
OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2))
print(json.dumps(result, ensure_ascii=False, indent=2))