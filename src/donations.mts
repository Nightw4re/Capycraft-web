export const paymentServices = {
  paypal: { name: 'PayPal', domains: ['paypal.com', 'paypal.me'] },
  revolut: { name: 'Revolut', domains: ['revolut.me'] },
} as const;
export type PaymentService = keyof typeof paymentServices;
export type PaymentMethods = Record<PaymentService, string | null>;

const exampleContributionCents = 1_000;

export function paypalExampleFees(schedule: unknown) {
  if (!schedule || typeof schedule !== 'object' || !('fixedCents' in schedule) || !('rateBasisPoints' in schedule)) return;
  const { fixedCents, rateBasisPoints } = schedule;
  const additionalCents = 'additionalCents' in schedule ? schedule.additionalCents : 0;
  const valid = (value: unknown, maximum: number): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maximum;
  if (!valid(fixedCents, exampleContributionCents) || !valid(additionalCents, exampleContributionCents)
    || !valid(rateBasisPoints, 10_000)) return;
  const cents = fixedCents + additionalCents + Math.round(exampleContributionCents * rateBasisPoints / 10_000);
  return cents <= exampleContributionCents ? cents : undefined;
}

export function paypalContributionExample(feeCents: unknown) {
  const cents = typeof feeCents === 'number' && Number.isInteger(feeCents)
    && feeCents >= 0 && feeCents <= exampleContributionCents ? feeCents : 100;
  return { amount: exampleContributionCents / 100, fee: cents / 100, received: (exampleContributionCents - cents) / 100 };
}

const existingRevolutLink = 'https://revolut.me/nugwa628';

export function paymentUrl(service: PaymentService, value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value.trim())) return null;
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.port
    || !paymentServices[service].domains.some(host => url.hostname === host || url.hostname === `www.${host}`
      || (host === 'paypal.com' && url.hostname.endsWith('.paypal.com')))) return null;
  return url.href;
}

export function paymentMethods(configured: unknown, legacyPayPal: unknown): PaymentMethods {
  const methods = configured && typeof configured === 'object' ? configured as Partial<Record<PaymentService, unknown>> : {};
  const paypal = paymentUrl('paypal', 'paypal' in methods ? methods.paypal : legacyPayPal);
  const revolut = paymentUrl('revolut', 'revolut' in methods ? methods.revolut : paypal ? existingRevolutLink : null);
  return { paypal, revolut };
}

export function revolutLogoPath(value: unknown) {
  return typeof value === 'string' && /^\/payment-logos\/revolut(?:-[a-z0-9]+)*\.(?:png|svg|webp)$/.test(value)
    ? value : undefined;
}

export type DonationSummary = {
  month: string;
  monthlyCost: number;
  currency: string;
  costLabel: string;
  received: number;
  carriedOver: number;
  covered: number;
  donateUrl: string | null;
  payments?: PaymentMethods;
  paypalExampleFeeCents?: number;
  revolutLogo?: string;
};
