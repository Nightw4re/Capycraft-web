import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium } from '@playwright/test';

const origin = 'http://capycraft.test';
const dist = new URL('../dist/', import.meta.url);
const preferenceKey = 'capycraft.preferences';
let browser;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function openPage(t, path) {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.routeWebSocket('**/api/live', socket => socket.close());
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { servers: [] } });
    const name = url.pathname.startsWith('/about') ? 'index.html' : url.pathname.slice(1);
    if (!/^(?:index\.html|offline\.html|error\.html|assets\/[\w.-]+)$/.test(name)) {
      return route.fulfill({ status: 404 });
    }
    const type = name.endsWith('.html') ? 'text/html; charset=utf-8'
      : name.endsWith('.js') ? 'text/javascript; charset=utf-8' : name.endsWith('.css') ? 'text/css' : undefined;
    await route.fulfill({ body: await readFile(new URL(name, dist)), contentType: type });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.addInitScript(key => {
    const saved = localStorage.getItem(key);
    if (!saved) localStorage.setItem(key, JSON.stringify({ introAnimation: false }));
  }, preferenceKey);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(origin + path);
  return page;
}

async function openLanguages(page, label) {
  await page.getByRole('button', { name: label, exact: true }).click();
  return page.getByRole('listbox');
}

async function waitForLanguage(page, language) {
  await page.locator(`html[lang="${language}"]`).waitFor();
}

test('Licences keeps the Klingon credit and the updated language choices', async t => {
  const page = await openPage(t, '/about/licenses?lang=en');
  await page.getByRole('heading', { name: 'Licences', exact: true }).waitFor();
  const list = await openLanguages(page, 'Language: English');
  assert.equal(await list.getByRole('option').count(), 9);
  assert.equal(await list.getByRole('group').count(), 0);
  assert.deepEqual((await list.getByRole('option').allTextContents()).map(text => text.trim()),
    ['Čeština', 'Deutsch', 'English', 'Español', 'Français', 'Latviešu', 'tlhIngan Hol / Klingon', 'Українська', '日本語']);
  assert.equal(await list.getByRole('option', { name: 'Latviešu', exact: true }).locator('[data-flag="lv"]').count(), 1);
  await page.keyboard.press('End');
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
