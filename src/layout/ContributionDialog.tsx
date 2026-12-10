import { useState } from 'react';
import { useAccountAuth } from '../auth/accountAuth';
import { usePreferences } from '../PreferencesProvider';
import { siteUpdates } from '../locales/siteUpdates';
import { paymentServices, paypalContributionExample, revolutLogoPath, type PaymentMethods, type PaymentService } from '../donations.mts';
import { SiteDialog } from './SiteDialog';

type ParticipationStep = 'support' | 'reference' | 'signInStep' | 'linkStep' | 'visibilityStep';
const participationSteps: readonly ParticipationStep[] = ['support', 'reference', 'signInStep', 'linkStep', 'visibilityStep'];
type StepIllustration = { src: string; alt: string; width: number; height: number };
const participationIllustrations: Partial<Record<ParticipationStep, readonly StepIllustration[]>> = {};

export function YuzuParticipationSteps({ illustrations = participationIllustrations }: {
  illustrations?: Partial<Record<ParticipationStep, readonly StepIllustration[]>>;
} = {}) {
  const { language } = usePreferences();
  const labels = siteUpdates(language);
  return <ol className="yuzu-participation-steps">
    {participationSteps.map(step => <li key={step}>{labels[step]}
      {!!illustrations[step]?.length && <div className="yuzu-step-illustrations">
        {illustrations[step]?.map(({ src, alt, width, height }) =>
          <img key={src} src={src} alt={alt} width={width} height={height} loading="lazy" />)}
      </div>}
    </li>)}
  </ol>;
}

const services = Object.keys(paymentServices) as PaymentService[];
const paypalMark = 'https://www.paypalobjects.com/webstatic/mktg/logo/pp_cc_mark_37x23.jpg';
const revolutMark = '/payment-logos/revolut.svg';

function PaymentMethodMark({ service, source }: { service: PaymentService; source?: string }) {
  const [failedSource, setFailedSource] = useState<string>();
  return source && failedSource !== source
    ? <img className="contribution-mark" data-service={service} src={source} width={37}
        height={service === 'revolut' ? 32 : 23} referrerPolicy="no-referrer"
        alt="" onError={() => setFailedSource(source)} />
    : <svg className="contribution-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={service === 'revolut' ? 'M4 8h16l-4-4M20 16H4l4 4' : 'M4 5h16v14H4ZM4 10h16m-12 5h5'} />
      </svg>;
}

export function ContributionDialog({ payments, preview = false, paypalExampleFeeCents, revolutLogo, onClose }: {
  payments: PaymentMethods; preview?: boolean; paypalExampleFeeCents?: number; revolutLogo?: string; onClose: () => void;
}) {
  const auth = useAccountAuth();
  const { language, displayLanguage, text } = usePreferences();
  const [info, setInfo] = useState<PaymentService>();
  const labels = siteUpdates(language);
  const usd = new Intl.NumberFormat(displayLanguage, { style: 'currency', currency: 'USD', currencyDisplay: 'code' });
  const example = paypalContributionExample(paypalExampleFeeCents);
  const amount = usd.format(example.amount);
  const descriptions = {
    paypal: [labels.paypalFees, labels.paypalExample.replaceAll('{amount}', amount)
      .replace('{fee}', usd.format(example.fee)).replace('{received}', usd.format(example.received))],
    revolut: [labels.revolutFees, labels.revolutExample.replaceAll('{amount}', amount)],
  } satisfies Record<PaymentService, [summary: string, example: string]>;

  return <><SiteDialog title={labels.support} onClose={onClose} className="contribution-dialog">
    <p className="donation-claim">{labels.reference}
      {auth.signedIn && auth.discordUsername && <> <strong>{auth.discordUsername}</strong></>}
    </p>
    <ul className="contribution-methods" role="list">
      {services.map(service => {
        const { name } = paymentServices[service];
        const url = preview ? null : payments[service];
        const mark = service === 'paypal' ? paypalMark : revolutLogoPath(revolutLogo) ?? revolutMark;
        return <li key={service}>
          <h3><PaymentMethodMark service={service} source={mark} />{name}</h3>
          <button type="button" className="contribution-help" aria-label={`${name} · ${text.information}`}
            aria-haspopup="dialog" onClick={() => setInfo(service)}>?</button>
          {url ? <a className="donation-button" href={url} target="_blank" rel="noopener noreferrer">
            {labels.continuePayment.replace('{service}', name)}
          </a> : !preview && <span>{labels.paymentUnavailable}</span>}
        </li>;
      })}
    </ul>
    <details><summary>{labels.help}</summary><YuzuParticipationSteps /></details>
  </SiteDialog>
  {info && <SiteDialog title={`${paymentServices[info].name} · ${text.information}`} onClose={() => setInfo(undefined)}
    className="contribution-fees">
    {descriptions[info].map(description => <p key={description}>{description}</p>)}
  </SiteDialog>}
  </>;
}
