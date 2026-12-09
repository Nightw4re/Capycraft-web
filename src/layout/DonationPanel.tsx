import { useEffect, useState } from 'react';
import { useAccountAuth } from '../auth/accountAuth';
import { usePreferences } from '../PreferencesProvider';
import { InfoPanel } from './InfoPanel';
import { useSupporters, YuzuIcon } from './YuzuBadge';
import './donation-panel.css';

/** Fitz's Revolut.me page, offered beside the PayPal link from /api/donations. */
export const revolutDonateUrl = 'https://revolut.me/nugwa628';

export type DonationSummary = {
  month: string;
  monthlyCost: number;
  currency: string;
  costLabel: string;
  received: number;
  carriedOver: number;
  covered: number;
  donateUrl: string | null;
};

export function isDonationSummary(value: unknown): value is DonationSummary {
  const v = value as Partial<DonationSummary> | null;
  return !!v && typeof v.monthlyCost === 'number' && v.monthlyCost > 0 && typeof v.covered === 'number' &&
    typeof v.carriedOver === 'number' && typeof v.currency === 'string' && typeof v.costLabel === 'string' &&
    (v.donateUrl === null || typeof v.donateUrl === 'string');
}

/** Server-cost tracker; renders nothing until /api/donations is configured. */
export function DonationPanel({ initial }: { initial?: DonationSummary }) {
  const { text, language } = usePreferences();
  const [summary, setSummary] = useState<DonationSummary | undefined>(initial);
  const { thanks } = useSupporters();
  const auth = useAccountAuth();
  const discordName = auth.signedIn ? auth.discordUsername : undefined;

  useEffect(() => {
    if (initial) return;
    const controller = new AbortController();
    fetch('/api/donations', { signal: controller.signal })
      .then(response => response.ok ? response.json() : undefined)
      .then(data => { if (isDonationSummary(data)) setSummary(data); })
      .catch(() => {});
    return () => controller.abort();
  }, [initial]);

  if (!summary) return null;

  const format = (amount: number) => new Intl.NumberFormat(language, {
    style: 'currency', currency: summary.currency, maximumFractionDigits: amount % 1 ? 2 : 0,
  }).format(amount);
  const percent = Math.min(100, Math.round(summary.covered / summary.monthlyCost * 100));
  const cost = format(summary.monthlyCost);

  return (
    <InfoPanel title={text.supportTitle}>
      <p>{text.supportIntro(summary.costLabel, cost)}</p>
      <div className="donation-progress">
        <div className="donation-progress-figures">
          <strong>{text.supportProgress(format(summary.covered), cost)}</strong>
          <span>{percent}%</span>
        </div>
        <div className="donation-progress-track" role="progressbar" aria-label={text.supportProgressLabel}
          aria-valuemin={0} aria-valuemax={summary.monthlyCost} aria-valuenow={Math.min(summary.covered, summary.monthlyCost)}
          aria-valuetext={`${percent}%`}>
          <div className="donation-progress-fill" style={{ inlineSize: `${percent}%` }} />
        </div>
        {summary.carriedOver > 0 && <p className="donation-progress-note">{text.supportCarried(format(summary.carriedOver))}</p>}
      </div>
      <p className="donation-no-perks">{text.supportNoPerks}</p>
      <p className="donation-no-perks">{text.supportRole}</p>
      {summary.donateUrl && <p className="donation-claim">{discordName
        ? text.supportClaimNamed('\u0000').split('\u0000').flatMap((part, i) => i ? [<strong key={i}>{discordName}</strong>, part] : [part])
        : text.supportClaim}</p>}
      {summary.donateUrl
        ? <div className="donation-buttons">
          <a className="donation-button" href={summary.donateUrl} target="_blank" rel="noopener noreferrer">{text.supportDonate}</a>
          <a className="donation-button" href={revolutDonateUrl} target="_blank" rel="noopener noreferrer">{text.supportDonateRevolut}</a>
        </div>
        : <p className="donation-progress-note">{text.supportSoon}</p>}
      {thanks.length > 0 && <div className="donation-thanks">
        <h3><YuzuIcon />{text.thanksTitle}</h3>
        <ul>{thanks.map(name => <li key={name}>{name}</li>)}</ul>
      </div>}
    </InfoPanel>
  );
}
