"""
Focused Playwright test case used for iteration 20 bug verification.

Bug: RaporDetailModal custom red/white X close button was hidden by a broad
`[&>button.absolute]:hidden` selector.

Manual automation steps executed through the browser harness:
1. Login as TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD (.env.test).
2. Desktop viewport 1920x800: open /raporlar, click first `view-report-*`,
   validate `rapor-detail-close-btn` is visible, red background, white icon,
   unique visible absolute close button, non-overlapping with `share-rapor-btn`,
   and closes the modal.
3. Mobile viewport 375x667: repeat the same assertions.

Relevant selectors:
- `[data-testid="rapor-detail-close-btn"]`
- `[data-testid="rapor-detail-modal"]`
- `[data-testid="share-rapor-btn"]`
- `[data-testid^="view-report-"]`

Observed PASS evidence:
- Desktop close button: visible, rgb(220, 38, 38) background, rgb(255,255,255) color.
- Mobile close button: visible, rgb(220, 38, 38) background, rgb(255,255,255) color.
- Radix default absolute close button present in DOM but `display: none`.
- Exactly one visible absolute close button in the modal: `rapor-detail-close-btn`.
- Close/share overlap area was 0 on both tested viewports.
- Clicking the custom close button removed the modal on both tested viewports.
"""
