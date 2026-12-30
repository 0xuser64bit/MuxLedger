import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { loginAsOperator } from './session';

/** Seeded: INV-2106 is unpaid, INV-2103 is partly paid, INV-2102 is paid with a partial refund. */
const UNPAID_CHECKOUT = '/pay/d57f9ddf-ea08-4132-a863-04f969ff36e1';
const PARTIAL_INVOICE = '/invoices/ad5fa93b-3735-4126-b23c-f3c31dc82368';
const PAID_INVOICE = '/invoices/fe9db98f-f745-4f98-98d0-e3c3fd0c9e30';

async function openUnpaidCheckout(page: Page): Promise<string> {
  // The page polls every few seconds; the tests move its clock instead of waiting.
  await page.clock.install();
  await page.goto(UNPAID_CHECKOUT);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/18\.00 XLM\s*to pay/);
  return UNPAID_CHECKOUT.replace('/pay/', '/api/checkout/');
}

/**
 * Waits for running CSS animations and transitions to settle. A loading state
 * that is replaced by the page cancels its own, which rejects its finished promise.
 */
async function settleAnimations(page: Page): Promise<void> {
  await page.evaluate('Promise.allSettled(document.getAnimations().map((each) => each.finished))');
}

/** Lets the page poll until `assertion` holds. */
async function pollUntil(page: Page, assertion: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(3000);
    await assertion();
  }).toPass({ timeout: 15_000 });
}

test.describe('checkout under a bad network', { tag: '@public' }, () => {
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
    let faucetRequests = 0;
    await page.route('https://friendbot.stellar.org/**', (route) => {
      faucetRequests += 1;
      return route.abort();
    });
    // After each refusal the page looks for the account, and the real RPC can take seconds.
    await page.route('https://soroban-testnet.stellar.org/**', (route) => route.abort());
    await openUnpaidCheckout(page);
    // Left behind by an older version, or edited by hand.
    await page.evaluate(() => sessionStorage.setItem('muxledger.testAccount', 'not a secret'));

    const pay = page.getByRole('button', { name: /free test account/ });
    // By keyboard, because Safari does not focus a button on a mouse click.
    await pay.press('Enter');
    await expect(page.getByText('The testnet faucet did not fund a test account.')).toBeVisible();
    expect(faucetRequests).toBe(3);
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
    const customer = page.getByRole('combobox', { name: 'Customer' });
    await customer.click();
    await page.getByRole('option').nth(2).click();
    const chosen = await customer.innerText();
    await page.getByLabel('Invoice reference').fill('INV-2101');
    await page.getByLabel('Expected amount (XLM)').fill('5');
    await page.getByRole('button', { name: 'Create invoice' }).click();
    await expect(page.getByText('An invoice with that reference already exists.')).toBeVisible();
    // It once fell back to the first customer, so a retry billed someone else.
    await expect(customer).toHaveText(chosen);
  });

  test('explain a mistake in the page, not in a browser bubble', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter the operator password.')).toBeVisible();

    await loginAsOperator(page);
    await page.goto(PARTIAL_INVOICE);
    await page.getByRole('button', { name: 'Refund', exact: true }).click();
    await page.getByLabel('Send to').fill('GABC');
    await page.getByRole('button', { name: 'Sign the refund' }).click();
    await expect(page.getByText('Enter a full Stellar address')).toBeVisible();
  });

  test('a dropdown works with the keyboard alone', { tag: '@public' }, async ({ page }) => {
    await page.goto('/');
    const asset = page.getByRole('combobox', { name: 'Asset' });
    const list = page.getByRole('listbox', { name: 'Asset' });
    await expect(asset).toHaveText('XLM');

    await asset.press('ArrowDown');
    await expect(list).toBeVisible();
    await asset.press('ArrowDown');
    await asset.press('Enter');
    await expect(list).toHaveCount(0);
    await expect(asset).toHaveText('USDC');
    await expect(asset).toBeFocused();

    await asset.press('Enter');
    await asset.press('Home');
    await asset.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(asset).toHaveText('USDC');

    await asset.press('x');
    await asset.press('Tab');
    await expect(list).toHaveCount(0);
    await expect(asset).toHaveText('XLM');
  });
});

test.describe('buttons', () => {
  test('keep focus and width while they work, and submit once', async ({ page }) => {
    await loginAsOperator(page);
    await page.goto('/customers/new');
    await page.getByLabel(/name/i).first().fill('Impatient Ltd');
    let posts = 0;
    let answer = (): void => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/customers/new', async (route) => {
      if (route.request().method() === 'POST') {
        posts += 1;
        await held;
      }
      await route.continue();
    });

    const submit = page.locator('main button[type=submit]');
    const width = (await submit.boundingBox())?.width;
    await submit.dblclick();
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(submit).toBeFocused();
    await page.keyboard.press('Enter');
    expect((await submit.boundingBox())?.width).toBe(width);
    answer();
    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}/);
    expect(posts).toBe(1);
  });

  test('register a press at their very edge', async ({ page }) => {
    await openUnpaidCheckout(page);
    const pay = page.getByRole('button', { name: /free test account/ });
    // Caught before the button sees it, so nothing is sent to Stellar.
    await page.evaluate(`document.addEventListener('click', (event) => {
      event.stopPropagation();
      document.body.dataset.clicked = event.target.closest('button')?.textContent ?? 'nothing';
    }, true)`);
    const box = await pay.boundingBox();
    if (!box) {
      throw new Error('The pay button is not on the page');
    }
    await page.mouse.move(box.x + 1, box.y + box.height / 2);
    await page.mouse.down();
    // Until the button has finished shrinking away from the pointer.
    await settleAnimations(page);
    await page.mouse.up();
    await expect(page.locator('body')).toHaveAttribute('data-clicked', /free test account/);
  });
});

test('searching keeps the page, the filter and the keyboard focus', async ({ page }) => {
  await loginAsOperator(page);
  await page.goto('/invoices?status=paid');
  await page.evaluate("document.body.dataset.kept = 'yes'");
  const search = page.getByRole('searchbox');
  await search.fill('INV-2101');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/invoices\?status=paid&q=INV-2101$/);
  await expect(page.locator('body')).toHaveAttribute('data-kept', 'yes');
  await expect(search).toBeFocused();
  await page.goBack();
  await expect(search).toHaveValue('');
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

test.describe('every page passes axe and fits its window, on a phone and a desktop', () => {
  const check = async (page: Page, path: string): Promise<void> => {
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      // Half faded in, text has too little contrast.
      await settleAnimations(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect.soft(violations, `${path} at ${width}px`).toEqual([]);
      const overflow = await page.evaluate<number>(
        'document.documentElement.scrollWidth - document.documentElement.clientWidth',
      );
      expect.soft(overflow, `${path} scrolls sideways at ${width}px`).toBe(0);
    }
  };

  for (const path of ['/', '/login', '/nowhere', UNPAID_CHECKOUT]) {
    test(path, { tag: '@public' }, ({ page }) => check(page, path));
  }
  for (const path of [
    '/overview',
    '/invoices',
    PAID_INVOICE,
    '/customers',
    '/destinations',
    '/payments',
    '/books',
    '/books?asset=USDC',
    '/network',
    '/invoices/new',
    '/customers/new',
    '/destinations/new',
    PAID_INVOICE.replace('/invoices/', '/pay/'),
  ]) {
    test(path, async ({ page }) => {
      await loginAsOperator(page);
      await check(page, path);
    });
  }
});
