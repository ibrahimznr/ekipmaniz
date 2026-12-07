#!/usr/bin/env python3
"""Reference Playwright steps for the focused UI regression check.

This file mirrors the script executed through the browser automation tool:
1) admin login
2) /admin/trash -> Ekipman tab -> seeded iskele component shows real name/code
3) /raporlar -> delete dialog wording says it moves to trash, not irreversible
"""

PLAYWRIGHT_SNIPPET = r'''
import os
import json

try:
    await page.set_viewport_size({"width": 1920, "height": 1080})
    with open('/app/test_reports/iskele_trash_api_result.json', encoding='utf-8') as f:
        api_result = json.load(f)
    test_id = api_result['test_id']
    expected_name = api_result['expected_name']
    expected_code = api_result['expected_code']
    frontend_url = 'https://bio-nexus-2.preview.emergentagent.com'

    await page.goto(f'{frontend_url}/login', wait_until='domcontentloaded')
    await page.get_by_test_id('email-input').fill(os.environ["TEST_ADMIN_EMAIL"])
    await page.get_by_test_id('password-input').fill(os.environ["TEST_ADMIN_PASSWORD"])
    await page.get_by_test_id('login-button').click()
    await page.wait_for_timeout(1500)
    print('PASS: admin login submitted')

    await page.goto(f'{frontend_url}/admin/trash', wait_until='domcontentloaded')
    await page.wait_for_selector('[data-testid="trash-page"]', timeout=15000)
    await page.get_by_test_id('trash-tab-ekipman').click()
    row = page.locator(f'[data-testid="trash-row-iskele-{test_id}"]')
    await row.wait_for(timeout=15000)
    row_text = await row.inner_text()
    assert expected_name in row_text, row_text
    assert expected_code in row_text, row_text
    assert '(başlıksız)' not in row_text, row_text
    print('PASS: Ekipman tab shows iskele trash item with real component name and material code')

    await page.goto(f'{frontend_url}/raporlar', wait_until='domcontentloaded')
    await page.wait_for_selector('[data-testid^="delete-report-"]', timeout=20000)
    await page.locator('[data-testid^="delete-report-"]').first.click()
    await page.wait_for_selector('[role="alertdialog"]', timeout=10000)
    dialog_text = await page.locator('[role="alertdialog"]').inner_text()
    assert 'Geri Dönüşüm Kutusuna' in dialog_text, dialog_text
    assert 'geri alınamaz' not in dialog_text.lower(), dialog_text
    print('PASS: Raporlar delete dialog uses trash wording and no irreversible warning')
    await page.get_by_test_id('cancel-delete-button').click()

    error_text = await page.evaluate("""() => {
        const errorElements = Array.from(document.querySelectorAll('.error, [class*="error"], [id*="error"]'));
        return errorElements.map(el => el.textContent).join(", ");
    }""")
    if error_text:
        print(f"Found error message: {error_text}")
    else:
        print("No error messages found on the page")
    print('UI_FOCUSED_CHECK_PASSED')
except Exception as exc:
    print(f'UI_FOCUSED_CHECK_FAILED: {exc}')
    try:
        await page.screenshot(path='/app/test_reports/ui_iskele_trash_failure.jpg', quality=40, full_page=False)
    except Exception:
        pass
    raise
'''