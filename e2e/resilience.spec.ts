import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { loginAsOperator } from './session';

/** Seeded: INV-2106 is unpaid, INV-2102 is paid with a partial refund. */
const UNPAID_REFERENCE = 'INV-2106';
const PAID_INVOICE = '/invoices/fe9db98f-f745-4f98-98d0-e3c3fd0c9e30';

async function openUnpaidCheckout(page: Page): Promise<string> {
  await page.goto('/demo?next=/invoices');
  await page.getByRole('link', { name: UNPAID_REFERENCE, exact: true }).click();
  const checkout = await page.getByRole('link', { name: 'Open checkout' }).getAttribute('href');
  // The page polls every few seconds; the tests move its clock instead of waiting.
  await page.clock.install();
  await page.goto(checkout ?? '');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/18\.00 XLM\s*to pay/);
  return (checkout ?? '').replace('/pay/', '/api/checkout/');
}

/** Lets the page poll until `assertion` holds. */
async function pollUntil(page: Page, assertion: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(3000);
    await assertion();
  }).toPass({ timeout: 15_000 });
}

test.describe('checkout under a bad network', () => {
  test('ignores broken updates and shows the next good one', async ({ page }) => {
    const api = await openUnpaidCheckout(page);
    const unpaid = (await (await page.request.get(api)).json()) as object;
    const partial = {
      ...unpaid,
      status: 'partial',
      paidAmountMinor: '90000000',
      outstandingAmountMinor: '90000000',
    };
    const answers = [
      { status: 200, json: { not: 'a checkout' } },
      { status: 502, json: null },
    ];
    await page.route('**/api/checkout/**', (route) =>
      route.fulfill(answers.shift() ?? { json: partial }),
    );

    const heading = page.getByRole('heading', { level: 1 });
    await pollUntil(page, () =>
      expect(heading).toHaveText(/9\.00 XLM\s*still to pay/, { timeout: 250 }),
    );
    expect(answers).toHaveLength(0);
  });

  test('never has two updates in flight, and says when it is out of date', async ({ page }) => {
    await openUnpaidCheckout(page);
    let inFlight = 0;
    let most = 0;
    let offline = true;
    await page.route('**/api/checkout/**', async (route) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      if (offline) {
        await route.abort();
      } else {
        await route.continue();
      }
      inFlight -= 1;
    });

    const notice = page.getByText('Reconnecting.');
    await pollUntil(page, () => expect(notice).toBeVisible({ timeout: 250 }));
    offline = false;
    await pollUntil(page, () => expect(notice).toHaveCount(0, { timeout: 250 }));
    expect(most).toBe(1);
  });

  test('explains a failed payment and lets the payer try again', async ({ page }) => {
    await page.route('https://friendbot.stellar.org/**', (route) => route.abort());
    await openUnpaidCheckout(page);
    // Left behind by an older version, or edited by hand.
    await page.evaluate(() => sessionStorage.setItem('muxledger.testAccount', 'not a secret'));

    const pay = page.getByRole('button', { name: /free test account/ });
    // By keyboard, because Safari does not focus a button on a mouse click.
    await pay.press('Enter');
    await expect(page.getByText('The testnet faucet did not fund a test account.')).toBeVisible();
    await expect(pay).toHaveAttribute('aria-disabled', 'false');
    await expect(pay).toBeFocused();
  });
});

test.describe('forms', () => {
  test('keep every value when the server turns them down', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Bill yourself something').fill('99999');
    await page.getByRole('button', { name: 'Create the invoice' }).click();
    await expect(page.getByText('Enter an amount above 0 and up to 5000.')).toBeVisible();
    await expect(page.getByLabel('Bill yourself something')).toHaveValue('99999');

    await loginAsOperator(page);
    await page.goto('/invoices/new');
    const customer = page.getByLabel('Customer');
    await customer.selectOption({ index: 2 });
    const chosen = await customer.inputValue();
    await page.getByLabel('Invoice reference').fill('INV-2101');
    await page.getByLabel('Expected amount (XLM)').fill('5');
    await page.getByRole('button', { name: 'Create invoice' }).click();
    await expect(page.getByText('An invoice with that reference already exists.')).toBeVisible();
    // The select once fell back to the first customer, so a retry billed someone else.
    await expect(customer).toHaveValue(chosen);
  });
});

test.describe('console frame', () => {
  test('a missing record keeps the navigation and leads to the overview', async ({ page }) => {
    await loginAsOperator(page);
    await page.goto('/invoices/10000000-0000-4000-8000-00000000dead');
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to overview' }).click();
    await expect(page).toHaveURL(/\/overview$/);
  });

  test('the menu works by keyboard and lets go when the window widens', async ({ page }) => {
    await loginAsOperator(page);
    await page.setViewportSize({ width: 375, height: 700 });
    const open = page.getByRole('button', { name: 'Open navigation' });
    await open.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Console navigation' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();

    await open.click();
    await page.setViewportSize({ width: 1280, height: 700 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('body')).toHaveCSS('overflow', 'visible');
  });
});

test('every page passes axe and fits its window, on a phone and a desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await loginAsOperator(page);
  const paths = [
    '/',
    '/overview',
    '/invoices',
    PAID_INVOICE,
    '/customers',
    '/destinations',
    '/payments',
    '/books',
    '/network',
    '/invoices/new',
    '/customers/new',
    '/destinations/new',
    PAID_INVOICE.replace('/invoices/', '/pay/'),
  ];
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path);
      // Half faded in, text has too little contrast.
      await page.evaluate('Promise.all(document.getAnimations().map((each) => each.finished))');
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect.soft(violations, `${path} at ${width}px`).toEqual([]);
      const overflow = await page.evaluate<number>(
        'document.documentElement.scrollWidth - document.documentElement.clientWidth',
      );
      expect.soft(overflow, `${path} scrolls sideways at ${width}px`).toBe(0);
    }
  }
});
