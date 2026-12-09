import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectPublicLegalConfig, type LegalConfig } from '../scripts/legal-publication.mts';

function approvedFixture(): LegalConfig {
  return {
    communityDiscordUrl: 'https://discord.gg/example-community',
    controller: {
      confirmed: true, legalName: 'Example Operator', entityType: 'organization', legalForm: null,
      registrationCountry: null, registrationRegion: null, registrationId: null,
      operationCountries: ['Example Country'], correspondenceAddress: null, representative: null,
      dataProtectionOfficerContact: null,
    },
    privacyContact: {
      emailParts: ['requests', 'example.test'], discordServerUrl: null, discordPrivateInstructions: null, requestUrl: null,
    },
    privacyPolicy: {
      status: 'published', version: 'example-1', approvedVersion: 'example-1', effectiveDate: '2024-02-29',
      approvedSections: [{ heading: 'Example notice', paragraphs: ['Example approved policy text.'] }],
    },
  };
}

test('pending status only publishes the shared community invite, even with filled fields', () => {
  const config = approvedFixture();
  config.privacyPolicy.status = 'pending-approval';
  assert.deepEqual(projectPublicLegalConfig(config), {
    communityDiscordUrl: config.communityDiscordUrl,
    privacyPolicy: { status: 'pending-approval' },
  });
});

test('interim authorization exposes only the supplied operator details and leaves the full policy pending', () => {
  const config = approvedFixture();
  config.controller.confirmed = false;
  config.controller.correspondenceAddress = '1 Example Street';
  config.controller.registrationId = 'registration-test';
  config.privacyPolicy.status = 'pending-approval';
  config.privacyPolicy.approvedVersion = null;
  config.privacyPolicy.interimOperatorApproved = true;
  assert.deepEqual(projectPublicLegalConfig(config).privacyPolicy, {
    status: 'pending-approval',
    interimOperator: {
      legalName: config.controller.legalName,
      correspondenceAddress: config.controller.correspondenceAddress,
      operationCountries: config.controller.operationCountries,
      emailParts: config.privacyContact.emailParts,
    },
  });

  config.controller.correspondenceAddress = null;
  assert.throws(() => projectPublicLegalConfig(config), /Interim privacy disclosure requires/);
  config.controller.correspondenceAddress = '1 Example Street';
  config.privacyPolicy.status = 'published';
  assert.throws(() => projectPublicLegalConfig(config), /explicit approval/);
});

test('publication requires matching version approval and confirmed disclosures', () => {
  const config = approvedFixture();
  config.privacyPolicy.approvedVersion = null;
  assert.throws(() => projectPublicLegalConfig(config), /explicit approval/);
  config.privacyPolicy.approvedVersion = config.privacyPolicy.version;
  config.controller.confirmed = false;
  assert.throws(() => projectPublicLegalConfig(config), /confirmed controller and contact/);
  config.controller.confirmed = true;
  config.controller.legalName = '  ';
  assert.throws(() => projectPublicLegalConfig(config), /official controller name/);
});

test('publication rejects invalid dates, unfinished policy text and missing or incomplete contacts', () => {
  const config = approvedFixture();
  config.privacyPolicy.effectiveDate = '2025-02-29';
  assert.throws(() => projectPublicLegalConfig(config), /effective date/);
  config.privacyPolicy.effectiveDate = '2024-02-29';
  config.privacyPolicy.approvedSections = [{ heading: 'Example notice', paragraphs: ['[Pending input]'] }];
  assert.throws(() => projectPublicLegalConfig(config), /draft placeholders/);
  config.privacyPolicy.approvedSections = approvedFixture().privacyPolicy.approvedSections;
  config.privacyContact.emailParts = null;
  assert.throws(() => projectPublicLegalConfig(config), /confirmed private contact/);
  config.privacyContact.discordServerUrl = 'https://discord.gg/example-privacy';
  assert.throws(() => projectPublicLegalConfig(config), /confirmed private instructions/);
  config.privacyContact.discordPrivateInstructions = 'Example private instructions.';
  config.privacyContact.requestUrl = 'https://user:password@example.test';
  assert.throws(() => projectPublicLegalConfig(config), /public HTTPS URL/);
  config.privacyContact.requestUrl = null;
  assert.equal(projectPublicLegalConfig(config).privacyPolicy.status, 'published');
});

test('the public projection omits unset and unknown fields and keeps email in two pieces', () => {
  const config = approvedFixture();
  Object.assign(config.controller, { internalOnly: 'private-test-field' });
  Object.assign(config.privacyContact, { internalOnly: 'private-test-field' });
  Object.assign(config.privacyPolicy.approvedSections![0], { internalOnly: 'private-test-field' });
  const serialized = JSON.stringify(projectPublicLegalConfig(config));
  assert.doesNotMatch(serialized, /internalOnly|private-test-field|correspondenceAddress|registrationCountry|requestUrl|approvedVersion/);
  assert.ok(serialized.includes(JSON.stringify(config.privacyContact.emailParts)));
  const address = config.privacyContact.emailParts!.join('@');
  assert.ok(!serialized.includes(address));
  config.privacyPolicy.approvedSections = [{ heading: 'Example notice', paragraphs: [address] }];
  assert.throws(() => projectPublicLegalConfig(config), /emailParts as the only source/);
});
