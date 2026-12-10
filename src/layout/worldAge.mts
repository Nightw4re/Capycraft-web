const ticksPerDay = 24_000;
const englishUnits = { day: 'd', week: 'wk', month: 'mo', year: 'yr' };

export function formatWorldAge(ticks: number, locale: string) {
  const days = ticks / ticksPerDay;
  const [unit, scale] = days >= 365 ? ['year', 365] as const : days >= 30 ? ['month', 30] as const
    : days >= 7 ? ['week', 7] as const : ['day', 1] as const;
  const amount = days / scale;
  return {
    compact: new Intl.Locale(locale).language === 'en'
      ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(amount)} ${englishUnits[unit]}`
      : new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 }).format(amount),
    // Keep the original in-game age, including fractional days down to a single tick.
    precise: new Intl.NumberFormat(locale, { style: 'unit', unit: 'day', unitDisplay: 'long', maximumFractionDigits: 6 }).format(days),
  };
}
