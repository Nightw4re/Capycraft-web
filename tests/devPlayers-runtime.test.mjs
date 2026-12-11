import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { build, createServer } from 'vite';
import { openBuiltPage } from './fixtures/builtSite.mjs';

test('a fresh Vite process uses the opted-in .env.local players across the home page', async t => {
  const flag = 'CAPYCRAFT_DEV_MOCK_PLAYERS';
  const original = process.env[flag];
  const env = await mkdtemp(join(tmpdir(), 'capycraft-vite-fixtures-'));
  const localSettings = join(env, '.env.local');
  await writeFile(localSettings, `${flag}=1\n`);
  t.after(async () => {
    if (original === undefined) delete process.env[flag];
    else process.env[flag] = original;
    await rm(env, { recursive: true, force: true });
  });
  delete process.env[flag];
  process.loadEnvFile(localSettings);
  const vite = await createServer({ logLevel: 'error', optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  let browser;
  let closed = false;
  t.after(async () => { await browser?.close(); if (!closed) await vite.close(); });
  await vite.listen(0);
  const address = vite.httpServer.address();
  assert.ok(address && typeof address !== 'string');
  const viteOrigin = `http://127.0.0.1:${address.port}`;
  const get = path => fetch(viteOrigin + path, {
    headers: { Connection: 'close' }, signal: AbortSignal.timeout(8000),
  }).catch(error => { throw new Error(`${path}: ${error.cause?.code ?? error.message}`, { cause: error }); });
  const supporters = await get('/api/supporters').then(response => response.json());
  const directory = await get('/api/servers').then(response => response.json());
  const names = ['drairs', 'nightware6', 'nugwa'];
  assert.deepEqual([...supporters.showcase].sort(), names);
  assert.ok(directory.servers.length);
  const responses = new Map([
    ['/api/supporters', { json: supporters }],
    ['/api/servers', { json: directory }],
  ]);
  await Promise.all([
    ...directory.servers.flatMap(({ alias }) => [
      `/api/players?server=${alias}&online=1`,
      `/api/players?server=${alias}&roster=1`,
      `/api/leaderboard?server=${alias}&category=achievements`,
      `/api/leaderboard?server=${alias}&category=quests`,
    ]).map(async path => {
      const response = await get(path);
      assert.equal(response.status, 200);
      responses.set(path, { json: await response.json() });
    }),
    ...names.map(async name => {
      const response = await get(`/api/players?profile=1&skin=${name}`);
      assert.equal(response.status, 200);
      responses.set('skin:' + name, { contentType: 'image/png',
        headers: { 'X-Minecraft-Skin-Model': response.headers.get('X-Minecraft-Skin-Model') },
        body: Buffer.from(await response.arrayBuffer()) });
    }),
  ]);
  await vite.close();
  closed = true;

  // Replay responses from the running development plugin through the normal
  // frontend, independently of the dev transform cache and external services.
  const result = await build({ logLevel: 'error', define: {
    'import.meta.env.DEV': 'true', 'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': 'undefined',
    __CAPYCRAFT_DEV_MOCK_PLAYERS__: 'true',
  }, build: { write: false } });
  const [bundle] = Array.isArray(result) ? result : [result];
  const files = new Map(bundle.output.map(file => [file.fileName, file.type === 'asset' ? file.source : file.code]));
  browser = await chromium.launch();
  const loadedSkins = new Set();
  const page = await openBuiltPage(browser, t, '/?lang=en&portraitRenderer=2d', {
    viewport: { width: 1440, height: 1000 },
    loadFile: async name => {
      if (name === 'favicon.png') return readFile(new URL('../public/favicon.png', import.meta.url));
      const body = files.get(name);
      return typeof body === 'string' ? body : body ? Buffer.from(body) : '';
    },
    beforeNavigate: page => page.addInitScript(() => {
      // Isolate data rendering from the scenery's decode/entrance timing.
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function () {
        return this.closest('.scene-entrance') && this.loading !== 'lazy' ? Promise.resolve() : decode.call(this);
      };
      window.showedPortraitPlaceholder = false;
      new MutationObserver(changes => {
        for (const { addedNodes } of changes) for (const node of addedNodes) {
          if (node instanceof Element && (node.matches('.player-portrait-placeholder')
            || node.querySelector('.player-portrait-placeholder'))) window.showedPortraitPlaceholder = true;
        }
      }).observe(document, { childList: true, subtree: true });
    }),
    live: socket => socket.onMessage(message => {
      if (JSON.parse(message).directory === 'subscribe') socket.send(JSON.stringify({ type: 'servers', ...directory }));
    }),
    api: (url, request) => {
      if (url.pathname === '/api/donations') return { json: {
        monthlyCost: 160, currency: 'USD', costLabel: '', covered: 40, carriedOver: 0, donateUrl: null,
      } };
      const skin = url.searchParams.get('skin')?.toLowerCase();
      if (url.pathname === '/api/players' && skin && responses.has('skin:' + skin)) {
        if (request.resourceType() === 'fetch') loadedSkins.add(skin);
        return responses.get('skin:' + skin);
      }
      return responses.get(url.pathname + url.search) ?? { status: 404 };
    },
  });
  const thanks = page.getByRole('region', { name: 'Thank you, Yuzu Club!' });
  try {
    for (const name of names) {
      await expect(thanks.getByRole('listitem').filter({ hasText: name })).toBeVisible({ timeout: 15_000 });
    }
  } catch (error) {
    t.diagnostic(await page.locator('#root').evaluate(node => JSON.stringify({
      excerpt: node.textContent.slice(0, 400), inert: node.querySelector('.scene-entrance')?.inert,
      supporterRows: node.querySelectorAll('.donation-thanks li').length,
    })));
    throw error;
  }
  const overview = page.getByRole('region', { name: 'Server overview' });
  const expanded = overview.getByRole('article').filter({ has: page.locator('button[aria-expanded="true"]') }).first();
  const roster = expanded.getByRole('region', { name: 'Online players' });
  const ranks = expanded.getByRole('region', { name: 'Player leaderboard' });
  for (const name of names) {
    await expect(roster.getByRole('link', { name: new RegExp(name, 'i') })).toHaveCount(1);
    await expect(ranks.getByRole('link', { name: new RegExp(name, 'i') })).toHaveCount(2);
  }
  const showcase = page.getByRole('region', { name: 'Yuzu Club', exact: true });
  await expect(showcase.getByRole('button')).toHaveCount(1);
  await expect(showcase.locator('.player-portrait-label')).toHaveText(['Nugwa', 'nightware6', 'drairs']);
  await expect(showcase.locator('.player-dashboard-preview')).not.toHaveAttribute('data-wide-formation', 'true');
  await expect(showcase.locator('canvas')).toHaveCount(2);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => [...loadedSkins].sort(), { timeout: 20_000 }).toEqual(names);
  await expect(showcase.locator('.player-portrait-name')).toHaveText('nightware6', { timeout: 26_000 });
  await expect(showcase.locator('.player-portrait-label')).toHaveCount(0);
  assert.equal(await page.evaluate(() => window.showedPortraitPlaceholder), false);
  for (const width of [1440, 1120, 800]) {
    await page.setViewportSize({ width, height: 1000 });
    const grid = expanded.locator('.server-card-stats');
    await expect(grid.locator(':scope > div')).toHaveCount(6);
    const geometry = await grid.evaluate(element => ({
      fits: element.scrollWidth <= element.clientWidth,
      heights: [...new Set([...element.children].map(cell => cell.getBoundingClientRect().height))],
    }));
    assert.ok(geometry.fits, `statistics fit at ${width}px`);
    assert.equal(geometry.heights.length, 1);
  }
});
