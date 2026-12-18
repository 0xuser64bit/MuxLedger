# Frontend audit evidence

## Environment

- Local dev stack: Next.js 16.5.2 web @ `http://localhost:3000`, Fastify API @ `http://127.0.0.1:3001`, SQLite fixture DB with seeded customers/invoices/destinations/6 synthetic verified payments (local only).
- Browser: Playwright CLI (Chromium), 1440x900 desktop and 390x844 mobile.
- Accessibility: axe-core 4.10.3 injected into the live page, rules `wcag2a/2aa/21a/21aa/22aa/best-practice`.

## Baseline screenshots (before fixes)

- `output/playwright/frontend-audit/baseline-login-desktop.png`
- `output/playwright/frontend-audit/baseline-overview-desktop.png`
- `output/playwright/frontend-audit/baseline-overview-mobile.png`
- `output/playwright/frontend-audit/baseline-payments-mobile.png`
- `output/playwright/frontend-audit/baseline-mobile-menu-open.png`
- `output/playwright/frontend-audit/baseline-api-failure-overview.png`

## Baseline verification

`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`: PASS (web 84 tests, domain 69, stellar 51, api 142).

## Confirmed defects (reproduced in browser)

1. **A11Y / contrast (serious, all console pages):** `--text-muted: #6c7a75` yields 4.44:1 on `#fffefa` and 4.3:1 on table header `#fcfaf4` — below 4.5:1 AA for small text. Axe violations per page: overview 19, invoices 13, customers 8, destinations 13, payments 24, network 18.
2. **A11Y / empty table header (minor):** `<th aria-label="Open invoice">` / `"Open customer"` has no SR-visible text (invoices + customers list pages).
3. **A11Y / form focus (moderate):** after failed submit, focus remains on `<body>`; no focus move to invalid field or error summary (create customer/invoice/destination forms).
4. **A11Y / copy failure announcement (minor):** CopyButton error state is not announced by its `aria-live` region.
5. **A11Y / dark sidebar nav labels (minor):** `rgba(246,242,230,0.45)` on `#0f211f` ≈ 4.05:1 for 11px labels.
6. **UX / login pending (minor):** login submit button has no pending/disabled state, unlike all other forms (double-submit/no feedback on slow auth).
7. **UX / deep link (moderate):** unauthenticated deep link `/invoices/<id>` redirects to `/login` with hidden `next=/` — requested destination lost.

## Behaviors verified working (do not regress)

- Overview totals/statuses (paid/partial/unpaid/overpaid), ingestion summary, attribution.
- Payments filters (attribution tabs, search), sorting, safe external links.
- Amount preview exactness: `12.5 XLM` -> `12.5000000 XLM` / `125,000,000` base units; >7 decimals rejected.
- Server field validation surfaces `aria-invalid` + `aria-describedby` + form alert with safe copy.
- API-down state: safe `ErrorPanel` ("could not be reached") + Refresh; error -> retry -> success verified.
- Mobile 390px: no horizontal overflow; table-to-card transformation; off-canvas menu + scroll lock + Escape close.
- Login wrong-password error: `role=alert`, `aria-invalid`, `aria-describedby` wired.
- Login page axe: 0 violations.

## Method

Adversarial UAT + rendered screenshot sweeps + axe scan + source brutality pass, following the resolved canonical skills (frontend-code-review, browser-uat-analyst, uxui-audit, axe-accessibility/mcp-audit, frontend, react-best-practices, web-design-guidelines).
