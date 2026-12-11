import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import react from '@vitejs/plugin-react';
import { runnerImport } from 'vite';
import { createItemPages } from '../server/itemPages.mts';

const internalTechnologyNames = /\b(?:WebCraft|SQLite|Pterodactyl|Caddy|NeoForge|FTB|Vite|Node\.js|TCPShield)\b/i;

async function loadPrivacyRoute(privacyPolicy) {
  const entry = 'virtual:privacy-notice-test';
  const fixtures = new Map([
    ['\0privacy-notice-entry', `
      import { createElement } from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { AboutPage } from '/src/about/AboutPage.tsx';
      import { routeFromUrl } from '/src/navigation.ts';
      import { PreferencesProvider } from '/src/PreferencesProvider.tsx';
      import { languageOptions } from '/src/preferences.ts';
      export const locales = languageOptions.map(option => option.value);
      export function renderPrivacy(language) {
        const search = '?lang=' + language;
        const route = routeFromUrl('/about/privacy/' + search, () => false);
        if (route.page !== 'about' || route.section !== 'privacy') throw new Error('Privacy route is unavailable');
        return renderToStaticMarkup(createElement(PreferencesProvider, { addressWindow: { location: { search } } },
          createElement(AboutPage, { section: route.section })));
      }
    `],
    ['\0privacy-notice-settings', `export const publicLegalConfig = ${JSON.stringify({
      communityDiscordUrl: 'https://discord.gg/example-community', privacyPolicy,
    })};`],
    ['\0privacy-notice-style', 'export {};'],
    ['\0privacy-notice-image', 'export default "/example.svg";'],
  ]);
  const plugin = {
    name: 'privacy-notice-test-fixtures',
    enforce: 'pre',
    resolveId(source) {
      if (source === entry) return '\0privacy-notice-entry';
      if (source.endsWith('/.local-artifacts/legal-public.mts')) return '\0privacy-notice-settings';
      if (source.endsWith('.css')) return '\0privacy-notice-style';
      if (source.endsWith('.svg')) return '\0privacy-notice-image';
    },
    load(id) { return fixtures.get(id); },
  };
  const { module } = await runnerImport(entry, { configFile: false, plugins: [plugin, react()] });
  return module;
}

function policyMarkup(page) {
  assert.match(page, /<h1[^>]*lang="en"[^>]*>Privacy Policy<\/h1>/);
  assert.ok(page.includes('href="/about/privacy" aria-current="page"'));
  return page.slice(page.indexOf('<h1'));
}

test('the public interim privacy route is English in every site locale', async () => {
  const { locales, renderPrivacy } = await loadPrivacyRoute({ status: 'pending-approval' });
  const english = renderPrivacy('en');
  const notice = policyMarkup(english);
  assert.doesNotMatch(notice, /Interim privacy notice|The full Privacy Policy is under review/);
  for (const phrase of [
    'Connected servers can share Minecraft usernames', 'never signed up', 'Clerk', 'short-lived code in-game', 'Cloudflare',
    'life of the instance', 'intended to trigger removal', 'backup settings are still being verified',
    'rankings and gameplay statistics are public by default', 'without signing in', 'skin icons', 'achievements and completed quests',
    'online status, total play time, and the date and time a player was last seen', 'exact last-seen timestamps',
    'game mode, operator status or past Creative play', 'affected by Creative mode or operator privileges',
    'real-world identity', 'can still be personal information',
    'Public gameplay responses omit UUIDs, private account links',
    'standard contractual clauses', 'ask which safeguards apply',
    'Hiding advancements or quests removes the player from that leaderboard', 'Hiding other details does not affect leaderboards',
    'contact an administrator privately while signed in to the game', 'You do not need a website account to make a request',
    'administrator workflow to hide statistics is still planned', 'aged 13 and above', 'declare that you are 16 or older',
    'This is a self-declaration', 'Clerk is enabled, it can load before the age prompt',
  ]) {
    assert.ok(notice.includes(phrase), phrase);
  }
  assert.doesNotMatch(notice, /mailto:|discord\.gg|Maintainer draft|Effective date|(?:seven|7|90)[ -]days?\b/i);
  assert.doesNotMatch(notice, /calendar day based on UTC|Today, Yesterday or an older date/);
  assert.doesNotMatch(notice, internalTechnologyNames);
  for (const [url, label] of [
    ['https://clerk.com/legal/privacy', 'Clerk privacy notice'],
    ['https://www.cloudflare.com/privacypolicy/', 'Cloudflare privacy notice'],
    ['https://clerk.com/legal/dpa', 'Clerk data processing terms'],
    ['https://www.cloudflare.com/cloudflare-customer-dpa/', 'Cloudflare data processing terms'],
  ]) {
    assert.ok(notice.includes(`<a href="${url}">${label}</a>`), url);
  }
  assert.equal(locales.length, 9);
  for (const locale of locales) assert.equal(policyMarkup(renderPrivacy(locale)), notice, locale);
  assert.ok(renderPrivacy('cs').includes('Zásady ochrany soukromí'));
});

test('the full privacy draft uses technology-neutral wording', async () => {
  const draft = await readFile(new URL('../docs/privacy-policy-draft.md', import.meta.url), 'utf8');
  assert.doesNotMatch(draft, internalTechnologyNames);
  assert.match(draft, /\[Clerk privacy notice\]\(https:\/\/clerk\.com\/legal\/privacy\)/);
  assert.match(draft, /\[Cloudflare privacy notice\]\(https:\/\/www\.cloudflare\.com\/privacypolicy\/\)/);
  assert.match(draft, /\[Planned safeguard\. After implementation and verification, public last-seen information will show only a calendar day based on UTC\./);
});

test('the interim notice displays the authorized operator contact in every locale', async () => {
  const emailParts = ['privacy', 'example.test'];
  const { locales, renderPrivacy } = await loadPrivacyRoute({
    status: 'pending-approval',
    interimOperator: {
      legalName: 'Example Operator',
      correspondenceAddress: '1 Example Street',
      operationCountries: ['Example Country', 'Another Country'],
      emailParts,
    },
  });
  const notice = policyMarkup(renderPrivacy('en'));
  assert.match(notice, /Company<\/dt><dd>Example Operator/);
  assert.match(notice, /Correspondence address<\/dt><dd>1 Example Street/);
  assert.match(notice, /Example Country and Another Country/);
  const email = emailParts.join('@');
  assert.ok(notice.includes(`href="mailto:${email}">${email}</a>`));
  assert.doesNotMatch(notice, /Data controller<\/dt>|Registration ID|Effective date|still being confirmed/);
  for (const locale of locales) assert.equal(policyMarkup(renderPrivacy(locale)), notice, locale);
});

test('approved privacy disclosures, labels, date and links stay English in every locale', async () => {
  const emailParts = ['privacy', 'example.test'];
  const { locales, renderPrivacy } = await loadPrivacyRoute({
    status: 'published', version: 'example-1', effectiveDate: '2024-02-29',
    controller: { legalName: 'Example Operator', entityType: 'organization', operationCountries: ['Example Country'] },
    contact: { emailParts },
    sections: [{ heading: 'Example notice', paragraphs: ['Example approved English text.'] }],
  });
  const policy = policyMarkup(renderPrivacy('en'));
  assert.match(policy, /Effective date <time date[Tt]ime="2024-02-29">February 29, 2024/);
  assert.match(policy, /Data controller<\/dt><dd>Example Operator/);
  assert.ok(policy.includes(`href="mailto:${emailParts.join('@')}"`));
  assert.doesNotMatch(policy, /Interim privacy notice|Correspondence address/);
  for (const locale of locales) assert.equal(policyMarkup(renderPrivacy(locale)), policy, locale);
});

test('privacy stays outside generated sitemaps and crawl rules allow the edge directive', async () => {
  const readCatalog = async () => Buffer.from(JSON.stringify({ version: 1, items: [{ id: 'minecraft:stone', name: 'Stone' }] }));
  const handle = createItemPages(['example'], readCatalog, async () => '');
  const request = path => ({ method: 'GET', url: path, headers: { host: 'capycraft.example' } });
  const fetchText = path => new Promise(resolve => {
    const response = { writeHead(status) { assert.equal(status, 200); return this; }, end: resolve };
    assert.equal(handle(request(path), response, path), true);
  });
  const privacyPath = '/about/privacy';
  assert.equal(handle(request(privacyPath), {}, privacyPath), false);
  const sitemap = await fetchText('/sitemap.xml');
  const items = await fetchText('/sitemap-items-example-1.xml');
  const robots = await fetchText('/robots.txt');
  assert.match(sitemap, /\/sitemap-items-example-1\.xml/);
  assert.match(items, /minecraft/);
  for (const xml of [sitemap, items]) assert.ok(!xml.includes(privacyPath));
  assert.doesNotMatch(robots, /Disallow:/i);
  const shell = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(shell, /noindex/i);
});
