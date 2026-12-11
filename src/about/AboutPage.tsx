import { useLayoutEffect, useRef } from 'react';
import { DiscordInvite } from '../layout/DiscordInvite';
import { InfoPanel } from '../layout/InfoPanel';
import { PageLayout } from '../layout/PageLayout';
import { followPageLink } from '../navigation';
import { usePreferences } from '../PreferencesProvider';
import { aboutSectionPath, aboutSections, type AboutSection } from './aboutRoutes';
import { copyrightPolicy } from './copyrightPolicy';
import { TermsOfService } from './TermsOfService';
import { PrivacyPolicy } from './PrivacyPolicy';
import { ModLicensesPage } from './ModLicensesPage';
import { WyrdGames } from './WyrdGames';
import { privacyPolicyTitle } from './interimPrivacyNotice';
import { publicLegalConfig } from '../../.local-artifacts/legal-public.mts';
import './about.css';

export function AboutPage({ section }: { section: AboutSection }) {
  const { text, aboutText } = usePreferences();
  const heading = useRef<HTMLHeadingElement>(null);
  const previousSection = useRef(section);

  useLayoutEffect(() => {
    if (previousSection.current === section) return;
    previousSection.current = section;
    heading.current?.closest('main')?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [section]);

  return <div className="about-page">
    <PageLayout>
      <nav className="about-navigation" aria-label={aboutText.navigation}>
        {aboutSections.map(entry =>
          <a key={entry} href={aboutSectionPath(entry)} aria-current={section === entry ? 'page' : undefined}
            onClick={followPageLink}>{aboutText.titles[entry]}</a>
        )}
      </nav>
      <InfoPanel>
        {section === 'copyright' ? <>
          <p className="info-panel-note">
            {aboutText.supportNotice}{' '}
            <a href={aboutSectionPath('contact')} onClick={followPageLink}>{aboutText.titles.contact}</a>
          </p>
          <article lang="en" aria-labelledby="copyright-policy-title">
            <h1 className="about-title" id="copyright-policy-title" ref={heading} tabIndex={-1}>{copyrightPolicy.title}</h1>
            {copyrightPolicy.sections.map(({ heading: title, blocks }) =>
              <section key={title}>
                <h2>{title}</h2>
                {blocks.map(block => typeof block === 'string'
                  ? <p key={block}>{block}</p>
                  : <ul key={block[0]}>{block.map(point => <li key={point}>{point}</li>)}</ul>
                )}
              </section>
            )}
          </article>
        </> : <>
          <h1 className="about-title" id="about-page-title" ref={heading} tabIndex={-1} lang={section === 'privacy' ? 'en' : undefined}>
            {section === 'privacy' ? privacyPolicyTitle : aboutText.titles[section]}
          </h1>
          {section === 'overview' && <>
            <p>{aboutText.introduction}</p>
            <p>{text.server}</p>
            <p>{text.communityLanguage}</p>
            <h2 className="about-subtitle">{text.about}</h2>
            <p className="info-panel-note">{text.officialMinecraftAccount}</p>
            <DiscordInvite />
          </>}
          {section === 'terms' && <TermsOfService />}
          {section === 'privacy' && <PrivacyPolicy policy={publicLegalConfig.privacyPolicy} />}
          {section === 'wyrd-games' && <WyrdGames />}
          {section === 'contact' && <>
            <p>{aboutText.contactInstructions}</p>
            <p>{aboutText.supportNotice}</p>
            <DiscordInvite />
          </>}
        </>}
        <ModLicensesPage active={section === 'licenses'} />
      </InfoPanel>
    </PageLayout>
  </div>;
}
