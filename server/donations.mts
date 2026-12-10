import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { paymentMethods, paypalExampleFees, revolutLogoPath, type DonationSummary } from '../src/donations.mts';

export type { DonationSummary } from '../src/donations.mts';

export const donationsPath = '/api/donations';

/**
 * Server-cost tracker. The file is edited by hand (or by an admin tool) and read on request:
 *
 * {
 *   "monthlyCost": 160,
 *   "currency": "USD",
 *   "costLabel": "Hetzner EX63",
 *   "donateUrl": "https://paypal.me/...",
 *   "received": { "2026-12": 35, "2027-01": 0 }
 * }
 *
 * Only monthly totals are stored: no donor names, emails or individual payments.
 * Anything over the monthly cost carries over to the following month.
 */
type DonationFile = {
  monthlyCost?: unknown;
  currency?: unknown;
  costLabel?: unknown;
  donateUrl?: unknown;
  payments?: unknown;
  paypalExampleFees?: unknown;
  revolutLogo?: unknown;
  received?: unknown;
};

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

function money(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : 0;
}

export function currentMonth(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function summarizeDonations(file: DonationFile, month = currentMonth()): DonationSummary {
  const monthlyCost = money(file.monthlyCost);
  const received = file.received && typeof file.received === 'object' ? file.received as Record<string, unknown> : {};
  const months = Object.keys(received).filter(m => monthPattern.test(m) && m < month).sort();

  // Surplus from earlier months rolls forward; a shortfall is not carried as debt
  let credit = 0;
  for (const m of months) credit = Math.max(0, credit + money(received[m]) - monthlyCost);
  credit = Math.round(credit * 100) / 100;

  const thisMonth = money(received[month]);
  const payments = paymentMethods(file.payments, file.donateUrl);
  return {
    month,
    monthlyCost,
    currency: typeof file.currency === 'string' && /^[A-Z]{3}$/.test(file.currency) ? file.currency : 'USD',
    costLabel: typeof file.costLabel === 'string' ? file.costLabel.slice(0, 60) : '',
    received: thisMonth,
    carriedOver: credit,
    covered: Math.round((thisMonth + credit) * 100) / 100,
    donateUrl: payments.paypal,
    payments,
    paypalExampleFeeCents: payments.paypal ? paypalExampleFees(file.paypalExampleFees) : undefined,
    revolutLogo: revolutLogoPath(file.revolutLogo),
  };
}

export function createDonations(file = resolve(process.env.CAPYCRAFT_DONATIONS_FILE || 'data/donations.json')) {
  let cache: { at: number; body: string } | undefined;

  return async function serveDonations(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=60');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end(JSON.stringify({ error: 'method_not_allowed' }));
      return;
    }
    if (!cache || Date.now() - cache.at > 30_000) {
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8')) as DonationFile;
        cache = { at: Date.now(), body: JSON.stringify(summarizeDonations(parsed)) };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[donations] cannot read', file, error);
        response.writeHead(404).end(JSON.stringify({ error: 'not_configured' }));
        return;
      }
    }
    response.writeHead(200).end(request.method === 'HEAD' ? undefined : cache.body);
  };
}
