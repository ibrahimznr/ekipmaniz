"""
pytest ortak yapılandırması.

Test modülleri import edilmeden önce ortam değişkenlerini yükler:
  1) backend/.env       (MONGO_URL, DB_NAME, ...)
  2) backend/.env.test  (TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, ... — git'e girmez)
Mevcut ortam değişkenleri her zaman önceliklidir.
"""
import os
from pathlib import Path

import pytest
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BACKEND_DIR / ".env.test", override=False)
load_dotenv(BACKEND_DIR / ".env", override=False)

# Testler varsayılan olarak yerel backend'e gider (asla uzak bir ortama değil).
os.environ.setdefault("REACT_APP_BACKEND_URL", "http://localhost:8001")

REQUIRED = ["TEST_ADMIN_EMAIL", "TEST_ADMIN_PASSWORD", "MONGO_URL", "DB_NAME"]


def pytest_configure(config):
    missing = [k for k in REQUIRED if not os.environ.get(k)]
    if missing:
        pytest.exit(
            "Eksik test ortam değişkenleri: " + ", ".join(missing)
            + ". backend/.env.test dosyasını .env.example'daki TEST_* alanlarına göre doldurun.",
            returncode=4,
        )
