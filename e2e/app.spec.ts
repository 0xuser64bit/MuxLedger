import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { E2E_ENV, E2E_OPERATOR_PASSWORD } from './env';
import { loginAsOperator } from './session';

test.describe('landing page and checkout', { tag: '@public' }, () => {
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

  test('a visitor can bill themselves in USDC and still needs no wallet', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Bill yourself something').fill('7.25');
    await page.getByLabel('Asset').selectOption('USDC');
    await expect(page.getByText('Free testnet USDC, no wallet.')).toBeVisible();
    await page.getByRole('button', { name: 'Create the invoice' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/7\.25 USDC\s*to pay/);
    await expect(page.getByRole('button', { name: /free test account/ })).toBeEnabled();
  });

  test('USDC can be paid from Base, and a payment on its way is not made twice', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByLabel('Bill yourself something').fill('4');
    await page.getByRole('button', { name: 'Create the invoice' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/4\.00 XLM\s*to pay/);
    await expect(page.getByRole('radio', { name: 'Base' })).toHaveCount(0);

    await page.goto('/');
    await expect(page.getByText('Choose USDC to pay from Base.')).toBeVisible();
    await page.getByLabel('Bill yourself something').fill('4');
    await page.getByLabel('Asset').selectOption('USDC');
    await expect(page.getByText('You can pay from Base too.')).toBeVisible();
    await page.getByRole('button', { name: 'Create the invoice' }).click();
    await expect(page.getByRole('radio', { name: 'Stellar' })).toBeChecked();
    await page.getByText('Base', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pay with a browser wallet' })).toBeEnabled();
    await expect(page.getByRole('button', { name: /free test account/ })).toBeEnabled();
    await expect(page.getByText(/The USDC is burned on Base/)).toBeVisible();

    const burn = `0x${'ab'.repeat(32)}`;
    await page.goto(`${page.url()}?base=${burn}`);
    await expect(page.getByText(/has left Base and still has to arrive/)).toBeVisible();
    await expect(page.getByRole('link', { name: /See it on Base/ })).toHaveAttribute(
      'href',
      `https://sepolia.basescan.org/tx/${burn}`,
    );
    await expect(page.getByRole('button', { name: /^Pay with/ })).toHaveCount(0);

    // Paying again would be paying twice, so a failure must not bring that back.
    const checkout = page.url().split('?')[0] ?? '';
    await page.route(/circle\.com|stellar\.org|base\.org/, (route) => route.abort());
    await page.getByRole('button', { name: 'Finish this payment' }).click();
    await expect(page.getByText(/Stellar testnet did not answer.*Nothing is lost/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Pay with/ })).toHaveCount(0);
    await page.goto(checkout);
    await expect(page.getByRole('button', { name: 'Finish this payment' })).toBeEnabled();

    await page.getByRole('button', { name: 'Forget it and pay again' }).click();
    await expect(page.getByRole('button', { name: /^Pay with/ })).toHaveCount(2);
  });

  test('the landing page sorts real payments, and leads back to the form', async ({ page }) => {
    await page.goto('/');
    const partial = page.getByRole('link', { name: /INV-2103/ });
    await expect(partial).toContainText('210.00 XLM still to pay');
    await expect(partial).toHaveAttribute('href', /\/testnet\/tx\/f98f1d8a[0-9a-f]{56}$/);
    await expect(page.getByRole('link', { name: /INV-2102/ })).toContainText(
      'Overpaid by 11.50 XLM',
    );

    await expect(page.getByRole('link', { name: /See this refund/ })).toHaveAttribute(
      'href',
      /\/testnet\/tx\/4394ed53[0-9a-f]{56}$/,
    );

    await page.getByRole('link', { name: 'Create a test invoice' }).click();
    await expect(page.getByLabel('Bill yourself something')).toBeFocused();
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
  });

  test('without WebGL the landing page still shows where the money went', async ({ page }) => {
    await page.addInitScript('HTMLCanvasElement.prototype.getContext = () => null;');
    await page.goto('/');
    await expect(page.locator('[data-state="still"]')).toBeVisible();
    const bars = page.locator('[data-grains="bar"]');
    await expect(bars).toHaveCount(4);
    for (const bar of await bars.all()) {
      await expect(bar).toHaveCSS('background-color', 'rgb(253, 218, 36)');
    }
  });

  test('a computer that draws slowly still gets to read the landing page', async ({ page }) => {
    // About what a virtual machine or a laptop without a working GPU manages.
    await page.addInitScript(
      'window.requestAnimationFrame = (draw) => setTimeout(() => draw(performance.now()), 400);' +
        'window.cancelAnimationFrame = clearTimeout;',
    );
    await page.goto('/');
    const heading = page.getByRole('heading', { level: 1 });
    // The opening covers the words with yellow. Playwright calls covered text visible.
    const covered = async () => {
      const image = (await heading.screenshot()).toString('base64');
      return page.evaluate<number>(`(async () => {
        const bytes = Uint8Array.from(atob('${image}'), (char) => char.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let yellow = 0;
        for (let at = 0; at < data.length; at += 4) {
          if (data[at] > 200 && data[at + 2] < 120) yellow += 1;
        }
        return yellow / (data.length / 4);
      })()`);
    };
    await expect.poll(covered, { timeout: 8_000 }).toBeLessThan(0.2);
  });

  test('a refunded payer sees what was sent back', async ({ page }) => {
    await page.goto('/pay/fe9db98f-f745-4f98-98d0-e3c3fd0c9e30');
    await expect(page.getByRole('listitem').filter({ hasText: '60.00 XLM' })).toContainText(
      '11.50 XLM refunded',
    );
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

  test('creates a customer and an invoice that can be paid at once', async ({ page }, testInfo) => {
    // Every browser and every retry works on the same database.
    const run = `${testInfo.project.name}-${testInfo.retry}`;
    const reference = `E2E-INV-${run}`;
    await loginAsOperator(page);

    await page.goto('/customers/new');
    await page.getByLabel('Customer name').fill('E2E Orbit Studio');
    await page.getByLabel('External reference').fill(`E2E-CRM-${run}`);
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { level: 1, name: 'E2E Orbit Studio' })).toBeVisible();

    await page.getByRole('link', { name: 'New invoice' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'New invoice' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Invoice reference').fill(reference);
    await page.getByLabel('Expected amount (XLM)').fill('12.5');
    await expect(page.locator('#invoice-amount-preview')).toContainText('12.50 XLM');
    await expect(page.locator('#invoice-amount-preview')).toContainText('125,000,000 base units');
    await page.getByRole('button', { name: 'Create invoice' }).click();

    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    await expect(
      page.getByRole('heading', { level: 1, name: `Invoice ${reference}` }),
    ).toBeVisible();
    await expect(page.getByText('Unpaid').first()).toBeVisible();
    await expect(page.getByText('12.50 XLM').first()).toBeVisible();

    await expect(
      page
        .locator('p')
        .filter({ hasText: /^W[A-Z2-7]{60,}$/ })
        .first(),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open checkout' })).toBeVisible();
  });

  test('bills one customer in two assets and never adds them up', async ({ page }, testInfo) => {
    const run = `${testInfo.project.name}-${testInfo.retry}`;
    await loginAsOperator(page);
    await page.goto('/customers/new');
    await page.getByLabel('Customer name').fill('E2E Two Assets');
    await page.getByLabel('External reference').fill(`E2E-TWO-${run}`);
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
    const customer = page.url();

    for (const [code, amount] of [
      ['XLM', '10'],
      ['USDC', '2.5'],
    ] as const) {
      await page.goto(customer);
      await page.getByRole('link', { name: 'New invoice' }).first().click();
      await page.waitForLoadState('networkidle');
      await page.getByLabel('Invoice reference').fill(`E2E-${code}-${run}`);
      await page.getByLabel('Asset').selectOption(code);
      await page.getByLabel(`Expected amount (${code})`).fill(amount);
      await page.getByRole('button', { name: 'Create invoice' }).click();
      await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    }
    await expect(page.getByText('2.50 USDC').first()).toBeVisible();

    await page.goto(customer);
    const outstanding = page
      .locator('div')
      .filter({ has: page.locator('p', { hasText: /^Outstanding$/ }) })
      .last();
    await expect(outstanding).toHaveText('Outstanding10.00 XLM2.50 USDC');

    await page.goto('/books');
    await page.getByRole('link', { name: 'USDC', exact: true }).click();
    await expect(page).toHaveURL(/\/books\?asset=USDC$/);
    await expect(page.getByText('No USDC has left the contract yet')).toBeVisible();
  });

  test('issues an address for an invoice that was made without one', async ({
    page,
    request,
  }, testInfo) => {
    const response = await request.post('http://127.0.0.1:3001/v1/invoices', {
      headers: { authorization: `Bearer ${E2E_ENV.API_ACCESS_TOKEN}` },
      data: {
        customerId: '0e2468ab-29e9-4ba3-80d9-d6c053bc3b4f',
        reference: `E2E-API-${testInfo.project.name}-${testInfo.retry}`,
        amountMinor: '125000000',
      },
    });
    const { id } = (await response.json()) as { id: string };
    await loginAsOperator(page);
    await page.goto(`/invoices/${id}`);
    await expect(page.getByRole('link', { name: 'Open checkout' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Issue an address' }).click();
    await expect(page.getByRole('link', { name: 'Open checkout' })).toBeVisible();
  });

  test('exports what the filters show', async ({ page }) => {
    await loginAsOperator(page);
    await page.goto('/payments?q=INV-2102');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Export CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^muxledger-payments-\d{4}-\d\d-\d\d\.csv$/);
    const lines = (await readFile(await download.path(), 'utf8')).trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(',60,11.5,XLM,Invoice,Tern & Ash Studio,INV-2102,');
  });

  test('shows where the treasury pays out', async ({ page }) => {
    await loginAsOperator(page);
    await page.goto('/books');
    const row = (name: string) => page.locator('dl > div').filter({ hasText: name });
    await expect(row('Can be settled now')).toContainText('68.00 XLM');
    await expect(row('Kept back for refunds')).toContainText('5.00 XLM');
    await expect(row('Pays out to')).toContainText('GDAXKG…AP422W');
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

test.describe('what the public can reach', { tag: '@public' }, () => {
  test('pages run their own scripts and no others', async ({ page }) => {
    const refused: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') {
        refused.push(message.text());
      }
    });
    const response = await page.goto('/');
    expect(response?.headers()['content-security-policy']).toMatch(
      /'nonce-[^']+' 'strict-dynamic'/,
    );
    // The form only works once the page's own scripts have run.
    await page.getByLabel('Bill yourself something').fill('0');
    await page.getByRole('button', { name: 'Create the invoice' }).click();
    await expect(page.getByText('Enter an amount above 0 and up to 5000.')).toBeVisible();
    expect(refused).toEqual([]);

    await page.evaluate(`document.body.insertAdjacentHTML(
      'beforeend', '<img src="data:," onerror="document.body.dataset.injected = 1">')`);
    await expect.poll(() => refused.length).toBeGreaterThan(0);
    await expect(page.locator('body')).not.toHaveAttribute('data-injected');
  });

  test('crawlers find the landing page and nothing private', async ({ page, request }) => {
    expect(await (await request.get('/robots.txt')).text()).toContain('/sitemap.xml');
    expect(await (await request.get('/sitemap.xml')).text()).toContain('<loc>');
    await page.goto('/');
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'index, follow');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      'https://muxledger.example',
    );
    await page.goto('/pay/fe9db98f-f745-4f98-98d0-e3c3fd0c9e30');
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  });

  test('the health check covers the API', async ({ request }) => {
    const health = await request.get('/api/health');
    expect(health.status()).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok', worker: 'disabled' });
  });
});

// One browser is enough: the delivery can be given up only once.
test('a webhook that gave up can be sent again, but not from the demo', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium');
  test.skip(testInfo.retry > 0, 'The delivery was sent again by the first try');
  await page.goto('/demo?next=/books');
  await expect(page.getByText('Gave up')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send again' })).toHaveCount(0);

  await loginAsOperator(page);
  await page.goto('/books?webhooks=failed');
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect(page.getByText('No delivery has given up.')).toBeVisible();
  await page.getByRole('link', { name: 'Show the latest deliveries' }).click();
  await expect(page.getByText('Waiting to send')).toBeVisible();
});
