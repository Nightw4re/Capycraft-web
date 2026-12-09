type EmailParts = readonly [localPart: string, domain: string];
type EntityType = 'individual' | 'organization';
type PolicySection = { heading: string; paragraphs: readonly string[] };

export type LegalConfig = {
  communityDiscordUrl: string;
  controller: {
    confirmed: boolean;
    legalName: string | null;
    entityType: EntityType | null;
    legalForm: string | null;
    registrationCountry: string | null;
    registrationRegion: string | null;
    registrationId: string | null;
    operationCountries: readonly string[];
    correspondenceAddress: string | null;
    representative: string | null;
    dataProtectionOfficerContact: string | null;
  };
  privacyContact: {
    discordServerUrl: string | null;
    discordPrivateInstructions: string | null;
    emailParts: EmailParts | null;
    requestUrl: string | null;
  };
  privacyPolicy: {
    status: 'pending-approval' | 'published';
    interimOperatorApproved?: boolean;
    version: string | null;
    approvedVersion: string | null;
    effectiveDate: string | null;
    approvedSections: readonly PolicySection[] | null;
  };
};

type InterimOperator = {
  legalName: string;
  correspondenceAddress: string;
  operationCountries: readonly string[];
  emailParts: EmailParts;
};

export type PublicPrivacyPolicy = { status: 'pending-approval'; interimOperator?: InterimOperator } | {
  status: 'published';
  version: string;
  effectiveDate: string;
  sections: readonly PolicySection[];
  controller: {
    legalName: string;
    entityType: EntityType;
    legalForm?: string;
    registrationCountry?: string;
    registrationRegion?: string;
    registrationId?: string;
    operationCountries: readonly string[];
    correspondenceAddress?: string;
    representative?: string;
    dataProtectionOfficerContact?: string;
  };
  contact: {
    discord?: { serverUrl: string; privateInstructions: string };
    emailParts?: EmailParts;
    requestUrl?: string;
  };
};

export type PublicLegalConfig = {
  communityDiscordUrl: string;
  privacyPolicy: PublicPrivacyPolicy;
};

function text(value: string | null | undefined) {
  return value?.trim() || undefined;
}

function httpsUrl(value: string | undefined, field: string) {
  if (!value) return undefined;
  const url = URL.canParse(value) && new URL(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password) {
    throw new Error(`Legal configuration requires a public HTTPS URL for ${field}.`);
  }
  return value;
}

function discordUrl(value: string | undefined, field: string) {
  const link = httpsUrl(value, field);
  if (!link || /^(discord\.gg|discord\.com)$/.test(new URL(link).hostname)) return link;
  throw new Error(`Legal configuration requires a Discord URL for ${field}.`);
}

function validEmailParts(parts: EmailParts | null): EmailParts | undefined {
  if (!parts) return undefined;
  const [localPart, domain] = parts;
  if (parts.length !== 2 || !/^[a-z0-9._+-]+$/i.test(localPart)
    || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)) {
    throw new Error('Public privacy disclosures require a valid privacy email split into local part and domain.');
  }
  return [localPart, domain];
}

function assertSplitEmail(config: PublicLegalConfig, emailParts: EmailParts | undefined) {
  if (emailParts && JSON.stringify(config).toLowerCase().includes(emailParts.join('@').toLowerCase())) {
    throw new Error('Use emailParts as the only source of the privacy email address.');
  }
}

export function projectPublicLegalConfig(config: LegalConfig): PublicLegalConfig {
  const communityDiscordUrl = discordUrl(text(config.communityDiscordUrl), 'communityDiscordUrl');
  if (!communityDiscordUrl) throw new Error('Legal configuration requires communityDiscordUrl.');
  const { controller, privacyContact, privacyPolicy } = config;
  if (privacyPolicy.status !== 'published') {
    if (privacyPolicy.interimOperatorApproved !== true) {
      return { communityDiscordUrl, privacyPolicy: { status: 'pending-approval' } };
    }

    const legalName = text(controller.legalName);
    const correspondenceAddress = text(controller.correspondenceAddress);
    const operationCountries = controller.operationCountries.map(country => country.trim());
    const emailParts = validEmailParts(privacyContact.emailParts);
    if (!legalName || !correspondenceAddress || !operationCountries.length || operationCountries.some(country => !country) || !emailParts) {
      throw new Error('Interim privacy disclosure requires the operator name, correspondence address, operating countries and email.');
    }
    const publicConfig: PublicLegalConfig = {
      communityDiscordUrl,
      privacyPolicy: {
        status: 'pending-approval',
        interimOperator: { legalName, correspondenceAddress, operationCountries, emailParts },
      },
    };
    assertSplitEmail(publicConfig, emailParts);
    return publicConfig;
  }

  const version = text(privacyPolicy.version);
  if (!version || version !== text(privacyPolicy.approvedVersion)) {
    throw new Error('Privacy publication requires explicit approval for the configured version.');
  }
  if (controller.confirmed !== true) throw new Error('Privacy publication requires confirmed controller and contact disclosures.');

  const effectiveDate = text(privacyPolicy.effectiveDate);
  const date = effectiveDate ? new Date(effectiveDate + 'T00:00:00Z') : undefined;
  if (!effectiveDate || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || !date || Number.isNaN(date.getTime())
    || date.toISOString().slice(0, 10) !== effectiveDate) {
    throw new Error('Privacy publication requires a valid explicit effective date (YYYY-MM-DD).');
  }

  const legalName = text(controller.legalName);
  const { entityType } = controller;
  const operationCountries = controller.operationCountries.map(country => country.trim());
  if (!legalName || (entityType !== 'individual' && entityType !== 'organization')
    || !operationCountries.length || operationCountries.some(country => !country)) {
    throw new Error('Privacy publication requires the official controller name, entity type and countries of actual operation.');
  }
  const registrationCountry = text(controller.registrationCountry);
  const registrationRegion = text(controller.registrationRegion);
  const registrationId = text(controller.registrationId);
  if (!registrationCountry && (registrationRegion || registrationId)) {
    throw new Error('Privacy publication requires a registration country when disclosing a registration region or ID.');
  }

  const serverUrl = discordUrl(text(privacyContact.discordServerUrl), 'privacyContact.discordServerUrl');
  const privateInstructions = text(privacyContact.discordPrivateInstructions);
  if (Boolean(serverUrl) !== Boolean(privateInstructions)) {
    throw new Error('A published Discord privacy contact requires its server URL and confirmed private instructions.');
  }
  const discord = serverUrl && privateInstructions ? { serverUrl, privateInstructions } : undefined;
  const requestUrl = httpsUrl(text(privacyContact.requestUrl), 'privacyContact.requestUrl');
  const emailParts = validEmailParts(privacyContact.emailParts);
  if (!discord && !emailParts && !requestUrl) throw new Error('Privacy publication requires a confirmed private contact channel.');

  const sections = privacyPolicy.approvedSections?.map(({ heading, paragraphs }) => ({
    heading: heading.trim(),
    paragraphs: paragraphs.map(paragraph => paragraph.trim()),
  }));
  if (!sections?.length || sections.some(({ heading, paragraphs }) =>
    !heading || !paragraphs.length || [heading, ...paragraphs].some(value => !value || /[\[\]]/.test(value)))) {
    throw new Error('Privacy publication requires approved policy sections without draft placeholders.');
  }

  const publicConfig: PublicLegalConfig = {
    communityDiscordUrl,
    privacyPolicy: {
      status: 'published',
      version,
      effectiveDate,
      sections,
      controller: {
        legalName,
        entityType,
        legalForm: text(controller.legalForm),
        registrationCountry,
        registrationRegion,
        registrationId,
        operationCountries,
        correspondenceAddress: text(controller.correspondenceAddress),
        representative: text(controller.representative),
        dataProtectionOfficerContact: text(controller.dataProtectionOfficerContact),
      },
      contact: { discord, emailParts, requestUrl },
    },
  };
  assertSplitEmail(publicConfig, emailParts);
  return publicConfig;
}
