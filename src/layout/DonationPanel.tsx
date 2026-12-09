import { useEffect, useId, useState } from 'react';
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

/** Server-cost tracker. The fallback stays visible when its data is unavailable. */
export function DonationPanel({ initial }: { initial?: DonationSummary }) {
  const { text, displayLanguage } = usePreferences();
  const [summary, setSummary] = useState<DonationSummary | null | undefined>(initial);
  const { thanks } = useSupporters();
  const [previewThanks, setPreviewThanks] = useState<string[]>([]);
  const thanksId = useId();
  const auth = useAccountAuth();
  const discordName = auth.signedIn ? auth.discordUsername : undefined;

  useEffect(() => {
    if (initial) return;
    const controller = new AbortController();
    fetch('/api/donations', { signal: controller.signal })
      .then(response => response.ok ? response.json() : undefined)
      .then(data => {
        if (!controller.signal.aborted) setSummary(isDonationSummary(data) ? data : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSummary(null);
      });
    return () => controller.abort();
  }, [initial]);

  useEffect(() => {
    if (!import.meta.env.DEV || thanks.length) return;
    const loadPreview = import.meta.glob<unknown>('/data/supporter-thanks-preview.json', { import: 'default' })
      ['/data/supporter-thanks-preview.json'];
    let active = true;
    void loadPreview?.().then(names => {
      if (active && Array.isArray(names) && names.every(name => typeof name === 'string')) setPreviewThanks(names);
    }).catch(() => {});
    return () => { active = false; };
  }, [thanks.length]);

  if (summary === undefined) return null;
  const format = (amount: number | undefined) => !summary || amount === undefined ? '—' :
    new Intl.NumberFormat(displayLanguage, {
      style: 'currency', currency: summary.currency, maximumFractionDigits: amount % 1 ? 2 : 0,
    }).format(amount);
  const percent = summary ? Math.min(100, Math.round(summary.covered / summary.monthlyCost * 100)) : null;
  const cost = format(summary?.monthlyCost);
  const thankYouNames = thanks.length ? thanks : previewThanks;

  return (
    <InfoPanel title={text.supportTitle} accentHeading>
      <p className="donation-intro">{text.supportIntro(summary?.costLabel ?? '', cost)}</p>
      <div className="donation-progress">
        <div className="donation-progress-figures">
          <strong>{text.supportProgress(format(summary?.covered), cost)}</strong>
          <span>{percent === null ? '—' : `${percent}%`}</span>
        </div>
        {summary ? <div className="donation-progress-track" role="progressbar" aria-label={text.supportProgressLabel}
          aria-valuemin={0} aria-valuemax={summary.monthlyCost} aria-valuenow={Math.min(summary.covered, summary.monthlyCost)}
          aria-valuetext={`${percent}%`}>
          <div className="donation-progress-fill" style={{ inlineSize: `${percent}%` }} />
        </div> : <div className="donation-progress-track" aria-hidden="true" />}
        {summary && summary.carriedOver > 0 && <p className="donation-progress-note">{text.supportCarried(format(summary.carriedOver))}</p>}
        {!summary && <p className="donation-progress-note">{text.supportUnavailable}</p>}
      </div>
      <p className="donation-no-perks">{text.supportNoPerks}</p>
      <p className="donation-no-perks">{text.supportRole}</p>
      {(!summary || summary.donateUrl) ? <div className="donation-action">
        <p className="donation-claim">{discordName
          ? text.supportClaimNamed('\u0000').split('\u0000').flatMap((part, i) => i ? [<strong key={i}>{discordName}</strong>, part] : [part])
          : text.supportClaim}</p>
        <div className="donation-buttons">
          {summary?.donateUrl
            ? <a className="donation-button" href={summary.donateUrl} target="_blank" rel="noopener noreferrer">{text.supportDonate}</a>
            : <button className="donation-button" type="button" disabled>{text.supportDonate}</button>}
          {summary?.donateUrl
            ? <a className="donation-button" href={revolutDonateUrl} target="_blank" rel="noopener noreferrer">{text.supportDonateRevolut}</a>
            : <button className="donation-button" type="button" disabled>{text.supportDonateRevolut}</button>}
        </div>
      </div> : <p className="donation-progress-note">{text.supportSoon}</p>}
      <section className="donation-thanks" aria-labelledby={thanksId}>
        <h3 id={thanksId}><YuzuIcon />{text.thanksTitle}</h3>
        {thankYouNames.length > 0 && <ul role="list">{thankYouNames.map(name => <li key={name}>{name}</li>)}</ul>}
      </section>
    </InfoPanel>
  );
}
