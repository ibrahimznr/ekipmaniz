"""
SMTP e-posta gönderim servisi (stdlib smtplib + email).
.env üzerinden SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAILS_FROM_NAME
okunur. Async çağrılar için asyncio.to_thread ile sarılır.
"""
import os
import ssl
import smtplib
import asyncio
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
from html import escape


class MailNotConfiguredError(RuntimeError):
    pass


def _cfg():
    host = (os.environ.get("SMTP_HOST") or "").strip()
    port_raw = (os.environ.get("SMTP_PORT") or "587").strip()
    user = (os.environ.get("SMTP_USER") or "").strip()
    password = os.environ.get("SMTP_PASSWORD") or ""
    from_name = (os.environ.get("EMAILS_FROM_NAME") or user or "Ekipmanİz").strip()
    use_tls = (os.environ.get("SMTP_USE_TLS") or "true").lower() in ("1", "true", "yes")
    if not host or not user or not password:
        raise MailNotConfiguredError(
            "SMTP yapılandırılmamış. .env içindeki SMTP_HOST/SMTP_USER/SMTP_PASSWORD alanlarını doldurun."
        )
    try:
        port = int(port_raw)
    except ValueError:
        port = 587
    return host, port, user, password, from_name, use_tls


def _send_sync(to_email: str, to_name: str, subject: str, html_body: str, text_body: str) -> None:
    host, port, user, password, from_name, use_tls = _cfg()

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = formataddr((from_name, user))
    msg["To"] = formataddr((to_name or "", to_email))
    msg["Reply-To"] = user

    msg.attach(MIMEText(text_body, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    context = ssl.create_default_context()
    if port == 465:
        with smtplib.SMTP_SSL(host, port, context=context, timeout=30) as smtp:
            smtp.login(user, password)
            smtp.sendmail(user, [to_email], msg.as_string())
    else:
        with smtplib.SMTP(host, port, timeout=30) as smtp:
            smtp.ehlo()
            if use_tls:
                smtp.starttls(context=context)
                smtp.ehlo()
            smtp.login(user, password)
            smtp.sendmail(user, [to_email], msg.as_string())


async def send_test_email(to_email: str, to_name: str = "") -> None:
    """SMTP bağlantısını doğrulamak için basit bir test e-postası gönderir."""
    subject = "Ekipmanİz — SMTP Bağlantı Testi"
    from html import escape
    safe_name = escape(to_name or to_email)
    html_body = f"""<!doctype html>
<html lang="tr"><body style="margin:0;padding:24px;background:#f1f5f9;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,0.08);">
    <div style="background:linear-gradient(135deg,#0e7490,#059669);padding:22px 26px;color:#fff;">
      <div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;opacity:0.85;">Ekipmanİz Sistem</div>
      <div style="font-size:20px;font-weight:700;margin-top:4px;">SMTP Bağlantı Testi</div>
    </div>
    <div style="padding:22px 26px;line-height:1.6;">
      <p>Merhaba <strong>{safe_name}</strong>,</p>
      <p>Bu e-posta Ekipmanİz uygulamasının SMTP altyapısının doğru çalıştığını doğrulamak için gönderilmiştir. Bu iletiyi aldıysanız kurumsal Titan Email entegrasyonunuz sorunsuz çalışıyor.</p>
      <p style="margin-top:16px;color:#64748b;font-size:13px;">Herhangi bir işlem yapmanız gerekmiyor.</p>
    </div>
    <div style="background:#f8fafc;padding:12px 26px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;text-align:center;">
      Bu e-posta ekipmaniz.com üzerinden gönderilmiştir.
    </div>
  </div>
</body></html>"""
    text_body = (
        f"Merhaba {to_name or to_email},\n\n"
        "Bu e-posta Ekipmanİz uygulamasının SMTP altyapısının çalıştığını doğrulamak için gönderilmiştir.\n"
        "Herhangi bir işlem yapmanız gerekmiyor."
    )
    await asyncio.to_thread(_send_sync, to_email, to_name, subject, html_body, text_body)


async def send_reply_email(
    to_email: str,
    to_name: str,
    reply_text: str,
    original_message: str,
    subject_prefix: str = "Ekipmanİz İletişim",
) -> None:
    """
    Ziyaretçiye yanıt e-postası gönderir. HTML + plain text çoklu-parça.
    Kongurasyon eksikse MailNotConfiguredError fırlatır.
    """
    subject = f"{subject_prefix} — Yanıtınız hakkında"

    safe_name = escape(to_name or "Değerli Ziyaretçimiz")
    safe_reply = escape(reply_text).replace("\n", "<br>")
    safe_orig = escape(original_message).replace("\n", "<br>")

    html_body = f"""<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>Ekipmanİz</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:24px auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,0.08);">
    <div style="background:linear-gradient(135deg,#0e7490 0%,#0891b2 55%,#059669 100%);padding:24px 28px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;opacity:0.85;">Ekipmanİz Destek</div>
      <div style="font-size:22px;font-weight:700;margin-top:6px;">Merhaba {safe_name},</div>
    </div>
    <div style="padding:24px 28px;">
      <p style="margin:0 0 16px 0;line-height:1.6;">İletmiş olduğunuz mesaj için teşekkür ederiz. Aşağıda yanıtımızı bulabilirsiniz:</p>
      <div style="border-left:4px solid #0e7490;background:#f0fdfa;padding:14px 18px;border-radius:6px;line-height:1.6;color:#0f172a;">
        {safe_reply}
      </div>
      <p style="margin:22px 0 6px 0;font-size:13px;color:#64748b;">Sizin ilettiğiniz mesaj:</p>
      <div style="border-left:3px solid #cbd5e1;background:#f8fafc;padding:10px 14px;border-radius:6px;color:#475569;font-size:13px;line-height:1.5;">
        {safe_orig}
      </div>
      <p style="margin:22px 0 4px 0;line-height:1.6;">İyi çalışmalar dileriz.</p>
      <p style="margin:0;font-weight:600;">İbrahim Öznur</p>
      <p style="margin:0;color:#64748b;font-size:13px;">Ekipmanİz — Ekipmanın Dijital İzi</p>
    </div>
    <div style="background:#f8fafc;padding:14px 28px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;text-align:center;">
      Bu e-posta ekipmaniz.com üzerinden gönderilmiştir.
    </div>
  </div>
</body></html>"""

    text_body = (
        f"Merhaba {to_name or 'Değerli Ziyaretçimiz'},\n\n"
        f"İletmiş olduğunuz mesaj için teşekkür ederiz. Yanıtımız:\n\n"
        f"{reply_text}\n\n"
        f"— Sizin mesajınız —\n{original_message}\n\n"
        f"İyi çalışmalar dileriz.\n"
        f"İbrahim Öznur\nEkipmanİz — Ekipmanın Dijital İzi"
    )

    await asyncio.to_thread(_send_sync, to_email, to_name, subject, html_body, text_body)


def is_configured() -> bool:
    try:
        _cfg()
        return True
    except MailNotConfiguredError:
        return False


async def send_mail(to_email: str, to_name: str, subject: str, html_body: str, text_body: str) -> None:
    """Genel amaçlı gönderim (KVKK başvuru doğrulaması/yanıtı vb.). Yapılandırma yoksa MailNotConfiguredError."""
    await asyncio.to_thread(_send_sync, to_email, to_name, subject, html_body, text_body)
