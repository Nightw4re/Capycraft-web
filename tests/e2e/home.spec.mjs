import { expect, test } from '@playwright/test';

const servers = [
  {
    alias: 'universum', name: 'Example Survival', status: 'ready',
    tabs: ['items', 'players', 'achievements', 'quests'],
    address: 'survival.example:25565', playersOnline: 2, maxPlayers: 24,
    totalUptimeSeconds: 86400, worldGameTimeTicks: 72000, motd: 'A modded survival world',
    modpack: { name: 'Example Pack', version: '1.0' },
    performance: { tps: 20, mspt: 18, msptP95: 22 },
  },
  {
    alias: 'creative', name: 'Example Creative', status: 'ready', tabs: ['items', 'players', 'achievements'],
    address: 'creative.example:25565', playersOnline: 1, maxPlayers: 12, uptimeSeconds: 7200,
    worldGameTimeTicks: 24000, motd: 'A creative world',
  },
];
const players = [{ name: 'FixtureBuilder', pingMillis: 35 }, { name: 'FixtureExplorer', pingMillis: 60 }];

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('capycraft.preferences', JSON.stringify({ language: 'en', introAnimation: false }));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async address => { window.copiedAddress = address; } },
    });
  });
  await page.route('**/api/servers', route => route.fulfill({ json: { servers } }));
  await page.routeWebSocket('**/api/live', socket => socket.onMessage(message => {
    if (JSON.parse(message).directory === 'subscribe') socket.send(JSON.stringify({ type: 'servers', servers }));
  }));
  await page.route('**/api/players?**', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('online')) return route.fulfill({ json: { status: 'ready', players } });
    if (params.has('skin')) return route.fulfill({ status: 404 });
    return route.fulfill({ json: { players: players.map(player => player.name) } });
  });
  await page.route('**/api/leaderboard?**', route =>
    route.fulfill({ json: { scores: players.map(({ name }, index) => ({ player: name, completed: 2 - index })) } }));
  await page.route('**/api/supporters', route => route.fulfill({ json: { thanks: [], players: {} } }));
});

test('Players keeps the selected server URL when the roster is unavailable', async ({ page }) => {
  const listed = [...servers, { alias: 'evo2', name: 'FTB Evolution 2', status: 'offline', source: 'ping', tabs: [] }];
  await page.route('**/api/servers', route => route.fulfill({ json: { servers: listed } }));
  await page.routeWebSocket('**/api/live', socket => socket.onMessage(message => {
    if (JSON.parse(message).directory === 'subscribe') socket.send(JSON.stringify({ type: 'servers', servers: listed }));
  }));
  await page.goto('/server/evo2');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const playersTab = nav.getByRole('link', { name: 'Players', exact: true });
  await expect(playersTab).toHaveAttribute('href', '/server/evo2/players');
  await playersTab.click();
  await expect(page).toHaveURL(/\/server\/evo2\/players$/);
  const main = page.getByRole('main');
  const noPlayers = main.getByText('The online player list is temporarily unavailable.');
  await expect(noPlayers).toBeVisible();
  const otherServer = main.getByRole('link', { name: 'Example Survival' });
  await expect(otherServer).toHaveAttribute('href', '/server/universum/players');
  await expect(main.getByRole('link', { name: 'FTB Evolution 2' })).toHaveCount(0);
  await otherServer.click();
  await expect(page).toHaveURL(/\/server\/universum\/players$/);
  await expect(main.getByRole('link', { name: 'FixtureBuilder' })).toBeVisible();

  await nav.locator('.scene-server-picker button').click();
  await nav.getByRole('option', { name: /FTB Evolution 2/ }).click();
  await expect(page).toHaveURL(/\/server\/evo2\/players$/);
  await expect(noPlayers).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/server\/evo2\/players$/);
  await expect(otherServer).toBeVisible();
});

test('Server overview lists pending instances with empty, expandable statistics', async ({ page }) => {
  const pending = { status: 'waiting', access: 'pending', tabs: [] };
  const listed = [{ ...pending, alias: 'evo2', name: 'FTB Evolution 2' }, ...servers,
    { ...pending, alias: 'example-pending', name: 'Another pending server' }];
  const statsRequests = new Set();
  page.on('request', request => {
    const url = new URL(request.url());
    if (['/api/players', '/api/leaderboard'].includes(url.pathname)) statsRequests.add(url.searchParams.get('server'));
  });
  await page.route('**/api/servers', route => route.fulfill({ json: { servers: listed } }));
  await page.routeWebSocket('**/api/live', socket => socket.onMessage(message => {
    if (JSON.parse(message).directory === 'subscribe') socket.send(JSON.stringify({ type: 'servers', servers: listed }));
  }));
  await page.goto('/');
  const overview = page.getByRole('region', { name: 'Server overview' });
  const cards = overview.getByRole('article');
  await expect(cards.first()).toHaveAccessibleName('FTB Evolution 2');
  for (const { alias, name } of [listed[0], listed.at(-1)]) {
    const card = overview.getByRole('article', { name, exact: true });
    const toggle = card.getByRole('button', { name: new RegExp(`^${name} · Players`) });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(card.getByRole('definition').first()).toHaveText('—');
    await expect(card.getByRole('region', { name: 'Online players' }).locator('[data-vacant]')).toHaveCount(8);
    for (const title of ['Advancements', 'Quests']) {
      const board = card.getByRole('region', { name: title, exact: true });
      await expect(board.getByText('—', { exact: true })).toHaveCount(3);
      await expect(board.getByRole('status')).toHaveCount(0);
    }
    expect(statsRequests.has(alias)).toBe(false);
  }
  const headingStyles = heading => heading.evaluate(element => {
    const { color, fontSize, fontFamily, fontWeight, lineHeight } = getComputedStyle(element);
    return { color, fontSize, fontFamily, fontWeight, lineHeight };
  });
  expect(await headingStyles(overview.getByRole('heading', { name: 'Server overview' })))
    .toEqual(await headingStyles(page.getByRole('heading', { name: 'Capybara facts' })));
});

test('server detail disclosures toggle in place and remember each instance independently', async ({ page }) => {
  const listed = [servers[0], { ...servers[1], status: 'offline' }];
  const requested = new Set();
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/leaderboard') requested.add(url.searchParams.get('server'));
  });
  await page.route('**/api/servers', route => route.fulfill({ json: { servers: listed } }));
  await page.routeWebSocket('**/api/live', socket => socket.onMessage(message => {
    if (JSON.parse(message).directory === 'subscribe') socket.send(JSON.stringify({ type: 'servers', servers: listed }));
  }));
  await page.goto('/');
  const overview = page.getByRole('region', { name: 'Server overview' });
  const survival = overview.getByRole('article', { name: 'Example Survival' });
  const creative = overview.getByRole('article', { name: 'Example Creative' });
  const survivalToggle = survival.getByRole('button', { name: 'Example Survival · Players · Player leaderboard' });
  const creativeToggle = creative.getByRole('button', { name: 'Example Creative · Players · Player leaderboard' });
  const survivalRoster = survival.getByRole('region', { name: 'Online players' });
  const creativeRoster = creative.getByRole('region', { name: 'Online players' });
  await expect(survivalToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(survivalRoster).toBeVisible();
  await expect(creativeToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(creativeRoster).toHaveCount(0);
  expect(requested.has('creative')).toBe(false);
  expect(await creativeToggle.evaluate(button => document.getElementById(button.getAttribute('aria-controls')).hidden)).toBe(true);

  await creativeToggle.press('Enter');
  await expect(creativeToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(creativeRoster).toBeVisible();
  await expect(survivalRoster).toBeVisible();
  await expect.poll(() => requested.has('creative')).toBe(true);
  await survivalToggle.press('Space');
  await expect(survivalRoster).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(survivalToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(creativeToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(creativeRoster).toBeVisible();
});

test('Home keeps support visible during an outage and places it below the facts and dashboard', async ({ page }) => {
  await page.route('**/api/donations', route => route.fulfill({ status: 404, json: { error: 'not_found' } }));
  await page.goto('/');
  const support = page.getByRole('region', { name: 'Support the server' });
  const thanks = support.getByRole('region', { name: 'Thank you, Yuzu Club!' });
  await expect(thanks).toBeVisible();
  await expect(support.getByText('Donation information is currently unavailable.')).toBeVisible();
  await expect(support.getByText('— of — covered this month')).toBeVisible();
  await expect(support.locator('.donation-progress-track')).toBeVisible();
  await expect(support.getByText(/Donating doesn’t give you anything in game/)).toBeVisible();
  await expect(support.getByText(/gets the Yuzu Club role/)).toBeVisible();
  await expect(thanks.getByText(/gets the Yuzu Club role/)).toHaveCount(0);
  expect(await support.evaluate(panel => {
    const perks = panel.querySelectorAll('.donation-no-perks');
    const button = panel.querySelector('.donation-button');
    const thanks = panel.querySelector('.donation-thanks');
    const content = [...perks, button, thanks];
    return content.every((el, index) => !index ||
      Boolean(content[index - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);
  await expect(support.getByRole('button', { name: 'Support the server' })).toBeEnabled();
  await expect(support.getByRole('progressbar')).toHaveCount(0);
  await expect(support.getByRole('link')).toHaveCount(0);
  const facts = page.getByRole('region', { name: 'Capybara facts' });
  const dashboard = page.getByRole('region', { name: 'Yuzu Club', exact: true });
  await expect(facts).toBeVisible();
  await expect(dashboard).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const factsBox = await facts.boundingBox();
  const dashboardBox = await dashboard.boundingBox();
  const supportBox = await support.boundingBox();
  expect(factsBox.y).toBe(dashboardBox.y);
  expect(factsBox.height).toBe(dashboardBox.height);
  expect(dashboardBox.x + dashboardBox.width).toBeLessThan(factsBox.x);
  expect(supportBox.y).toBeGreaterThan(factsBox.y + factsBox.height);
  expect(supportBox.x).toBe(dashboardBox.x);
  expect(supportBox.x + supportBox.width).toBeCloseTo(factsBox.x + factsBox.width, 0);

  const body = facts.locator('.home-highlight-slide[aria-hidden="false"] p');
  const heading = facts.getByRole('heading', { name: 'Capybara facts' });
  const headingBox = await heading.boundingBox();
  const controlsBox = await facts.locator('.home-highlight-header .home-highlight-controls').boundingBox();
  const artBox = await facts.locator('.home-highlight-art').boundingBox();
  const bodyBox = await body.boundingBox();
  expect(artBox.y).toBe(headingBox.y);
  expect(artBox.x + artBox.width).toBeLessThan(headingBox.x);
  expect(controlsBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);
  expect(bodyBox.y).toBeGreaterThan(artBox.y + artBox.height);
  expect(bodyBox.x).toBe(artBox.x);
  expect(bodyBox.x + bodyBox.width).toBeLessThanOrEqual(headingBox.x + headingBox.width);
  await body.locator('span').evaluate(el => { el.textContent = (el.textContent + ' ').repeat(8); });
  await body.focus();
  await page.keyboard.press('End');
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(heading).toBeInViewport();

  await page.setViewportSize({ width: 390, height: 844 });
  expect((await facts.boundingBox()).y).toBeGreaterThan((await dashboard.boundingBox()).y);

  await page.route('**/api/supporters', route =>
    route.fulfill({ json: { thanks: ['FixtureDonor'], players: { universum: ['fixturebuilder'] } } }));
  await page.reload();
  await expect(thanks.locator('li > span:last-child')).toHaveText(['Nugwa', 'FixtureDonor']);
  await expect(thanks.getByText('fixturebuilder', { exact: true })).toHaveCount(0);
  await expect(support.getByRole('button', { name: 'Support the server' })).toBeEnabled();

  await page.route('**/api/donations', route => route.fulfill({ json: {
    monthlyCost: 100, currency: 'USD', costLabel: '', covered: 25, carriedOver: 0,
    donateUrl: 'https://www.paypal.com/donate', month: '2026-12', received: 25,
  } }));
  await page.reload();
  await expect(support.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  await support.getByRole('button', { name: 'Support the server' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'PayPal' })).toBeVisible();
});

for (const colorScheme of ['dark', 'light']) {
  test(`Home fits the viewport width and scrolls on mobile and short screens with a ${colorScheme} system preference`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    const main = page.getByRole('main');
    const overview = main.getByRole('region', { name: 'Server overview' });
    const leaderboard = overview.getByRole('region', { name: 'Player leaderboard' });
    const advancements = leaderboard.getByRole('region', { name: 'Advancements' });
    const quests = leaderboard.getByRole('region', { name: 'Quests' });
    await expect(advancements.getByRole('link', { name: players[0].name })).toHaveAttribute('href', /tab=achievements/);
    await expect(quests.getByRole('link', { name: players[0].name })).toHaveAttribute('href', /tab=quests/);
    await expect(overview.getByRole('article')).toHaveCount(2);
    await expect(main.getByRole('region', { name: 'Player leaderboard' })).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);

    for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    }
    await page.setViewportSize({ width: 1366, height: 900 });
    const layout = main.locator('[data-layout="home"]');
    const overviewFraction = await overview.evaluate((panel, layoutWidth) =>
      panel.getBoundingClientRect().width / layoutWidth, (await layout.boundingBox()).width);
    expect(overviewFraction).toBeGreaterThan(0.30);
    expect(overviewFraction).toBeLessThan(0.36);
    expect(await leaderboard.evaluate(el => el.getBoundingClientRect().left
      > el.previousElementSibling.getBoundingClientRect().left)).toBe(true);
    expect(await quests.evaluate(el => el.getBoundingClientRect().top
      >= el.previousElementSibling.getBoundingClientRect().bottom)).toBe(true);
    await expect(advancements.locator('.home-leaderboard-rank')).toHaveCount(3);

    for (const [width, height] of [[390, 844], [640, 450], [1280, 450]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => main.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
      expect(await main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
      const copyAddress = overview.getByRole('button', { name: /Copy.*Example Creative/ });
      await copyAddress.click();
      await expect.poll(() => page.evaluate(() => window.copiedAddress)).toBe(servers[1].address);
    }

    await overview.getByRole('link', { name: 'Example Creative', exact: true }).click();
    await expect(advancements.getByRole('link', { name: players[0].name })).toHaveAttribute('href', /\/server\/creative\//);
    await expect(quests.getByText('—', { exact: true })).toHaveCount(3);
    await main.getByRole('button', { name: 'Next fact' }).click();
    await expect(main.locator('.home-highlight-facts [data-state="current"]')).toBeVisible();
  });
}

test('the Yuzu Club portrait holds still with reduced motion and alternates the turn and formation', async ({ page }) => {
  await page.route('**/api/supporters', route =>
    route.fulfill({ json: { thanks: ['ThankYouName'], players: { creative: ['nightware6'] }, showcase: ['nugwa', 'nightware6'] } }));
  await page.route(/\/api\/players\?.*skin=(nugwa|nightware6)/, route => route.fulfill({
    path: new URL(route.request().url()).searchParams.get('skin') === 'nugwa'
      ? 'assets/nugwa-a7cd3a2452c6.png' : 'assets/nightware6-56ec53e9f367.png',
    headers: { 'X-Minecraft-Skin-Model': 'classic' },
  }));
  await page.goto('/?portraitRenderer=2d');
  const dashboard = page.getByRole('region', { name: 'Yuzu Club', exact: true });
  await expect(dashboard.locator('.player-portrait-label')).toHaveText(['Nugwa', 'nightware6']);
  const canvas = dashboard.locator('canvas:not([hidden])');
  const frameSignature = () => canvas.evaluate(el => {
    const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height);
    let signature = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3]) signature = (Math.imul(signature, 31) + index + data[index]) >>> 0;
    }
    return signature;
  });
  await expect(canvas).toBeVisible();
  await expect(dashboard.getByText('The player dashboard is in development.')).toHaveCount(0);
  await expect.poll(frameSignature).not.toBe(0);
  const heading = dashboard.getByRole('heading', { name: 'Yuzu Club' });
  for (const width of [1024, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const headingBox = await heading.boundingBox();
    const canvasBox = await canvas.boundingBox();
    const panelBox = await dashboard.boundingBox();
    const formerPanelPadding = Math.min(24, Math.max(16, 0.03 * width));
    const formerPanelHeight = 2 + 2 * formerPanelPadding + 35.04 + (panelBox.width - 2) * 244 / 560;
    expect(panelBox.height).toBeCloseTo(formerPanelHeight, 0);
    expect(headingBox.y).toBeLessThan(canvasBox.y + canvasBox.height);
    expect(canvasBox.height).toBeGreaterThan(panelBox.height * 0.9);
    expect(await canvas.evaluate((el, title) => {
      const bounds = el.getBoundingClientRect();
      const left = Math.max(0, Math.floor((title.x - bounds.left) * el.width / bounds.width));
      const right = Math.min(el.width, Math.ceil((title.x + title.width - bounds.left) * el.width / bounds.width));
      const top = Math.max(0, Math.floor((title.y - bounds.top) * el.height / bounds.height));
      const bottom = Math.min(el.height, Math.ceil((title.y + title.height - bounds.top) * el.height / bounds.height));
      if (right <= left || bottom <= top) return false;
      const { data } = el.getContext('2d').getImageData(left, top, right - left, bottom - top);
      return data.some((value, index) => index % 4 === 3 && value > 0);
    }, headingBox)).toBe(false);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const standing = await frameSignature();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await frameSignature()).toBe(standing);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(frameSignature).not.toBe(standing);
  await expect(dashboard.getByRole('link', { name: 'nightware6' })).toHaveAttribute('href',
    /\/server\/creative\/players\?player=nightware6/, { timeout: 28_000 });
  await expect(dashboard.locator('canvas')).toHaveCount(2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(dashboard.locator('.player-portrait-label')).toHaveText(['Nugwa', 'nightware6']);
});

test('a linked supporter retains a profile link if the skin is unavailable', async ({ page }) => {
  await page.route('**/api/supporters', route =>
    route.fulfill({ json: { thanks: ['fixturebuilder'], players: { creative: ['fixturebuilder'] }, showcase: ['fixturebuilder'] } }));
  await page.route(/\/api\/players\?.*skin=fixturebuilder/, route => route.fulfill({ status: 404 }));
  await page.goto('/?portraitRenderer=2d');
  const dashboard = page.getByRole('region', { name: 'Yuzu Club', exact: true });
  await expect(dashboard.getByRole('link', { name: 'fixturebuilder' }))
    .toHaveAttribute('href', /\/server\/creative\/players\?player=fixturebuilder/);
  await expect(dashboard.locator('.player-portrait-label')).toHaveText(['Nugwa', 'fixturebuilder']);
});

test('Yuzu Club and Support the server always show Nugwa exactly once', async ({ page }) => {
  await page.route('**/api/supporters', route =>
    route.fulfill({ json: { thanks: ['nightware6'], players: {} } }));
  await page.goto('/?portraitRenderer=2d');
  const yuzu = page.getByRole('region', { name: 'Yuzu Club', exact: true });
  await expect(yuzu.getByRole('img', { name: 'Minecraft character (Nugwa)' })).toBeVisible();
  await expect(yuzu.getByText('nightware6')).toHaveCount(0);

  await page.route('**/api/supporters', route => route.fulfill({ status: 503 }));
  await page.reload();
  await expect(yuzu.getByRole('img', { name: 'Minecraft character (Nugwa)' })).toBeVisible();
  await expect(yuzu.getByText('nightware6')).toHaveCount(0);
  const support = page.getByRole('region', { name: 'Support the server' });
  const thanks = support.getByRole('region', { name: 'Thank you, Yuzu Club!' });
  await expect(thanks.getByRole('listitem')).toHaveCount(1);
  await expect(thanks.getByRole('listitem')).toContainText('Nugwa');
  await expect(thanks.locator('.online-player-head')).toHaveAttribute('data-loaded', 'true');

  await page.route('**/api/supporters', route => route.fulfill({ json: {
    thanks: ['NUGWA', 'fixturebuilder', 'nugwa'], players: {}, showcase: ['nugwa', 'fixturebuilder', 'NUGWA'],
  } }));
  await page.reload();
  await expect(yuzu.locator('.player-portrait-label')).toHaveText(['Nugwa', 'fixturebuilder']);
  await expect(thanks.locator('li > span:last-child')).toHaveText(['Nugwa', 'fixturebuilder']);
});

test('the roster beside the stacked leaderboards shows eight rows before scrolling', async ({ page }) => {
  const online = Array.from({ length: 9 }, (_, index) => ({ name: `Fixture${index + 1}`, pingMillis: 32 }));
  await page.route(/\/api\/players\?.*online=1/, route => route.fulfill({ json: { status: 'ready', players: online } }));
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  const roster = page.getByRole('region', { name: 'Online players', exact: true });
  await expect(roster.getByRole('listitem')).toHaveCount(9);
  expect(await roster.evaluate(el => {
    const bottom = el.getBoundingClientRect().top + el.clientHeight;
    return [...el.querySelectorAll('li')].filter(row => row.getBoundingClientRect().bottom <= bottom + 0.5).length;
  })).toBe(8);
  await roster.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(roster.getByRole('link', { name: /Fixture9/ })).toBeInViewport();
});

test('the online roster pads partially filled and empty lists to eight unranked rows', async ({ page }) => {
  await page.goto('/');
  const roster = page.getByRole('region', { name: 'Online players', exact: true });
  const rows = roster.locator('li');
  await expect(roster.getByRole('link')).toHaveCount(players.length);
  await expect(rows).toHaveCount(8);
  await expect(roster.locator('[data-vacant]')).toHaveCount(8 - players.length);
  const backgrounds = await rows.evaluateAll(items => items.slice(0, 3).map(row => getComputedStyle(row).backgroundColor));
  expect(backgrounds[0]).toBe(backgrounds[2]);
  expect(backgrounds[0]).not.toBe(backgrounds[1]);

  await page.route(/\/api\/players\?.*online=1/, route => route.fulfill({ json: { status: 'ready', players: [] } }));
  await page.reload();
  await expect(page.getByText('No players are currently listed online.')).toHaveAttribute('data-state', 'ready');
  await expect(roster.locator('[data-vacant]')).toHaveCount(8);
  await expect(roster.getByRole('listitem')).toHaveCount(0);
  await expect(roster.locator('img')).toHaveCount(0);

  await page.route(/\/api\/players\?.*online=1/, route => route.fulfill({ json: { status: 'offline' } }));
  const offlineResponse = page.waitForResponse(/\/api\/players\?.*online=1/);
  await page.reload();
  await offlineResponse;
  await expect(roster.locator('..').getByRole('status')).toHaveCount(0);
  await expect(roster.locator('[data-vacant]')).toHaveCount(8);
  await expect(page.getByText('The game server is unreachable. The list will refresh when it reconnects.')).toHaveCount(0);
});

test('empty leaderboards show dashes and align with the online roster', async ({ page }) => {
  await page.route('**/api/leaderboard?**', route => route.fulfill({ json: { scores: [] } }));
  await page.goto('/');
  const leaderboard = page.getByRole('region', { name: 'Player leaderboard' });
  const stats = page.locator('.server-card-player-stats');
  await expect(leaderboard.getByRole('listitem')).toHaveCount(6);
  await expect(leaderboard.getByText('—', { exact: true })).toHaveCount(6);
  await expect(leaderboard.getByRole('status')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const rosterBox = await stats.locator(':scope > .server-card-stats-panel').boundingBox();
  const questsBox = await leaderboard.getByRole('region', { name: 'Quests' }).boundingBox();
  expect(rosterBox.y + rosterBox.height).toBeCloseTo(questsBox.y + questsBox.height, 0);
});

test('leaderboards keep the same empty rows and height while requests load and fail', async ({ page }) => {
  let release;
  const pause = new Promise(resolve => { release = resolve; });
  await page.route('**/api/leaderboard?**', async route => {
    await pause;
    const category = new URL(route.request().url()).searchParams.get('category');
    await route.fulfill({ status: category === 'quests' ? 503 : 403, json: {} });
  });
  const replies = ['achievements', 'quests'].map(category => page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/leaderboard' && url.searchParams.get('category') === category;
  }));
  const leaderboard = page.getByRole('region', { name: 'Player leaderboard' });
  let initialHeight;
  try {
    await page.goto('/');
    await expect(leaderboard.getByText('—', { exact: true })).toHaveCount(6);
    await expect(leaderboard.getByRole('status')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    initialHeight = (await leaderboard.boundingBox()).height;
  } finally {
    release();
  }
  await Promise.all(replies);
  await expect(leaderboard.getByText('—', { exact: true })).toHaveCount(6);
  await expect(leaderboard.getByRole('status')).toHaveCount(0);
  await expect(leaderboard.getByRole('link')).toHaveCount(0);
  expect((await leaderboard.boundingBox()).height).toBe(initialHeight);
});
