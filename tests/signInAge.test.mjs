import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const origin = 'http://capycraft.test';
const preferenceKey = 'capycraft.hideSignInAgeDialog';
const signIn = 'Sign in';
const declaration = 'I am 16 or older — Sign in';
const confirm = 'I confirm that I am 16 or older and wish to sign in.';
let browser;
let fixture;
let fixtureCss;

const clerk = `
  window.clerkOpens = 0;
  window.profileOpens = 0;
  export const ClerkProvider = ({ children }) => children;
  const signedIn = () => location.search.includes('session=existing');
  const demo = () => new URLSearchParams(location.search).get('demoLogin');
  const getToken = async () => signedIn() ? 'fixture-token' : null;
  export const useAuth = () => ({ sessionId: signedIn() ? 'existing' : undefined, getToken });
  export const useUser = () => ({ isLoaded: true, isSignedIn: signedIn(),
    user: signedIn() ? { fullName: 'Clerk Name', username: demo() === 'clerk' ? '.nightware' : undefined,
      hasImage: true, imageUrl: '/avatar.png',
      externalAccounts: demo() === 'discord' ? [{ provider: 'discord', username: '.nightware' }] : [],
    } : undefined,
  });
  export const useClerk = () => ({
    openSignIn() { window.clerkOpens++; },
    openUserProfile() { window.profileOpens++; },
  });
`;
before(async () => {
  const result = await build({
    configFile: false, logLevel: 'silent', publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production'), 'import.meta.env.DEV': 'true',
      __CAPYCRAFT_DEV_MOCK_PLAYERS__: 'true' },
    plugins: [{
      name: 'sign-in-age-fixture',
      enforce: 'pre',
      resolveId(source) {
        if (source === '@clerk/react') return '\0@clerk/react';
      },
      load(id) {
        if (id === '\0@clerk/react') return clerk;
      },
    }, react()],
    build: { write: false, lib: { entry: 'tests/fixtures/signInAge.tsx', name: 'AgeFixture', formats: ['iife'] } },
  });
  const output = Array.isArray(result) ? result[0].output : result.output;
  fixture = output.find(asset => asset.type === 'chunk').code;
  fixtureCss = output.find(asset => asset.fileName.endsWith('.css')).source;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); });

async function openPage(t, path = '/?lang=en', api = () => ({ status: 404 })) {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.routeWebSocket('**/api/live', socket => socket.close());
  await context.route(origin + '/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) return route.fulfill(api(url, route.request()));
    if (url.pathname === '/fixture.css') return route.fulfill({ contentType: 'text/css', body: fixtureCss });
    const script = url.pathname === '/fixture.js';
    return route.fulfill(script
      ? { contentType: 'application/javascript; charset=utf-8', body: fixture }
      : { contentType: 'text/html; charset=utf-8', body: '<!doctype html><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>' });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => t.diagnostic(error.message));
  await page.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  return page;
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const opens = page => page.evaluate(() => window.clerkOpens);
const stored = page => page.evaluate(key => localStorage.getItem(key), preferenceKey);

test('demo Yuzu badge is limited to the signed-in .nightware login', async t => {
  for (const login of ['clerk', 'discord', 'other']) {
    const page = await openPage(t, `/?lang=en&session=existing&demoLogin=${login}`);
    const trigger = button(page, 'Clerk Name');
    const badge = trigger.locator('.yuzu-avatar-badge');
    await expect(badge).toHaveCount(login === 'other' ? 0 : 1);
    await trigger.click();
    await expect(page.locator('.header-account-yuzu')).toHaveCount(login === 'other' ? 0 : 1);
  }
});

test('a shared device defaults to asking for each sign-in', async t => {
  const page = await openPage(t);
  for (const count of [1, 2]) {
    await button(page, signIn).click();
    const dialog = page.getByRole('dialog', { name: 'Confirm your age' });
    assert.equal(await dialog.getByRole('checkbox').isChecked(), false);
    assert.equal(await dialog.getByRole('link', { name: 'Terms of Service' }).getAttribute('href'), '/about/terms');
    assert.equal(await dialog.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href'), '/about/privacy');
    assert.equal(await opens(page), count - 1);
    await button(page, confirm).click();
    assert.equal(await opens(page), count);
    assert.equal(await stored(page), null);
  }
});

test('the closed account trigger loads the selected skin and its chevron follows the menu', async t => {
  const skin = await readFile(new URL('../assets/nightware6-56ec53e9f367.png', import.meta.url));
  const page = await openPage(t, '/?lang=en&session=existing', url => {
    if (url.pathname === '/api/account') return { json: {
      servers: [], links: [], profile: 'minecraft', minecraftName: 'nightware6', globalPrivacy: { enabled: false, hidden: [] },
    } };
    if (url.pathname === '/api/players' && url.searchParams.get('skin') === 'nightware6') {
      return { contentType: 'image/png', body: skin };
    }
    return { status: 404 };
  });
  await page.setViewportSize({ width: 320, height: 800 });
  const trigger = button(page, 'nightware6');
  const arrow = trigger.locator('.header-picker-arrow');
  const menu = page.locator('.header-account-menu');
  await expect(menu).toHaveCount(0);
  await expect(trigger.locator('.online-player-face')).toHaveAttribute('loading', 'eager');
  await expect(trigger.locator('.online-player-head')).toHaveAttribute('data-loaded', 'true');
  await expect(arrow).toBeVisible();
  const direction = () => arrow.evaluate(node => getComputedStyle(node).transform);
  const closed = await direction();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.locator('.online-player-head')).toHaveAttribute('data-loaded', 'true');
  assert.notEqual(await direction(), closed);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  assert.equal(await direction(), closed);
});

test('sign-in menu and account manager share the profile, visibility and server privacy settings', async t => {
  const icon = 'data:image/png;base64,' + (await readFile(new URL('../public/favicon.png', import.meta.url))).toString('base64');
  const servers = Array.from({ length: 11 }, (_, i) => ({
    alias: i === 0 ? 'atm10' : i === 10 ? 'evo2' : `extra-${i}`,
    name: i === 0 ? 'All the Mods 10' : i === 10 ? 'FTB Evolution 2' : `Additional server ${i}`,
    status: 'ready', tabs: [], logo: i === 0 ? undefined : icon,
  }));
  const uuid = 'bb019a8e-de4b-4674-a886-70188c2f4c3b';
  const secondUuid = '1f79b823-0381-40a5-9db5-024789411eaf';
  const account = {
    servers: servers.map(server => server.alias), minecraftName: 'CanonicalName', profile: 'clerk', yuzu: true, showInThanks: true,
    links: [{ server: 'atm10', uuid, name: 'CanonicalName' }],
    identities: [{ uuid, name: 'CanonicalName', displayEligible: true,
      globalPrivacy: { enabled: false, hidden: [] },
      instances: servers.map(({ alias }) => ({ server: alias, recognized: alias === 'atm10', hidden: alias === 'evo2' ? ['inventory'] : [] })) },
    { uuid: secondUuid, name: 'AnotherPlayer', displayEligible: true, globalPrivacy: { enabled: false, hidden: [] },
      instances: servers.map(({ alias }) => ({ server: alias, recognized: false, hidden: [] })) }],
    globalPrivacy: { enabled: false, hidden: [] },
  };
  const mutations = [];
  const page = await openPage(t, '/?lang=en&session=existing', (url, request) => {
    if (url.pathname === '/api/servers') return { json: { servers } };
    if (url.pathname === '/api/account') {
      if (request.method() === 'GET') return { json: account };
      const body = request.postDataJSON();
      mutations.push(body);
      if (body.profile) {
        account.profile = body.profile;
        account.profileUuid = body.uuid;
      }
      if (body.globalPrivacy) Object.assign(account.globalPrivacy, body.globalPrivacy);
      if (typeof body.showInThanks === 'boolean') account.showInThanks = body.showInThanks;
      if (body.showcaseUuid) account.showcaseUuid = body.showcaseUuid;
      if (body.unlink) {
        account.identities = account.identities.filter(identity => identity.uuid !== body.unlink);
        if (account.showcaseUuid === body.unlink) delete account.showcaseUuid;
      }
      return { json: account };
    }
    return { status: 404 };
  });
  await button(page, 'Clerk Name').click();
  const menu = page.locator('.header-account-menu');
  await expect(menu.getByText('Clerk Name', { exact: true })).toHaveCount(1);
  await expect(menu.getByText(/thank you for supporting the server/i)).toBeVisible();
  assert.deepEqual(await menu.getByRole('button').allTextContents(),
    ['Manage Clerk account', 'Manage Capycraft account', 'Sign out of Capycraft']);
  await menu.getByRole('button', { name: 'Manage Capycraft account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Manage Capycraft account' });
  await page.setViewportSize({ width: 556, height: 714 });
  const bounds = await dialog.boundingBox();
  const tabs = dialog.getByRole('tablist', { name: 'Manage Capycraft account' });
  assert.ok(await tabs.evaluate(row =>
    row.scrollWidth <= row.clientWidth && new Set([...row.children].map(tab => tab.getBoundingClientRect().top)).size === 1));
  const avatarSize = () => page.locator('.header-sign-in-trigger .profile-avatar').evaluate(avatar =>
    [avatar.offsetWidth, avatar.offsetHeight, getComputedStyle(avatar).borderWidth]);
  const clerkSize = await avatarSize();
  assert.ok(clerkSize[0] > 0 && clerkSize[0] === clerkSize[1] && clerkSize[2] === '1px');
  const minecraftRadio = dialog.getByRole('radio', { name: 'CanonicalName' });
  await minecraftRadio.focus();
  await page.keyboard.press('Space');
  await expect(minecraftRadio).toBeChecked();
  await expect(dialog.getByRole('group', { name: 'Confirm your age' })).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Show me on the thank-you list' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Show me on the thank-you list' })).not.toBeChecked();
  const showcaseChoice = dialog.getByRole('combobox', { name: 'Yuzu Club showcase character' });
  await expect(showcaseChoice).toHaveCount(0);
  await dialog.getByRole('tab', { name: 'Minecraft accounts' }).click();
  assert.deepEqual(await dialog.boundingBox(), bounds);
  await showcaseChoice.selectOption(secondUuid);
  await expect(showcaseChoice).toHaveValue(secondUuid);
  await expect(showcaseChoice).toBeEnabled();
  const list = dialog.getByRole('tablist', { name: 'Minecraft server' });
  await expect(list.getByRole('tab')).toHaveCount(11);
  const firstTab = list.getByRole('tab', { name: 'All the Mods 10' });
  await expect(firstTab.locator('img')).toHaveAttribute('src', '/favicon.png');
  await expect(firstTab).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'Scroll server tabs right' }).click();
  await expect.poll(() => list.evaluate(strip => strip.scrollLeft)).toBeGreaterThan(0);
  await expect(firstTab).toHaveAttribute('aria-selected', 'true');
  await firstTab.focus();
  await page.keyboard.press('End');
  const evo2 = list.getByRole('tab', { name: 'FTB Evolution 2' });
  await expect(evo2).toHaveAttribute('aria-selected', 'true');
  await expect(evo2.locator('img')).toHaveAttribute('src', icon);
  await expect(dialog.getByText('Awaiting a trusted player record.', { exact: false })).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Inventory' })).toBeChecked();
  const global = dialog.getByRole('checkbox', { name: 'Use shared privacy settings for all linked accounts and servers' });
  await global.click();
  await expect(list).toHaveCount(0);
  await expect(showcaseChoice).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Minecraft accounts: CanonicalName' })).toHaveCount(0);
  assert.deepEqual(await dialog.boundingBox(), bounds);
  await expect(dialog.getByRole('checkbox', { name: 'Inventory' })).not.toBeChecked();
  await global.click();
  await expect(evo2).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('checkbox', { name: 'Inventory' })).toBeChecked();
  const linkMore = dialog.getByRole('button', { name: 'Link Minecraft account' });
  await expect(linkMore).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Minecraft accounts: CanonicalName' }).click();
  const otherIdentity = dialog.getByRole('listbox', { name: 'Minecraft accounts' })
    .getByRole('option', { name: 'AnotherPlayer' });
  await expect(otherIdentity.locator('.profile-avatar')).toHaveCount(1);
  await otherIdentity.click();
  await expect(dialog.getByRole('checkbox', { name: 'Inventory' })).not.toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Unlink', exact: true })).toHaveCount(0);
  await dialog.getByRole('tab', { name: 'Linked Accounts' }).click();
  assert.deepEqual(await dialog.boundingBox(), bounds);
  await expect(linkMore).toBeEnabled();
  const unlinkAction = dialog.getByRole('listitem').filter({ hasText: 'AnotherPlayer' })
    .getByRole('button', { name: 'Unlink', exact: true });
  const confirmation = page.getByRole('dialog', { name: 'Unlink Minecraft account?' });
  await unlinkAction.click();
  await confirmation.getByRole('button', { name: 'Close' }).click();
  assert.ok(!mutations.some(body => body.unlink));
  await unlinkAction.click();
  await confirmation.getByRole('button', { name: 'Unlink account' }).click();
  await dialog.getByRole('tab', { name: 'Minecraft accounts', exact: true }).click();
  await expect(dialog.getByRole('button', { name: /^Minecraft accounts:/ })).toHaveCount(0);
  await expect(showcaseChoice).toHaveCount(0);
  await expect(evo2).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('checkbox', { name: 'Inventory' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(button(page, 'CanonicalName')).toBeVisible();
  assert.deepEqual(await avatarSize(), clerkSize);
  assert.deepEqual(mutations, [
    { profile: 'minecraft', uuid }, { showInThanks: false }, { showcaseUuid: secondUuid },
    { globalPrivacy: { enabled: true } }, { globalPrivacy: { enabled: false } },
    { unlink: secondUuid },
  ]);
});

test('inline age settings save the device preference and policy links close account settings without reloading', async t => {
  const page = await openPage(t, '/?lang=en&session=existing', url => url.pathname === '/api/account'
    ? { json: { servers: [], links: [], profile: 'clerk', globalPrivacy: { enabled: false, hidden: [] } } }
    : { status: 404 });
  const initialUrl = page.url();
  const settings = page.getByRole('dialog', { name: 'Manage Capycraft account' });
  const age = settings.getByRole('group', { name: 'Confirm your age' });
  const rememberAge = age.getByRole('checkbox');
  const confirmAge = age.getByRole('button', { name: 'I confirm I am 16 or older.' });
  await page.evaluate(() => { window.ageReviewNavigationTest = 'same document'; });
  for (const [label, path] of [['Terms of Service', '/about/terms'], ['Privacy Policy', '/about/privacy']]) {
    await button(page, 'Clerk Name').click();
    await button(page, 'Manage Capycraft account').click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await rememberAge.check();
    await age.getByRole('link', { name: label }).click();
    await expect(page).toHaveURL(origin + path);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    assert.equal(await page.evaluate(() => window.ageReviewNavigationTest), 'same document');
    assert.equal(await stored(page), null);
    assert.equal(await opens(page), 0);
    await page.goBack();
    await expect(page).toHaveURL(initialUrl);
  }
  await button(page, 'Clerk Name').click();
  await button(page, 'Manage Capycraft account').click();
  await expect(rememberAge).not.toBeChecked();
  await rememberAge.check();
  await confirmAge.click();
  await expect(age.getByRole('status')).toHaveText('Age confirmation preference saved for this device.');
  assert.equal(await stored(page), '1');
  await settings.getByRole('tab', { name: 'Minecraft accounts' }).click();
  await settings.getByRole('tab', { name: 'General settings' }).click();
  await expect(rememberAge).toBeChecked();
  await rememberAge.uncheck();
  await confirmAge.click();
  assert.equal(await stored(page), null);
  assert.equal(await opens(page), 0);
});

test('Cancel and Escape discard the checkbox selection and start no authentication', async t => {
  const page = await openPage(t);
  for (const dismiss of [() => button(page, 'Cancel').click(), () => page.keyboard.press('Escape')]) {
    await button(page, signIn).click();
    await page.getByRole('checkbox').check();
    await dismiss();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(await opens(page), 0);
    assert.equal(await stored(page), null);
  }
});

test('a remembered choice only changes the label and can be reset', async t => {
  const page = await openPage(t);
  await button(page, signIn).click();
  await page.getByRole('checkbox').check();
  await button(page, confirm).click();
  assert.equal(await stored(page), '1');
  await page.reload();
  assert.equal(await stored(page), '1');
  await button(page, 'Request sign-in').waitFor();
  assert.equal(await page.locator('.header-sign-in-trigger').getAttribute('aria-label'), declaration);
  await button(page, declaration).waitFor();
  assert.equal(await opens(page), 0);
  await button(page, declaration).click();
  assert.equal(await opens(page), 1);
  await button(page, 'Request sign-in').click();
  await button(page, confirm).waitFor();
  assert.equal(await opens(page), 1);
  await button(page, 'Cancel').click();
  await button(page, 'Show age confirmation again').click();
  assert.equal(await stored(page), null);
  await button(page, signIn).click();
  assert.equal(await page.getByRole('checkbox').isChecked(), false);
});

test('provider entry blocks unsolicited modal and ticket parameters and preserves sessions', async t => {
  const page = await openPage(t, '/?lang=en&__clerk_modal_state=direct&__clerk_ticket=ticket&__clerk_invitation_token=invite');
  assert.equal(new URL(page.url()).search, '?lang=en');
  await button(page, 'Request sign-in').click();
  assert.equal(await opens(page), 0);
  await button(page, confirm).click();
  await page.goto(origin + '/?lang=en&__clerk_modal_state=return');
  assert.ok(new URL(page.url()).searchParams.has('__clerk_modal_state'));
  await page.reload();
  assert.equal(new URL(page.url()).search, '?lang=en');
  await page.goto(origin + '/?lang=en&session=existing&__clerk_handshake=existing');
  await button(page, 'Request sign-in').click();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await opens(page), 0);
  assert.ok(new URL(page.url()).searchParams.has('__clerk_handshake'));
});
