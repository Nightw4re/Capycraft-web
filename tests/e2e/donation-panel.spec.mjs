import { expect, test } from '@playwright/test';

const paypalUrl = 'https://paypal.me/example';
const summary = {
  month: '2026-12', monthlyCost: 160, currency: 'USD', costLabel: 'Hetzner EX63',
  received: 40, carriedOver: 0, covered: 40, donateUrl: paypalUrl,
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('capycraft.preferences', JSON.stringify({ language: 'en', introAnimation: false }));
  });
  await page.route('**/api/donations', route => route.fulfill({ json: summary }));
});

test('shows PayPal and Revolut cards with icons and fee information', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Support the server', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Support the server' });
  for (const service of ['PayPal', 'Revolut']) {
    const heading = dialog.getByRole('heading', { name: service, exact: true });
    await expect(heading.locator('.contribution-mark')).toHaveCount(1);
  }
  for (const [service, note] of [
    ['PayPal', /PayPal may deduct a fixed fee/], ['Revolut', /Eligible transfers between Revolut users/],
  ]) {
    await dialog.getByRole('button', { name: `${service} · Information` }).click();
    const fees = page.getByRole('dialog', { name: `${service} · Information` });
    await expect(fees.getByText(note)).toBeVisible();
    await expect(fees.getByRole('link')).toHaveCount(0);
    await fees.getByRole('button', { name: 'Close' }).click();
  }
});

test('keeps the method cards when no payment link is configured', async ({ page }) => {
  await page.route('**/api/donations', route => route.fulfill({ json: { ...summary, donateUrl: null } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Support the server', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Support the server' });
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await expect(dialog.getByRole('link', { name: /Continue to/ })).toHaveCount(0);
});
