import { Fragment } from 'react';
import { followPageLink } from '../navigation';
import type { PublicPrivacyPolicy } from '../../scripts/legal-publication.mts';
import { aboutSectionPath } from './aboutRoutes';
import { interimPrivacySections } from './interimPrivacyNotice';

function PolicySections({ sections }: { sections: readonly {
  heading: string;
  paragraphs: readonly string[];
  links?: readonly { label: string; href: string }[];
}[] }) {
  return <article aria-labelledby="about-page-title">
    {sections.map(({ heading, paragraphs, links }, index) => <section key={index}>
      <h2>{heading}</h2>
      {paragraphs.map((paragraph, paragraphIndex) => <p key={paragraphIndex}>{paragraph}</p>)}
      {links && <ul>{links.map(({ label, href }) => <li key={href}><a href={href}>{label}</a></li>)}</ul>}
    </section>)}
  </article>;
}

function PrivacyEmailLink({ parts }: { parts: readonly [string, string] }) {
  const email = parts.join('@');
  return <a href={`mailto:${email}`}>{email}</a>;
}

const countryList = new Intl.ListFormat('en-US', { type: 'conjunction' });

export function PrivacyPolicy({ policy }: { policy: PublicPrivacyPolicy }) {
  if (policy.status === 'pending-approval') {
    const operator = policy.interimOperator;
    return <div lang="en">
      <section>
        <h2 className="about-subtitle">Operator and privacy inquiries</h2>
        {operator ? <dl>
          <dt>Company</dt>
          <dd>{operator.legalName}</dd>
          <dt>Correspondence address</dt>
          <dd>{operator.correspondenceAddress}</dd>
          <dt>Countries of operation</dt>
          <dd>{countryList.format(operator.operationCountries)}</dd>
          <dt>Privacy inquiries</dt>
          <dd><PrivacyEmailLink parts={operator.emailParts} /></dd>
        </dl> : <p>A private contact for privacy inquiries is still being confirmed.</p>}
      </section>
      <PolicySections sections={interimPrivacySections} />
    </div>;
  }

  const { controller, contact } = policy;
  const effectiveDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })
    .format(new Date(policy.effectiveDate + 'T00:00:00Z'));
  const entityType = controller.entityType === 'individual' ? 'Individual' : 'Organization';
  const disclosures = [
    ['Data controller', controller.legalName],
    ['Entity type', [entityType, controller.legalForm].filter(Boolean).join(', ')],
    ['Registration', [controller.registrationRegion, controller.registrationCountry].filter(Boolean).join(', ')],
    ['Registration ID', controller.registrationId],
    ['Countries of operation', countryList.format(controller.operationCountries)],
    ['Correspondence address', controller.correspondenceAddress],
    ['Representative', controller.representative],
    ['Data protection officer', controller.dataProtectionOfficerContact],
  ];

  return <div lang="en">
    <p>Version {policy.version} · Effective date <time dateTime={policy.effectiveDate}>{effectiveDate}</time></p>
    <dl>{disclosures.map(([label, value]) => value && <Fragment key={label}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </Fragment>)}</dl>
    <PolicySections sections={policy.sections} />
    <section>
      <h2 className="about-subtitle">Privacy requests</h2>
      <ul>
        {contact.emailParts && <li><PrivacyEmailLink parts={contact.emailParts} /></li>}
        {contact.requestUrl && <li><a href={contact.requestUrl}>Privacy request form</a></li>}
        {contact.discord && <li>
          <a href={contact.discord.serverUrl}>Discord server</a>
          <p>{contact.discord.privateInstructions}</p>
        </li>}
      </ul>
      <p><a href={aboutSectionPath('contact')} onClick={followPageLink}>Contact</a></p>
    </section>
  </div>;
}
