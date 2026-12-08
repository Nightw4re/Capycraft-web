import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeDonations } from '../server/donations.mts';

const base = { monthlyCost: 160, currency: 'USD', costLabel: 'Hetzner EX63', donateUrl: 'https://paypal.me/example' };

test('summarizes the current month', () => {
  const summary = summarizeDonations({ ...base, received: { '2026-12': 35 } }, '2026-12');
  assert.equal(summary.received, 35);
  assert.equal(summary.carriedOver, 0);
  assert.equal(summary.covered, 35);
});

test('carries a surplus forward but never a shortfall', () => {
  assert.equal(summarizeDonations({ ...base, received: { '2026-10': 200, '2026-11': 150, '2026-12': 10 } }, '2026-12').carriedOver, 30);
  assert.equal(summarizeDonations({ ...base, received: { '2026-10': 0, '2026-11': 400 } }, '2026-12').carriedOver, 240);
});

test('ignores invalid amounts and month keys', () => {
  assert.equal(summarizeDonations({ ...base, received: { '2026-12': -50, bogus: 9 } }, '2026-12').received, 0);
});

test('only shows HTTPS PayPal donate links', () => {
  const link = (donateUrl: string) => summarizeDonations({ ...base, donateUrl }).donateUrl;
  assert.equal(link('https://evil.example/paypal.me'), null);
  assert.equal(link('javascript:alert(1)'), null);
  assert.equal(link('http://paypal.me/example'), null);
  assert.equal(link('https://www.paypal.com/donate/?hosted_button_id=ABC'), 'https://www.paypal.com/donate/?hosted_button_id=ABC');
});
