import { expect, test } from '@playwright/test';

const pages = [
  ['/about', 'About Capycraft'],
  ['/about/terms', 'Terms of Service'],
  ['/about/privacy', 'Privacy Policy'],
  ['/about/copyright', 'Copyright & Fair Use Policy'],
  ['/about/licenses', 'Licences'],
  ['/about/wyrd-games', 'WYRD Games'],
  ['/about/contact', 'Contact'],
];
const offlineServer = { alias: 'universum', name: 'Example server', status: 'offline', tabs: ['items', 'players'] };

const aboutNav = page => page.getByRole('navigation', { name: 'About', exact: true });

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('capycraft.preferences', JSON.stringify({ language: 'en', introAnimation: false }));
  });
  await page.routeWebSocket('**/api/live', socket => socket.close());
});

test('all About pages open and reload in a fresh session during an API outage', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 503 }));

  for (const [path, title] of pages) {
    expect((await page.goto(path)).ok()).toBe(true);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    expect((await page.reload()).ok()).toBe(true);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`${title} | Capycraft`);
    await expect(aboutNav(page).locator('[aria-current="page"]')).toHaveAttribute('href', path);
  }
});

test('About stays on its current page when a remembered offline server is cleared', async ({ page }) => {
  await page.route('**/api/servers', route => route.fulfill({
    json: { servers: [offlineServer] },
  }));
  await page.goto('/');

  const mainNav = page.getByRole('navigation', { name: 'Main navigation' });
  const serverPicker = mainNav.getByRole('button', { name: /^Server:/ });
  await expect(serverPicker).toBeVisible();
  await expect(mainNav.locator(':scope > *').first()).toHaveText('Home');
  await expect(mainNav.locator(':scope > *').nth(1)).toHaveText('About');
  await expect(mainNav.locator(':scope > *').nth(2)).toContainText('Select server');
  await serverPicker.click();
  await page.getByRole('option', { name: /Example server/ }).click();
  await expect(page).toHaveURL(/\/server\/universum$/);

  await mainNav.getByRole('link', { name: 'About', exact: true }).click();
  await aboutNav(page).getByRole('link', { name: 'Terms of Service' }).click();
  await expect(page.getByRole('heading', { name: 'Terms of Service' })).toBeFocused();
  await expect(serverPicker).toHaveAccessibleName(/Example server/);
  await serverPicker.click();
  await page.getByRole('option', { name: 'Select server' }).click();
  await expect(serverPicker).toHaveAccessibleName(/Select server/);
  await expect(page).toHaveURL(/\/about\/terms$/);
  await expect(page.getByRole('heading', { name: 'Respect the community' })).toBeVisible();

  await aboutNav(page).getByRole('link', { name: 'Copyright & Fair Use' }).click();
  await expect(page.getByRole('article')).toHaveAttribute('lang', 'en');
  await page.getByRole('main').getByRole('link', { name: 'Contact', exact: true }).last().click();
  await expect(page.getByRole('link', { name: 'Join us on Discord' })).toHaveAttribute('href', 'https://discord.gg/qsggTTjKE8');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Copyright & Fair Use Policy' })).toBeVisible();
});

test('Home community information lives on About and the Terms link to Copyright and Contact', async ({ page }) => {
  const accountNotice = 'You need an official Minecraft account to play on our servers.';
  await page.route('**/api/**', route => route.fulfill({ status: 503 }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Yuzu Club', exact: true })).toBeVisible();
  await expect(page.getByText(accountNotice, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Join us on Discord' })).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'About' }).click();
  await expect(page.getByText(accountNotice, { exact: true })).toHaveClass('info-panel-note');
  await expect(page.getByText(/laid-back community of friends/)).toBeVisible();
  await expect(page.getByText(/English is our main community language/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Join us on Discord' })).toHaveAttribute('href', 'https://discord.gg/qsggTTjKE8');

  await aboutNav(page).getByRole('link', { name: 'Terms of Service' }).click();
  const terms = page.getByRole('article');
  await expect(terms).toHaveAttribute('lang', 'en');
  await terms.getByRole('link', { name: 'Copyright & Fair Use Policy' }).click();
  await expect(page).toHaveURL(/\/about\/copyright$/);
  await page.goBack();
  await terms.getByRole('link', { name: 'Contact page' }).click();
  await expect(page).toHaveURL(/\/about\/contact$/);
});

test('WYRD Games says Capycraft is not for profit and donations are not tax-deductible', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 503 }));
  await page.goto('/about');
  await aboutNav(page).getByRole('link', { name: 'WYRD Games', exact: true }).click();
  await expect(page).toHaveURL(/\/about\/wyrd-games$/);
  const article = page.getByRole('article');
  await expect(article).toHaveAttribute('lang', 'en');
  await expect(article.getByText(/Capycraft is operated by WYRD Corporation as a not-for-profit\./)).toBeVisible();
  await expect(article.getByText('All proceeds go back into the project:')).toBeVisible();
  await expect(article.getByText(/donations are not tax-deductible/)).toBeVisible();
  await article.getByRole('link', { name: 'Contact page' }).click();
  await expect(page).toHaveURL(/\/about\/contact$/);
});

for (const [colorScheme, language, label] of [['dark', 'de', 'Über uns'], ['light', 'uk', 'Про нас']]) {
  test(`About fits at desktop and mobile widths with a ${colorScheme} system preference`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(alias => sessionStorage.setItem('capycraft.selectedServer', alias), offlineServer.alias);
    await page.route('**/api/servers', route => route.fulfill({ json: { servers: [offlineServer] } }));
    await page.goto(`/about/copyright?lang=${language}`);
    const navigation = page.getByRole('navigation', { name: label, exact: true });
    const header = page.locator('.scene-header-navigation');
    const serverPicker = header.getByRole('button', { name: /Example server/ });
    await expect(navigation.getByRole('link')).toHaveCount(7);
    await expect(navigation.getByRole('link', { name: language === 'de' ? 'Lizenzen' : 'Ліцензії', exact: true }))
      .toBeVisible();
    await expect(serverPicker).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole('heading', { name: 'Copyright & Fair Use Policy' })).toBeVisible();
      const bounds = await page.locator('.about-navigation a, .scene-header-navigation > *').evaluateAll(links => links.map(link => {
        const { left, right } = link.getBoundingClientRect();
        return { left, right };
      }));
      expect(bounds.every(({ left, right }) => left >= 0 && right <= width)).toBe(true);
      expect((await serverPicker.boundingBox()).width).toBeGreaterThanOrEqual(44);
      const main = page.getByRole('main');
      expect(await main.evaluate(el => el.scrollWidth)).toBe(await main.evaluate(el => el.clientWidth));
    }
  });
}
