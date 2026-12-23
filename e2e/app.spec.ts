import { expect, test, type Page } from '@playwright/test';

import { E2E_OPERATOR_PASSWORD } from './env';

async function loginAsOperator(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Operator password').fill(E2E_OPERATOR_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
}

test.describe('landing page and checkout', () => {
  test('a visitor bills themselves and gets a payable checkout page', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Give every invoice its own Stellar address' }),
    ).toBeVisible();

    await page.getByLabel('Bill yourself something').fill('0');
    await page.getByRole('button', { name: 'Create the invoice' }).click();
    await expect(page.getByText('Enter an amount above 0 and up to 5000.')).toBeVisible();

    await page.getByLabel('Bill yourself something').fill('7.25');
    await page.getByRole('button', { name: 'Create the invoice' }).click();
    await expect(page).toHaveURL(/\/pay\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/7\.25 XLM\s*to pay/);
    await expect(page.getByText(/^W[A-Z2-7]{68}$/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /free test account/ })).toBeEnabled();

    // Being able to pay an invoice must not reveal who it was sent to.
    await expect(page.getByText('Sandbox visitors')).toHaveCount(0);
  });

  test('an unknown checkout link is a 404', async ({ page }) => {
    const response = await page.goto('/pay/10000000-0000-4000-8000-00000000dead');
    expect(response?.status()).toBe(404);
  });
});

test.describe('public login and read-only demo', () => {
  test('login page advertises the read-only demo and issues a read-only session', async ({
    page,
    context,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    const demoLink = page.getByRole('link', { name: /Open the read-only demo/i });
    await expect(demoLink).toBeVisible();
    await demoLink.click();

    await expect(page).toHaveURL(/\/overview$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByText('Read-only demo.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'New invoice' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'INV-2101' }).first()).toBeVisible();

    const session = (await context.cookies()).find((cookie) => cookie.name === 'muxledger_session');
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe('Lax');
    const encodedPayload = session?.value.split('.')[1] ?? '';
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
      readOnly?: boolean;
    };
    expect(payload.readOnly).toBe(true);
  });

  test('read-only session cannot reach create pages or mutation controls', async ({ page }) => {
    await page.goto('/demo');
    await expect(page.getByText('Read-only demo.')).toBeVisible();

    for (const [createPath, listPath] of [
      ['/invoices/new', '/invoices'],
      ['/customers/new', '/customers'],
      ['/destinations/new', '/destinations'],
    ] as const) {
      await page.goto(createPath);
      await expect(page).toHaveURL(new RegExp(`${listPath}$`));
    }

    await page.goto('/invoices/fe9db98f-f745-4f98-98d0-e3c3fd0c9e30');
    await expect(page.getByRole('heading', { level: 1, name: 'Invoice INV-2102' })).toBeVisible();
    await expect(page.getByText('48.50 XLM').first()).toBeVisible();
    await expect(page.getByText('11.50 XLM refunded')).toBeVisible();
    await expect(page.getByRole('button', { name: /Issue an address/i })).toHaveCount(0);
    await expect(page.getByText('Read-only demo.')).toBeVisible();

    await page.goto('/books');
    await expect(page.getByText('The books match the chain')).toBeVisible();
    await expect(page.getByText('413.25 XLM').first()).toBeVisible();

    await page.goto('/customers');
    await expect(page.getByRole('link', { name: 'New customer' })).toHaveCount(0);
    await page.goto('/destinations');
    await expect(page.getByRole('link', { name: 'Issue address' })).toHaveCount(0);

    // A demo session can still reach the operator form and be replaced by a real login.
    await page.goto('/login');
    await expect(page.getByLabel('Operator password')).toBeVisible();
    await page.getByLabel('Operator password').fill(E2E_OPERATOR_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/overview$/);
    await expect(page.getByText('Read-only demo.')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'New invoice' })).toBeVisible();
  });
});

test.describe('operator console', () => {
  test('unauthenticated deep links return to the requested page after login', async ({ page }) => {
    await page.goto('/invoices/fe9db98f-f745-4f98-98d0-e3c3fd0c9e30');
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel('Operator password').fill(E2E_OPERATOR_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/invoices\/fe9db98f-f745-4f98-98d0-e3c3fd0c9e30$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Invoice INV-2102' })).toBeVisible();
  });

  test('creates a customer, exact-amount invoice, and CAP-84 destination', async ({ page }) => {
    await loginAsOperator(page);

    await page.goto('/customers/new');
    await page.getByLabel('Customer name').fill('E2E Orbit Studio');
    await page.getByLabel('External reference').fill('E2E-CRM-001');
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { level: 1, name: 'E2E Orbit Studio' })).toBeVisible();

    await page.getByRole('link', { name: 'New invoice' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'New invoice' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Invoice reference').fill('E2E-INV-001');
    await page.getByLabel('Expected amount (XLM)').fill('12.5');
    await expect(page.locator('#invoice-amount-preview')).toContainText('12.50 XLM');
    await expect(page.locator('#invoice-amount-preview')).toContainText('125,000,000 base units');
    await page.getByRole('button', { name: 'Create invoice' }).click();

    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Invoice E2E-INV-001' }),
    ).toBeVisible();
    await expect(page.getByText('Unpaid').first()).toBeVisible();
    await expect(page.getByText('12.50 XLM').first()).toBeVisible();

    await page.getByRole('button', { name: 'Issue an address' }).click();
    await expect(
      page
        .locator('p')
        .filter({ hasText: /^W[A-Z2-7]{60,}$/ })
        .first(),
    ).toBeVisible();
    await expect(page.getByText('No address yet')).toHaveCount(0);
  });

  test('API health is public while /v1 is bearer-protected', async ({ request }) => {
    const health = await request.get('http://127.0.0.1:3001/health');
    expect(health.status()).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok', service: 'muxledger-api' });

    const ready = await request.get('http://127.0.0.1:3001/ready');
    expect(ready.status()).toBe(200);

    const unauthorized = await request.get('http://127.0.0.1:3001/v1/status');
    expect(unauthorized.status()).toBe(401);
    expect(unauthorized.headers()['www-authenticate']).toBe('Bearer');
  });
});
