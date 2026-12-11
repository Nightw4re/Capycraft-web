import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';

// Layout only: measures element boxes, no screenshots.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V0AAAAASUVORK5CYII=', 'base64');
const texture = createHash('sha256').update(png).digest('hex');
const server = { alias: 'universum', name: 'Example server', status: 'online', tabs: ['items', 'players', 'armory'] };
const slots = ['head', 'chest', 'legs', 'feet'];
const long = 'Extraordinarily Long Enchanted Dragonsteel Netherite Reinforced';
const design = {
  version: 1,
  pieces: slots.map(slot => ({ id: `fixture:${slot}`, name: `${long} ${slot} piece`, slot,
    profile: 'fixture:armor/outer', layers: [{ texture }] })),
  profiles: { 'fixture:armor/outer': [{ material: 'fixture:material', pattern: 'fixture:pattern', texture }] },
  materials: [{ id: 'fixture:material', name: `${long} Trim Material` }],
  patterns: [{ id: 'fixture:pattern', name: `${long} Trim Pattern` }],
};
const look = slots.flatMap(slot => [`${slot}.piece=fixture:${slot}`, `${slot}.material=fixture:material`,
  `${slot}.pattern=fixture:pattern`]).join('&');

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('capycraft.preferences', JSON.stringify({ language: 'en', introAnimation: false }));
  });
  await page.routeWebSocket('**/api/live', socket => socket.close());
  await page.route('**/api/**', route => route.fulfill({ status: 503 }));
  await page.route('**/api/servers', route => route.fulfill({ json: { servers: [server] } }));
  await page.route('**/api/armory?*', route => {
    const view = new URL(route.request().url()).searchParams.get('view');
    if (view === 'texture') return route.fulfill({ body: png, contentType: 'image/png' });
    if (view === 'geometry') return route.fulfill({ status: 404 });
    return route.fulfill({ json: design });
  });
});

for (const viewport of [{ width: 1280, height: 900 }, { width: 600, height: 900 }, { width: 360, height: 800 }]) {
  test(`Armory pickers stay inside their fields and truncate long labels at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`/server/universum/armory?${look}`);
    const triggers = page.locator('.armory-field .header-picker-trigger');
    await expect(triggers).toHaveCount(slots.length * 3);
    await expect(triggers.first()).toContainText(long);

    const boxes = await triggers.evaluateAll(elements => elements.map(trigger => {
      const field = trigger.closest('.armory-field').getBoundingClientRect();
      const fieldset = trigger.closest('fieldset').getBoundingClientRect();
      const box = trigger.getBoundingClientRect();
      const label = trigger.querySelector('.header-picker-label');
      return {
        text: label.textContent, left: box.left, right: box.right, fieldLeft: field.left, fieldRight: field.right,
        fieldsetRight: fieldset.right, truncated: label.scrollWidth > label.clientWidth,
        ellipsis: getComputedStyle(label).textOverflow, arrow: trigger.querySelector('.header-picker-arrow')
          .getBoundingClientRect().right <= box.right + 0.5,
      };
    }));
    for (const box of boxes) {
      expect(box.text).toContain(long);
      expect(box.left, box.text).toBeGreaterThanOrEqual(box.fieldLeft - 0.5);
      expect(box.right, box.text).toBeLessThanOrEqual(box.fieldRight + 0.5);
      expect(box.right, box.text).toBeLessThanOrEqual(box.fieldsetRight + 0.5);
      expect(box.truncated, box.text).toBe(true);
      expect(box.ellipsis).toBe('ellipsis');
      expect(box.arrow, box.text).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
