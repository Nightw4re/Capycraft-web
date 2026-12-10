import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { openBuiltPage, origin } from './fixtures/builtSite.mjs';

let browser;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function openPage(t, path) {
  return openBuiltPage(browser, t, path);
}

async function openLanguages(page, label) {
  await page.getByRole('button', { name: label, exact: true }).click();
  return page.getByRole('listbox');
}

async function waitForLanguage(page, language) {
  await page.locator(`html[lang="${language}"]`).waitFor();
}

test('Licences keeps open exact text and makes no duplicate requests when switching About sections', async t => {
  const license = 'Apache License\nVersion 2.0\n\n  Separate terms apply to the bundled artwork.\n';
  let requests = 0;
  const page = await openBuiltPage(browser, t, '/about/licenses?lang=en', { api: url => {
    if (url.pathname !== '/api/mod-licenses') return { json: { servers: [] } };
    requests++;
    return { json: { servers: [{ server: 'atm10', name: 'ATM10', mods: [
      { id: 'one', name: 'Example Mod', version: '2', licenses: ['MIT'], status: 'declared',
        declarationSources: ['NeoForge loader metadata'],
        documents: [{ entry: 'LICENSE', kind: 'license', scope: 'artifact', text: license, mismatch: 'Apache-2.0' }] },
      { id: 'two', name: 'Missing Mod', version: '4', licenses: ['MIT'], status: 'declared', documents: [] },
    ] }] } };
  } });
  await expect(page.getByText('Example Mod', { exact: true })).toBeVisible();
  await expect(page.getByText(/Possible mismatch/)).toBeVisible();
  await expect(page.getByText('Full license text unavailable.')).toBeVisible();
  await page.locator('summary').filter({ hasText: 'LICENSE' }).click();
  const pre = page.locator('.mod-license-list pre');
  await expect(pre).toHaveCount(1);
  assert.equal(await pre.textContent(), license);
  const element = await pre.elementHandle();
  await page.locator('.about-navigation').getByRole('link', { name: 'Terms of Service' }).click();
  await expect(pre).toBeHidden();
  assert.ok(await element.evaluate(node => node.isConnected));
  await page.locator('.about-navigation').getByRole('link', { name: 'Licences' }).click();
  await expect(pre).toBeVisible();
  assert.equal(requests, 1);
});

test('Licences keeps the Klingon credit and the updated language choices', async t => {
  const page = await openPage(t, '/about/licenses?lang=en');
  await page.getByRole('heading', { name: 'Licences', exact: true }).waitFor();
  const list = await openLanguages(page, 'Language: English');
  assert.equal(await list.getByRole('option').count(), 9);
  assert.equal(await list.getByRole('group').count(), 0);
  assert.deepEqual((await list.getByRole('option').allTextContents()).map(text => text.trim()),
    ['Čeština', 'Deutsch', 'English', 'Español', 'Français', 'Latviešu', 'tlhIngan Hol / Klingon', 'Українська', '日本語']);
  assert.equal(await list.getByRole('option', { name: 'Latviešu', exact: true }).locator('[data-flag="lv"]').count(), 1);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  const klingon = list.getByRole('option', { name: 'tlhIngan Hol / Klingon', exact: true });
  assert.equal(await klingon.locator('[data-flag="tlh"]').count(), 1);
  assert.equal(await klingon.evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('Enter');
  await waitForLanguage(page, 'tlh');
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'tlh');
  await page.goto(origin + '/about/licenses');
  await waitForLanguage(page, 'tlh');
  for (const language of ['en', 'cs', 'ja', 'uk', 'de', 'fr', 'es', 'lv', 'tlh']) {
    await page.goto(origin + '/about/licenses?lang=' + language);
    await waitForLanguage(page, language);
    const credit = page.getByRole('region', { name: 'Klingon (tlhIngan Hol)' });
    await credit.getByText(/unofficial fan translation/).waitFor();
    assert.equal(await credit.getByRole('link', { name: 'Klingon Language Institute' }).getAttribute('href'), 'https://www.kli.org/');
    assert.equal(await credit.getByRole('link', { name: 'New Klingon Words' })
      .getAttribute('href'), 'https://www.kli.org/about-klingon/new-klingon-words/');
    assert.equal(await page.getByText(/Eldamo/).count(), 0);
    assert.equal(await page.getByText('undefined', { exact: true }).count(), 0);
  }
});

test('language search filters native and English names and supports keyboard selection', async t => {
  const page = await openPage(t, '/about/licenses?lang=en');
  const list = await openLanguages(page, 'Language: English');
  const input = page.getByRole('searchbox', { name: 'Search languages' });
  assert.equal(await input.evaluate(element => element === document.activeElement), true);
  await input.fill('Esperanto');
  assert.equal(await list.getByRole('option').count(), 0);
  await page.getByRole('status').getByText('No matching languages').waitFor();
  await input.fill('japanese');
  assert.equal(await list.getByRole('option').count(), 1);
  await list.getByRole('option', { name: '日本語' }).waitFor();
  await input.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitForLanguage(page, 'ja');
  await page.getByRole('button', { name: /日本語/ }).click();
  assert.equal(await list.getByRole('option').count(), 9);
  assert.equal(await list.getByRole('option', { name: '日本語' }).getAttribute('aria-selected'), 'true');
});

test('standalone offline and error pages select and persist languages without a server', async t => {
  const page = await openPage(t, '/offline.html?lang=lv&intro=off');
  await page.getByRole('heading', { name: 'Serveris ir bezsaistē' }).waitFor();
  const list = await openLanguages(page, 'Valoda: Latviešu');
  assert.equal(await list.getByRole('option').count(), 9);
  const klingon = list.getByRole('option', { name: 'tlhIngan Hol / Klingon', exact: true });
  const flag = klingon.locator('[data-flag="tlh"]');
  assert.match(await flag.evaluate(el => getComputedStyle(el).backgroundImage), /data:image\/svg\+xml/);
  await klingon.click();
  await waitForLanguage(page, 'tlh');
  await page.getByRole('heading', { name: 'Server offline' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'tlh');
  await page.goto(origin + '/error.html?intro=off');
  await waitForLanguage(page, 'tlh');
  await page.getByRole('heading', { name: 'Something went wrong' }).waitFor();
  const languageButton = page.getByRole('button', { name: /tlhIngan Hol \/ Klingon/ });
  await languageButton.click();
  await page.getByRole('option', { name: 'Latviešu', exact: true }).click();
  await page.getByRole('heading', { name: 'Radās kļūda' }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'lv');
  await page.reload();
  await page.getByRole('heading', { name: 'Radās kļūda' }).waitFor();
  await page.goto(origin + '/offline.html?lang=qya&intro=off');
  await waitForLanguage(page, 'lv');
});
