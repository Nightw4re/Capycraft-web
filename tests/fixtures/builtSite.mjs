import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export const origin = 'http://capycraft.test';
const dist = new URL('../../dist/', import.meta.url);

export async function openBuiltPage(browser, t, path, {
  api, viewport, live, hasTouch, beforeNavigate, loadFile = name => readFile(new URL(name, dist)),
} = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block', viewport, hasTouch });
  t.after(() => context.close());
  await context.routeWebSocket('**/api/live', live ?? (socket => socket.close()));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill(await api?.(url, route.request()) ?? { json: { servers: [] } });
    const name = url.pathname === '/' || url.pathname.startsWith('/about') ? 'index.html' : url.pathname.slice(1);
    if (!/^(?:index\.html|offline\.html|error\.html|favicon\.png|payment-logos\/revolut\.svg|assets\/[\w.-]+)$/.test(name)) {
      return route.fulfill({ status: 404 });
    }
    const type = name.endsWith('.html') ? 'text/html; charset=utf-8'
      : name.endsWith('.js') ? 'text/javascript; charset=utf-8' : name.endsWith('.css') ? 'text/css'
        : name.endsWith('.svg') ? 'image/svg+xml' : undefined;
    await route.fulfill({ body: await loadFile(name), contentType: type });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    const key = 'capycraft.preferences';
    const saved = localStorage.getItem(key);
    if (!saved) localStorage.setItem(key, JSON.stringify({ introAnimation: false }));
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await beforeNavigate?.(page);
  await page.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  return page;
}
