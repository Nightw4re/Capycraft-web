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

test('offers PayPal and Revolut donate links that open in a new tab', async ({ page }) => {
  await page.goto('/');
  const paypal = page.getByRole('link', { name: 'Donate with PayPal', exact: true });
  const revolut = page.getByRole('link', { name: 'Donate with Revolut', exact: true });
  await expect(paypal).toBeVisible();
  await expect(revolut).toBeVisible();

  await expect(paypal).toHaveAttribute('href', paypalUrl);
  await expect(paypal).toHaveAttribute('target', '_blank');
  await expect(paypal).toHaveAttribute('rel', 'noopener noreferrer');

  await expect(revolut).toHaveAttribute('href', 'https://revolut.me/nugwa628');
  await expect(revolut).toHaveAttribute('target', '_blank');
  await expect(revolut).toHaveAttribute('rel', 'noopener noreferrer');
});

test('hides both donate links until a PayPal link is configured', async ({ page }) => {
  await page.route('**/api/donations', route => route.fulfill({ json: { ...summary, donateUrl: null } }));
  await page.goto('/');
  await expect(page.getByText('Donations open soon.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Donate with/ })).toHaveCount(0);
});
