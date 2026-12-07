#!/usr/bin/env python3
"""Focused regression check for İskele Bileşeni trash metadata.

Creates one soft-deleted scaffold component containing only the real model fields
`bileşen_adi` and `malzeme_kodu`, then verifies the admin trash API returns
those values as `name` and `code`.
"""

from __future__ import annotations

import json
import os
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import requests
from dotenv import dotenv_values
from pymongo import MongoClient


APP_DIR = Path("/app")
REPORT_DIR = APP_DIR / "test_reports"
RESULT_PATH = REPORT_DIR / "iskele_trash_api_result.json"


def _env(path: Path) -> dict:
    return {k: v for k, v in dotenv_values(path).items() if v is not None}


def main() -> int:
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    frontend_env = _env(APP_DIR / "frontend" / ".env")
    backend_env = _env(APP_DIR / "backend" / ".env")
    base_url = frontend_env.get("REACT_APP_BACKEND_URL", "http://localhost:3000").rstrip("/")
    api = f"{base_url}/api"
    unique = int(time.time())
    test_id = f"qa-iskele-trash-{unique}-{uuid.uuid4().hex[:8]}"
    expected_name = f"QA İskele Metadata {unique}"
    expected_code = f"QA-ISK-META-{unique}"
    result = {
        "api_base": api,
        "test_id": test_id,
        "expected_name": expected_name,
        "expected_code": expected_code,
        "steps": [],
        "passed": False,
    }

    try:
        login = requests.post(
            f"{api}/auth/login",
            json={"email": os.environ["TEST_ADMIN_EMAIL"], "password": os.environ["TEST_ADMIN_PASSWORD"]},
            timeout=20,
        )
        result["steps"].append({"step": "admin_login", "status_code": login.status_code})
        login.raise_for_status()
        token = login.json()["access_token"]

        mongo_url = backend_env.get("MONGO_URL", "mongodb://localhost:27017")
        db_name = backend_env.get("DB_NAME", "test_database")
        client = MongoClient(mongo_url)
        db = client[db_name]
        now = datetime.now(timezone.utc).isoformat()
        doc = {
            "id": test_id,
            "bileşen_adi": expected_name,
            "malzeme_kodu": expected_code,
            # Intentionally omit legacy/wrong fields bilesen_adi and seri_no.
            "birim": "adet",
            "is_deleted": True,
            "deleted_at": now,
            "deleted_by": "qa-test",
            "deleted_by_username": "qa-test",
            "created_at": now,
        }
        db.iskele_bilesenleri.insert_one(doc)
        result["steps"].append({"step": "seed_soft_deleted_iskele", "id": test_id})

        headers = {"Authorization": f"Bearer {token}"}
        trash = requests.get(f"{api}/admin/trash", params={"item_type": "iskele"}, headers=headers, timeout=20)
        result["steps"].append({"step": "get_iskele_trash", "status_code": trash.status_code})
        trash.raise_for_status()
        payload = trash.json()
        item = next((it for it in payload.get("items", []) if it.get("id") == test_id), None)
        result["returned_item"] = item
        assertions = {
            "item_found": item is not None,
            "name_matches": bool(item and item.get("name") == expected_name),
            "code_matches": bool(item and item.get("code") == expected_code),
            "name_not_untitled": bool(item and item.get("name") != "(başlıksız)"),
            "code_not_empty": bool(item and item.get("code")),
        }
        result["assertions"] = assertions
        result["passed"] = all(assertions.values())
    except Exception as exc:  # noqa: BLE001 - test script records exact failure
        result["error"] = repr(exc)
    finally:
        RESULT_PATH.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(result, ensure_ascii=False, indent=2))

    return 0 if result.get("passed") else 1


if __name__ == "__main__":
    sys.exit(main())