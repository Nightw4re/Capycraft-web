import { useEffect, useId, useState } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { ProfileAvatar } from '../auth/ProfileAvatar';
import { siteUpdates } from '../locales/siteUpdates';
import { isShowcaseHost, showcaseHost } from '../portrait/showcaseHost';
import { paymentMethods, type DonationSummary } from '../donations.mts';
import type { SupporterProfile } from '../supporters.mts';
import { ContributionDialog } from './ContributionDialog';
import { InfoPanel } from './InfoPanel';
import { useSupporters, YuzuIcon } from './YuzuBadge';
import './donation-panel.css';

export type { DonationSummary } from '../donations.mts';

export function isDonationSummary(value: unknown): value is DonationSummary {
  const v = value as Partial<DonationSummary> | null;
  return !!v && typeof v.monthlyCost === 'number' && v.monthlyCost > 0 && typeof v.covered === 'number' &&
    typeof v.carriedOver === 'number' && typeof v.currency === 'string' && typeof v.costLabel === 'string' &&
    (v.donateUrl === null || typeof v.donateUrl === 'string');
}

/** Server-cost tracker. The fallback stays visible when its data is unavailable. */
export function DonationPanel({ initial }: { initial?: DonationSummary }) {
  const { text, language, displayLanguage } = usePreferences();
  const labels = siteUpdates(language);
  const [summary, setSummary] = useState<DonationSummary | null | undefined>(initial);
  const { thanks, profiles } = useSupporters();
  const [dialogOpen, setDialogOpen] = useState(false);
  const thanksId = useId();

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

  const format = (amount: number | undefined) => !summary || amount === undefined ? '—' :
    new Intl.NumberFormat(displayLanguage, {
      style: 'currency', currency: summary.currency, maximumFractionDigits: amount % 1 ? 2 : 0,
    }).format(amount);
  const percent = summary ? Math.min(100, Math.round(summary.covered / summary.monthlyCost * 100)) : null;
  const cost = format(summary?.monthlyCost);
  const thankYouProfiles: readonly SupporterProfile[] = profiles?.length ? profiles
    : thanks.map(name => ({ name, identity: 'clerk' }));
  const displayedProfiles: readonly SupporterProfile[] = [
    { name: showcaseHost.name, identity: 'minecraft' },
    ...thankYouProfiles.filter(({ name }) => !isShowcaseHost(name)),
  ];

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
      {summary === null && <p className="donation-progress-note">{text.supportUnavailable}</p>}
      </div>
      <p className="donation-no-perks">{text.supportNoPerks}</p>
      <p className="donation-no-perks">{text.supportRole}</p>
      <button className="donation-button" type="button" aria-haspopup="dialog" onClick={() => setDialogOpen(true)}>
        {labels.support}
      </button>
      {dialogOpen && <ContributionDialog payments={paymentMethods(summary?.payments, summary?.donateUrl)}
        preview={import.meta.env.DEV}
        paypalExampleFeeCents={summary?.paypalExampleFeeCents}
        revolutLogo={summary?.revolutLogo}
        onClose={() => setDialogOpen(false)} />}
      <section className="donation-thanks" aria-labelledby={thanksId}>
        <h3 id={thanksId}><YuzuIcon />{text.thanksTitle}</h3>
        <ul role="list">
          {displayedProfiles.map(({ name, identity, avatar }, index) =>
            <li key={`${identity}/${name}/${index}`}>
              <ProfileAvatar minecraft={identity === 'minecraft'} name={name} src={avatar}
                skinSrc={isShowcaseHost(name) ? showcaseHost.skin.href : undefined} />
              <span>{name}</span>
            </li>)}
        </ul>
      </section>
    </InfoPanel>
  );
}
