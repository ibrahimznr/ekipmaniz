# Playwright body executed by mcp_browser_automation for focused Soft Delete + Trash UI verification.
# It assumes `page` is provided by the harness.

import os
import re

ACTIVE_REPORT_ID = "e9d0ee90-cb62-4935-bef1-af53646ec6a3"
ACTIVE_REPORT_NO = "PK2026-IST004"
ACTIVE_REPORT_NAME = "UI Ekipman 1785922891"
PERM_DELETE_ISKELE_ID = "30fbc0cb-d387-4d02-9c48-134d43740b6d"

try:
    await page.set_viewport_size({"width": 1920, "height": 1080})
    print("STEP desktop viewport set")

    await page.goto("https://bio-nexus-2.preview.emergentagent.com/login", wait_until="domcontentloaded")
    await page.locator('[data-testid="email-input"]').fill(os.environ["TEST_ADMIN_EMAIL"])
    await page.locator('[data-testid="password-input"]').fill(os.environ["TEST_ADMIN_PASSWORD"])
    await page.locator('[data-testid="login-button"]').click()
    await page.wait_for_url(re.compile(r".*/(?!login).*"), timeout=15000)
    print("PASS login succeeded")

    trash_nav = page.get_by_text("Geri Dönüşüm Kutusu", exact=True).first
    await page.get_by_text("Geri Dönüşüm Kutusu", exact=True).first.click()
    await page.wait_for_url(re.compile(r".*/admin/trash"), timeout=10000)
    await page.locator('[data-testid="trash-page"]').wait_for(state="visible", timeout=10000)
    print("PASS sidebar trash link visible and navigates to /admin/trash")

    await page.goto("https://bio-nexus-2.preview.emergentagent.com/raporlar", wait_until="domcontentloaded")
    await page.locator('[data-testid="search-input"]').fill(ACTIVE_REPORT_NO)
    await page.locator('[data-testid="search-button"]').click()
    await page.locator(f'[data-testid="report-card-{ACTIVE_REPORT_ID}"]').wait_for(state="visible", timeout=15000)
    print("PASS seeded report visible in Reports list before delete")

    await page.locator(f'[data-testid="delete-report-{ACTIVE_REPORT_ID}"]').click()
    await page.locator('[data-testid="confirm-delete-button"]').click()
    await page.locator(f'[data-testid="report-card-{ACTIVE_REPORT_ID}"]').wait_for(state="detached", timeout=15000)
    print("PASS report delete removes report from Reports list")

    await page.get_by_text("Geri Dönüşüm Kutusu", exact=True).first.click()
    await page.wait_for_url(re.compile(r".*/admin/trash"), timeout=10000)
    row = page.locator(f'[data-testid="trash-row-rapor-{ACTIVE_REPORT_ID}"]')
    await row.wait_for(state="visible", timeout=15000)
    row_text = await row.inner_text()
    if not (ACTIVE_REPORT_NAME in row_text and ACTIVE_REPORT_NO in row_text and "Rapor" in row_text and "admin" in row_text and "gün" in row_text):
        raise Exception(f"Trash row metadata missing: {row_text}")
    print(f"PASS deleted report appears in Trash with type/name/code/deleter/date/remaining badge: {row_text}")

    await page.locator(f'[data-testid="restore-rapor-{ACTIVE_REPORT_ID}"]').click()
    await row.wait_for(state="detached", timeout=15000)
    restore_toast = page.get_by_text(re.compile("geri yüklendi", re.I)).first
    await restore_toast.wait_for(state="visible", timeout=8000)
    print("PASS restore removes item from trash and shows toast")

    await page.goto("https://bio-nexus-2.preview.emergentagent.com/raporlar", wait_until="domcontentloaded")
    await page.locator('[data-testid="search-input"]').fill(ACTIVE_REPORT_NO)
    await page.locator('[data-testid="search-button"]').click()
    await page.locator(f'[data-testid="report-card-{ACTIVE_REPORT_ID}"]').wait_for(state="visible", timeout=15000)
    print("PASS restored report is visible again in Reports list")

    await page.goto("https://bio-nexus-2.preview.emergentagent.com/admin/trash", wait_until="domcontentloaded")
    perm_row = page.locator(f'[data-testid="trash-row-iskele-{PERM_DELETE_ISKELE_ID}"]')
    await perm_row.wait_for(state="visible", timeout=15000)
    await page.locator(f'[data-testid="permanent-delete-iskele-{PERM_DELETE_ISKELE_ID}"]').click()
    await page.locator('[data-testid="permanent-delete-dialog"]').wait_for(state="visible", timeout=8000)
    confirm_btn = page.locator('[data-testid="permanent-delete-confirm-btn"]')
    if not await confirm_btn.is_disabled():
        raise Exception("Permanent delete confirm button is not disabled before typing SİL")
    await page.locator('[data-testid="permanent-delete-confirm-input"]').fill("SİL")
    if await confirm_btn.is_disabled():
        raise Exception("Permanent delete confirm button stayed disabled after typing SİL")
    await confirm_btn.click()
    await perm_row.wait_for(state="detached", timeout=15000)
    await page.get_by_text(re.compile("kalıcı olarak silindi", re.I)).first.wait_for(state="visible", timeout=8000)
    print("PASS permanent delete double confirmation works and removes item")

    await page.locator('[data-testid="empty-trash-btn"]').click()
    await page.locator('[data-testid="empty-trash-dialog"]').wait_for(state="visible", timeout=8000)
    empty_confirm_btn = page.locator('[data-testid="empty-trash-confirm-btn"]')
    if not await empty_confirm_btn.is_disabled():
        raise Exception("Empty trash confirm button is not disabled before typing BOŞALT")
    await page.locator('[data-testid="empty-trash-confirm-input"]').fill("BOŞALT")
    if await empty_confirm_btn.is_disabled():
        raise Exception("Empty trash confirm button stayed disabled after typing BOŞALT")
    await empty_confirm_btn.click()
    await page.locator('[data-testid="trash-empty-state"]').wait_for(state="visible", timeout=20000)
    print("PASS empty trash double confirmation works and empty state appears")

    mobile_seed = await page.evaluate("""async () => {
        const token = localStorage.getItem('token');
        const headers = {'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json'};
        const projects = await (await fetch('/api/projeler', {headers})).json();
        const p = projects[0];
        const label = `Mobile Trash ${Date.now()}`;
        const payload = {
          proje_id: p.id, sehir: 'İstanbul', ekipman_adi: label, kategori: 'Kaldırma Ekipmanı',
          alt_kategori: 'Vinç', firma: p.firma_adi || 'Trash Test Firma', lokasyon: 'Mobile QA',
          seri_no: `MOB-${Date.now()}`, periyot: '12 Aylık', gecerlilik_tarihi: '2099-12-31', uygunluk: 'Uygun'
        };
        const created = await (await fetch('/api/raporlar', {method: 'POST', headers, body: JSON.stringify(payload)})).json();
        await fetch(`/api/raporlar/${created.id}`, {method: 'DELETE', headers});
        return {id: created.id, name: created.ekipman_adi, code: created.rapor_no};
    }""")
    await page.set_viewport_size({"width": 390, "height": 844})
    await page.goto("https://bio-nexus-2.preview.emergentagent.com/admin/trash", wait_until="domcontentloaded")
    m_card = page.locator(f'[data-testid="trash-card-rapor-{mobile_seed["id"]}"]')
    await m_card.wait_for(state="visible", timeout=15000)
    card_text = await m_card.inner_text()
    if not (mobile_seed["name"] in card_text and mobile_seed["code"] in card_text and "Geri Yükle" in card_text):
        raise Exception(f"Mobile trash card missing expected content/actions: {card_text}")
    await page.locator(f'[data-testid="m-restore-rapor-{mobile_seed["id"]}"]').wait_for(state="visible", timeout=5000)
    await page.locator(f'[data-testid="m-permanent-delete-rapor-{mobile_seed["id"]}"]').wait_for(state="visible", timeout=5000)
    print(f"PASS mobile Trash card renders correctly with accessible actions: {card_text}")

    error_text = await page.evaluate("""() => {
      const errorElements = Array.from(document.querySelectorAll('.error, [class*="error"], [id*="error"]'));
      return errorElements.map(el => el.textContent).join(', ');
    }""")
    if error_text:
        print(f"Found error message: {error_text}")
    else:
        print("No error messages found on the page")

except Exception as e:
    print(f"FAIL UI verification: {e}")
    await page.screenshot(path="/app/test_reports/soft_delete_ui_failure.jpg", quality=40, full_page=False)
    raise