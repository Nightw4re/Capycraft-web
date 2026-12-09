import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from '@playwright/test';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const origin = 'http://capycraft.test';
const preferenceKey = 'capycraft.hideSignInAgeDialog';
const signIn = 'Sign in';
const declaration = 'I am 16 or older — Sign in';
const confirm = 'I confirm that I am 16 or older and wish to sign in.';
let browser;
let fixture;

const clerk = `
  window.clerkOpens = 0;
  window.profileOpens = 0;
  export const ClerkProvider = ({ children }) => children;
  export const useAuth = () => ({ sessionId: location.search.includes('session=existing') ? 'existing' : undefined });
  export const useUser = () => ({ isLoaded: true, isSignedIn: location.search.includes('session=existing') });
  export const useClerk = () => ({
    openSignIn() { window.clerkOpens++; },
    openUserProfile() { window.profileOpens++; },
  });
`;
before(async () => {
  const result = await build({
    configFile: false, logLevel: 'silent', publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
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
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); });

async function openPage(t, path = '/?lang=en') {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route(origin + '/**', route => {
    const script = new URL(route.request().url()).pathname === '/fixture.js';
    return route.fulfill(script
      ? { contentType: 'application/javascript; charset=utf-8', body: fixture }
      : { contentType: 'text/html; charset=utf-8', body: '<div id="root"></div><script src="/fixture.js"></script>' });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => t.diagnostic(error.message));
  await page.goto(origin + path);
  return page;
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const opens = page => page.evaluate(() => window.clerkOpens);
const stored = page => page.evaluate(key => localStorage.getItem(key), preferenceKey);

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
