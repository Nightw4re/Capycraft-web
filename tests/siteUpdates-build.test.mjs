import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { build } from 'vite';
import { openBuiltPage } from './fixtures/builtSite.mjs';

const servers = [{
  alias: 'atm10', name: 'All the Mods 10', status: 'ready', tabs: ['players', 'achievements', 'quests'],
  worldGameTimeTicks: 14_421_600, totalUptimeSeconds: 86400, performance: { tps: 20, mspt: 17, msptP95: 35 },
}, { alias: 'evo2', name: 'FTB Evolution 2', status: 'ready', tabs: ['players', 'achievements'],
  address: 'evo2.example.test:25565', motd: 'A new world awaits', modpack: { name: 'Evolution', version: '2' } }];
const paypal = 'https://paypal.me/example';
const revolut = 'https://revolut.me/example';
const paypalMark = 'https://www.paypalobjects.com/webstatic/mktg/logo/pp_cc_mark_37x23.jpg';
const revolutMark = '/payment-logos/revolut.svg';
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

function openHome(t, viewport, loadFile, hasTouch) {
  const requests = [];
  const subscriptions = new Map();
  let connection;
  const live = socket => {
    connection = socket;
    socket.onMessage(message => {
      const request = JSON.parse(message);
      if (request.directory === 'subscribe') socket.send(JSON.stringify({ type: 'servers', servers }));
      if (request.players && request.concurrent) subscriptions.set(request.players, request.subscription);
    });
  };
  const sendRoster = (server, name) => connection.send(JSON.stringify({
    type: 'players', subscription: subscriptions.get(server), server,
    roster: { status: 'ready', players: [{ name, pingMillis: 20 }] },
  }));
  const api = url => {
    requests.push(url);
    if (url.pathname === '/api/servers') return { json: { servers } };
    if (url.pathname === '/api/players' && url.searchParams.has('online')) {
      return { json: { status: 'ready', players: [{ name: 'ExamplePlayer', displayName: 'Capy ExamplePlayer', pingMillis: 20 }] } };
    }
    if (url.pathname === '/api/leaderboard') return { json: { scores: [{ player: 'ExamplePlayer', completed: 10 }] } };
    if (url.pathname === '/api/donations') return { json: {
      monthlyCost: 160, currency: 'USD', costLabel: '', covered: 40, carriedOver: 0,
      donateUrl: null, payments: { paypal, revolut }, paypalExampleFeeCents: 71,
    } };
    if (url.pathname === '/api/supporters' && !url.search) return { json: {
      thanks: ['ExamplePlayer'], players: { atm10: ['exampleplayer'] },
      profiles: [{ name: 'ExamplePlayer', identity: 'minecraft' }], showcase: [],
    } };
    return { status: 404 };
  };
  return openBuiltPage(browser, t, '/?lang=en', { api, viewport, live, loadFile, hasTouch })
    .then(page => ({ page, requests, subscriptions, sendRoster }));
}

test('overview reserves the collapsed card header while its directory is loading', async t => {
  const directory = Promise.withResolvers();
  let directoryRequests = 0;
  const page = await openBuiltPage(browser, t, '/?lang=en', {
    viewport: { width: 1440, height: 900 }, live: () => {},
    api: url => {
      if (url.pathname !== '/api/servers') return { status: 404 };
      directoryRequests++;
      return directory.promise;
    },
  });
  const overview = page.getByRole('region', { name: 'Server overview' });
  const skeleton = overview.locator('.server-card-skeleton');
  await expect(skeleton).toBeVisible();
  const logoHeight = card => card.locator('.server-card-logo').evaluate(logo => logo.offsetHeight);
  const placeholderHeight = await logoHeight(skeleton);
  await expect(skeleton.locator('.server-card-stats')).toHaveCount(0);
  directory.resolve({ json: { servers } });
  const card = overview.getByRole('article', { name: 'All the Mods 10' });
  await expect(card).toBeVisible();
  await expect(card.locator('.server-card-logo img')).toHaveAttribute('src', '/favicon.png');
  assert.equal(await logoHeight(card), placeholderHeight);
  assert.equal(directoryRequests, 1);
});

test('home renders one full overview and requests its details once across viewport changes', async t => {
  const { page, requests } = await openHome(t, { width: 390, height: 844 });
  const main = page.getByRole('main');
  const overview = main.getByRole('region', { name: 'Server overview' });
  const expanded = overview.getByRole('article', { name: 'All the Mods 10' });
  await expect(expanded.getByRole('link', { name: 'Capy ExamplePlayer' })).toHaveCount(1);
  const rankings = expanded.getByRole('region', { name: 'Player leaderboard' });
  await expect(rankings.getByRole('link', { name: 'ExamplePlayer' })).toHaveCount(2);

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(main.locator('article.server-card')).toHaveCount(servers.length);
    await expect(overview.getByRole('article')).toHaveCount(servers.length);
    await expect(expanded.locator('.server-card-stats > div')).toHaveCount(6);
  }

  const calls = requests.filter(url => url.pathname === '/api/leaderboard'
    || (url.pathname === '/api/players' && url.searchParams.has('online')));
  assert.deepEqual(calls.map(url => [url.pathname, url.searchParams.get('server'), url.searchParams.get('category')])
    .sort(), [
    ['/api/leaderboard', 'atm10', 'achievements'],
    ['/api/leaderboard', 'atm10', 'quests'],
    ['/api/players', 'atm10', null],
  ]);
  assert.ok(requests.filter(url => url.pathname === '/api/servers').length <= 1);
});

test('collapsed overview cards retain their description and address and hide the statistics', async t => {
  const { page } = await openHome(t, { width: 1280, height: 900 });
  const card = page.getByRole('region', { name: 'Server overview' }).getByRole('article', { name: 'FTB Evolution 2' });
  const disclosure = card.getByRole('button', { name: /FTB Evolution 2 · Players/ });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  const connection = card.getByRole('group', { name: 'Server address' });
  await expect(connection.getByText('evo2.example.test:25565', { exact: true })).toBeVisible();
  await expect(card.getByText('A new world awaits')).toBeVisible();
  await expect(card.locator('.server-card-modpack')).toContainText('Evolution 2');
  const stats = card.locator('.server-card-stats');
  await expect(stats).toHaveCount(0);
  await disclosure.press('Enter');
  await expect(stats.getByText('Players', { exact: true })).toBeVisible();
  await expect(stats.getByText('TPS', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async value => { window.copiedServerAddress = value; } },
    });
  });
  await connection.getByRole('button', { name: 'Copy the address of FTB Evolution 2' }).click();
  assert.equal(await page.evaluate(() => window.copiedServerAddress), 'evo2.example.test:25565');
  await disclosure.click();
  await expect(stats).toHaveCount(0);
  await expect(connection.getByText('evo2.example.test:25565', { exact: true })).toBeVisible();
  await expect(card.getByText('A new world awaits')).toBeVisible();
});

test('overview keeps six statistics in two rows of three on desktop', async t => {
  const { page } = await openHome(t, { width: 1440, height: 900 });
  const stats = page.getByRole('region', { name: 'Server overview' })
    .getByRole('article', { name: 'All the Mods 10' }).locator('.server-card-stats');
  await expect(stats).toBeVisible();
  for (const width of [1440, 1280, 1120, 1024, 800, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await stats.evaluate(grid => ({
      rows: [...grid.children].reduce((rows, cell) => {
        const top = cell.getBoundingClientRect().top;
        rows[top] = (rows[top] ?? 0) + 1;
        return rows;
      }, {}),
      fits: grid.scrollWidth <= grid.clientWidth,
    }));
    assert.deepEqual(Object.values(layout.rows), width === 320 ? [2, 2, 2] : [3, 3], `at ${width}px`);
    assert.ok(layout.fits, `statistics fit at ${width}px`);
  }
});

test('overview puts labels on the top border and aligns the values inside each box', async t => {
  const { page } = await openHome(t, { width: 1120, height: 900 });
  const stats = page.getByRole('region', { name: 'Server overview' })
    .getByRole('article', { name: 'All the Mods 10' }).locator('.server-card-stats');
  await expect(stats).toBeVisible();
  const cells = await stats.evaluate(grid => [...grid.children].map(cell => {
    const bounds = cell.getBoundingClientRect();
    const rect = selector => cell.querySelector(selector)?.getBoundingClientRect();
    const label = rect('dt');
    const value = rect('dd');
    const control = rect('button, summary');
    return {
      labelBottom: label.bottom - bounds.top,
      labelOnBorder: label.top < bounds.top && label.bottom > bounds.top,
      valueTop: value.top - bounds.top,
      labelClearsValue: label.bottom < value.top,
      containsContent: [value, control].filter(Boolean).every(part =>
        part.top >= bounds.top && part.bottom <= bounds.bottom),
    };
  }));
  assert.equal(new Set(cells.map(cell => cell.labelBottom)).size, 1);
  assert.equal(new Set(cells.map(cell => cell.valueTop)).size, 1);
  assert.ok(cells.every(cell => cell.labelOnBorder && cell.labelClearsValue && cell.containsContent));
  await stats.getByLabel('Information · MSPT p95').click();
  assert.ok(await stats.locator('.server-card-performance-help p').evaluate(help => {
    const box = help.getBoundingClientRect();
    const grid = help.closest('.server-card-stats').getBoundingClientRect();
    const cell = help.closest('.server-card-p95').getBoundingClientRect();
    return box.left >= grid.left && box.right <= grid.right && box.width > cell.width;
  }));
});

test('expanded details keep their DOM and API results through collapse and reopen', async t => {
  const { page, requests, subscriptions, sendRoster } = await openHome(t, { width: 1280, height: 900 });
  const card = page.getByRole('region', { name: 'Server overview' }).getByRole('article', { name: 'All the Mods 10' });
  const trigger = card.getByRole('button', { name: /All the Mods 10 · Players/ });
  const row = card.getByRole('link', { name: 'Capy ExamplePlayer' });
  await expect(row).toHaveAttribute('href', '/server/atm10/players?player=ExamplePlayer&tab=inventory');
  await expect(row.getByRole('img', { name: 'Yuzu Club' })).toHaveCount(1);
  const rankings = card.getByRole('region', { name: 'Player leaderboard' });
  await expect(rankings.getByRole('link', { name: /ExamplePlayer/ })).toHaveCount(2);
  const node = await row.elementHandle();
  const statsCalls = () => requests.filter(url => url.pathname === '/api/leaderboard' || url.searchParams.has('online')).length;
  const loaded = statsCalls();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  assert.ok(await node.evaluate(element => element.isConnected && !!element.closest('[hidden]')));
  await trigger.click();
  await expect(row).toBeVisible();
  assert.ok(await node.evaluate(element => element.isConnected && !element.closest('[hidden]')));
  assert.equal(statsCalls(), loaded);
  const age = card.getByRole('button', { name: '1.6 yr' });
  const stats = card.locator('.server-card-stats');
  const size = () => stats.evaluate(node => ({ width: node.offsetWidth, height: node.offsetHeight,
    overflow: node.scrollWidth > node.clientWidth, heights: [...node.children].map(cell => cell.offsetHeight) }));
  const before = await size();
  await age.hover();
  await expect(card.getByRole('tooltip', { name: '600.9 days' })).toBeVisible();
  await age.click();
  await page.keyboard.press('Escape');
  await expect(card.getByText('600.9 days', { exact: true })).toBeHidden();
  await age.blur();
  await age.focus();
  await expect(card.getByText('600.9 days', { exact: true })).toBeVisible();
  assert.deepEqual(await size(), before);
  assert.ok(!before.overflow);
  assert.equal(new Set(before.heights).size, 1);
  await expect(card.getByLabel('Information · MSPT p95')).toHaveCount(1);

  const other = page.getByRole('region', { name: 'Server overview' }).getByRole('article', { name: 'FTB Evolution 2' });
  await other.getByRole('button', { name: /FTB Evolution 2 · Players/ }).click();
  await expect.poll(() => subscriptions.size).toBe(2);
  await trigger.click();
  sendRoster('atm10', 'LatestPlayer');
  sendRoster('evo2', 'OtherPlayer');
  await expect(other.getByRole('link', { name: 'OtherPlayer' })).toBeVisible();
  await expect(card.getByRole('link', { name: 'LatestPlayer', includeHidden: true })).toHaveCount(0);
  await trigger.click();
  await expect(card.getByRole('link', { name: 'LatestPlayer' })).toBeVisible();
  assert.equal(subscriptions.size, 2);
});

test('support action opens configured methods and links to the shared Yuzu instructions', async t => {
  const { page } = await openHome(t, { width: 390, height: 844 });
  await page.route(paypalMark, route => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
  }));
  const support = page.getByRole('region', { name: 'Support the server' });
  await expect(support.getByRole('link', { name: /Continue to/ })).toHaveCount(0);
  const thanks = support.getByRole('region', { name: 'Thank you, Yuzu Club!' });
  await expect(thanks.getByText('ExamplePlayer')).toBeVisible();
  const supporter = thanks.getByRole('listitem').filter({ hasText: 'ExamplePlayer' });
  await expect(supporter.locator('img.online-player-face')).toHaveAttribute('src', /skin=exampleplayer/);
  await support.getByRole('button', { name: 'Support the server' }).click();
  const dialog = page.getByRole('dialog', { name: 'Support the server' });
  await expect(dialog.getByRole('link', { name: 'Continue to PayPal' })).toHaveAttribute('href', paypal);
  await expect(dialog.getByText(/server would receive/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'PayPal · Information' }).click();
  const fees = page.getByRole('dialog', { name: 'PayPal · Information' });
  await expect(fees.getByText(/server would receive USD\s+9\.29/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fees).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'Continue to Revolut' })).toHaveAttribute('href', revolut);
  await dialog.getByRole('button', { name: 'Revolut · Information' }).click();
  const revolutFees = page.getByRole('dialog', { name: 'Revolut · Information' });
  await expect(revolutFees.getByText(/same currency/)).toBeVisible();
  await expect(revolutFees.getByRole('link')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('heading', { name: 'PayPal' }).locator('img')).toHaveAttribute('src', paypalMark);
  const icon = dialog.getByRole('heading', { name: 'Revolut' }).locator('img');
  await expect(icon).toHaveAttribute('src', revolutMark);
  await expect.poll(() => icon.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await dialog.getByText('How to join the Yuzu Club', { exact: true }).click();
  await expect(dialog.getByText(/run \/webcraft link/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'How to join the Yuzu Club' }).click();
  await expect(page.getByRole('dialog').getByText(/run \/webcraft link/)).toBeVisible();
});

test('development donation cards keep their icons and fees when configured checkout links are suppressed', async t => {
  const result = await build({ logLevel: 'error', define: { 'import.meta.env.DEV': 'true' }, build: { write: false } });
  const [bundle] = Array.isArray(result) ? result : [result];
  const files = new Map(bundle.output.map(file =>
    [file.fileName, file.type === 'asset' ? file.source : file.code]));
  const { page } = await openHome(t, { width: 390, height: 844 }, name => {
    if ('/' + name === revolutMark) return readFile(new URL('../public' + revolutMark, import.meta.url));
    const body = files.get(name);
    return typeof body === 'string' ? body : body ? Buffer.from(body) : '';
  });
  await page.route(paypalMark, route => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
  }));
  await page.getByRole('button', { name: 'Support the server' }).click();
  const dialog = page.getByRole('dialog', { name: 'Support the server' });
  await expect(dialog.getByRole('heading', { name: 'PayPal' }).locator('img')).toHaveAttribute('src', paypalMark);
  const icon = dialog.getByRole('heading', { name: 'Revolut' }).locator('img');
  await expect(icon).toHaveAttribute('src', revolutMark);
  await expect.poll(() => icon.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(dialog.getByText(/server would receive/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'PayPal · Information' }).click();
  const fees = page.getByRole('dialog', { name: 'PayPal · Information' });
  await expect(fees.getByText(/server would receive USD\s+9\.29/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fees).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: /Continue to/ })).toHaveCount(0);
  await expect(dialog.getByText('Currently unavailable')).toHaveCount(0);
});

test('fact scrolling can be controlled with buttons and resets on the next fact', async t => {
  const { page } = await openHome(t, { width: 390, height: 844 });
  const facts = page.getByRole('region', { name: 'Capybara facts' });
  const body = facts.locator('.home-highlight-slide[aria-hidden="false"] p');
  await body.locator('span').evaluate(span => { span.textContent = (span.textContent + ' ').repeat(12); });
  const down = facts.getByRole('button', { name: 'Scroll down' });
  const up = facts.getByRole('button', { name: 'Scroll up' });
  await expect(up).toBeDisabled();
  await down.click();
  await expect.poll(() => body.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await up.click();
  await expect(up).toBeDisabled();
  await down.click();
  await facts.getByRole('button', { name: 'Next fact' }).click();
  assert.equal(await body.evaluate(element => element.scrollTop), 0);
});

test('a constrained desktop fact scrolls internally and keeps both controls inside the panel', async t => {
  const { page } = await openHome(t, { width: 1440, height: 900 });
  const facts = page.getByRole('region', { name: 'Capybara facts' });
  await facts.evaluate(panel => { panel.style.blockSize = '11rem'; });
  const body = facts.locator('.home-highlight-slide[aria-hidden="false"] p');
  await body.locator('span').evaluate(span => { span.textContent = (span.textContent + ' ').repeat(20); });
  const down = facts.getByRole('button', { name: 'Scroll down' });
  await expect(down).toBeEnabled();
  assert.ok(await body.evaluate(element => element.scrollHeight > element.clientHeight &&
    element.getBoundingClientRect().bottom <= element.closest('.home-highlight').getBoundingClientRect().bottom));
  assert.ok(await down.evaluate(button => button.getBoundingClientRect().bottom <=
    button.closest('.home-highlight').getBoundingClientRect().bottom));
  await body.focus();
  await page.keyboard.press('End');
  await expect(down).toBeDisabled();
  await expect(facts.getByRole('button', { name: 'Scroll up' })).toBeEnabled();
});

test('world age can be opened and dismissed with touch', async t => {
  const { page } = await openHome(t, { width: 390, height: 844 }, undefined, true);
  const card = page.getByRole('region', { name: 'Server overview' }).getByRole('article', { name: 'All the Mods 10' });
  const age = card.getByRole('button', { name: '1.6 yr' });
  await age.tap();
  await expect(card.getByRole('tooltip', { name: '600.9 days' })).toBeVisible();
  await age.tap();
  await expect(card.getByText('600.9 days', { exact: true })).toBeHidden();
});
