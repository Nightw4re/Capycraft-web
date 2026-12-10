import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeDonations } from '../server/donations.mts';
import { paypalContributionExample } from '../src/donations.mts';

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

test('uses independently configured methods and preserves legacy Revolut defaults', () => {
  const summarize = (donateUrl: string | null, payments?: unknown) => summarizeDonations({ ...base, donateUrl, payments });
  assert.deepEqual(summarize(base.donateUrl).payments, {
    paypal: base.donateUrl, revolut: 'https://revolut.me/nugwa628',
  });
  assert.deepEqual(summarize(null, { revolut: 'https://revolut.me/example' }).payments, {
    paypal: null, revolut: 'https://revolut.me/example',
  });
  assert.deepEqual(summarize(base.donateUrl, { revolut: null }).payments, { paypal: base.donateUrl, revolut: null });
  assert.deepEqual(summarize(base.donateUrl, { paypal: 'https://paypal.com.evil.example/donate', revolut: 'https://user@revolut.me/x' }).payments,
    { paypal: null, revolut: null });
});

test('uses the configured USD PayPal fee components in the example and preserves the illustrative fallback', () => {
  const configured = { fixedCents: 30, rateBasisPoints: 285, additionalCents: 12 };
  const summary = summarizeDonations({ ...base, paypalExampleFees: configured });
  assert.equal(summary.paypalExampleFeeCents, 71);
  assert.deepEqual(paypalContributionExample(summary.paypalExampleFeeCents), { amount: 10, fee: 0.71, received: 9.29 });
  assert.equal(summarizeDonations({ ...base, paypalExampleFees: { fixedCents: 0, rateBasisPoints: 0 } }).paypalExampleFeeCents, 0);
  for (const bad of [null, { ...configured, rateBasisPoints: '285' }, { ...configured, fixedCents: 1_000 }]) {
    assert.equal(summarizeDonations({ ...base, paypalExampleFees: bad }).paypalExampleFeeCents, undefined);
  }
  assert.deepEqual(paypalContributionExample(undefined), { amount: 10, fee: 1, received: 9 });
});

test('allows an approved same-origin Revolut mark independently of the checkout URL', () => {
  const projectMark = '/payment-logos/revolut-approved.svg';
  const summary = summarizeDonations({ ...base, donateUrl: null, revolutLogo: projectMark });
  assert.equal(summary.revolutLogo, projectMark);
  assert.equal(summary.payments?.revolut, null);
  for (const bad of ['https://revolut.com/mark.svg', '//revolut.com/mark.svg',
    '/payment-logos/../revolut.svg', '/payment-logos/revolut.svg?external=true']) {
    assert.equal(summarizeDonations({ ...base, revolutLogo: bad }).revolutLogo, undefined);
  }
});
