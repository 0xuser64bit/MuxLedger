import { expect, type Page } from '@playwright/test';

import { E2E_OPERATOR_PASSWORD } from './env';

export async function loginAsOperator(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Operator password').fill(E2E_OPERATOR_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
}
