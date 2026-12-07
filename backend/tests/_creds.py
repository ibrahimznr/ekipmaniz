"""
Test kimlik bilgileri — yalnızca ortam değişkenlerinden okunur (backend/.env.test).
Bu dosyaya veya test dosyalarına gerçek e-posta/şifre YAZMAYIN.
"""
import os
import secrets

# Var olan admin hesabı (zorunlu; conftest.py kontrol eder)
TEST_ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "")
TEST_ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "")

# Var olan, firmaya atanmış non-admin (inspector) hesabı (opsiyonel; yoksa ilgili testler skip olur)
TEST_INSPECTOR_EMAIL = os.environ.get("TEST_INSPECTOR_EMAIL", "inspector-not-configured@example.com")
TEST_INSPECTOR_PASSWORD = os.environ.get("TEST_INSPECTOR_PASSWORD", "")

# Testlerin çalışma anında oluşturduğu geçici kullanıcıların şifresi; verilmezse her koşuda rastgele üretilir.
TEST_NEW_USER_PASSWORD = os.environ.get("TEST_NEW_USER_PASSWORD") or ("T1-" + secrets.token_urlsafe(12))

# SMTP testleri
TEST_SMTP_USER = os.environ.get("TEST_SMTP_USER", "smtp-test@example.com")
TEST_MAIL_RECIPIENT = os.environ.get("TEST_MAIL_RECIPIENT", "mail-test@example.com")
