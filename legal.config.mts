import type { LegalConfig } from './scripts/legal-publication.mts';

// The operator authorized the interim disclosure. Controller verification and
// full-policy approval are separate decisions.
export const legalConfig: LegalConfig = {
  communityDiscordUrl: 'https://discord.gg/qsggTTjKE8',
  controller: {
    confirmed: false,
    legalName: 'WYRD Corporation',
    entityType: 'organization',
    legalForm: null,
    registrationCountry: null,
    registrationRegion: null,
    registrationId: null,
    operationCountries: ['United States', 'Japan'],
    correspondenceAddress: '1309 Coffeen Avenue, STE 1200, Sheridan, Wyoming 82801, United States',
    representative: null,
    dataProtectionOfficerContact: null,
  },
  privacyContact: {
    discordServerUrl: null,
    discordPrivateInstructions: null,
    emailParts: ['info', 'wyrdcorp.com'],
    requestUrl: null,
  },
  privacyPolicy: {
    status: 'pending-approval',
    interimOperatorApproved: true,
    version: null,
    approvedVersion: null,
    effectiveDate: null,
    approvedSections: null,
  },
};
