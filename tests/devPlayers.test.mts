import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import sharp from 'sharp';
import { resolveConfig, type ViteDevServer } from 'vite';
import { devFixtures, devPlayerFixtures } from '../scripts/devPlayers.mts';
import { isServerList } from '../src/directoryUpdates.mts';
import { readLeaderboardScores } from '../src/leaderboard.mts';
import { readOnlinePlayersState } from '../src/onlinePlayers.mts';
import { isSupportersFeed } from '../src/supporters.mts';

test('development fixtures cover the same eligible supporters, rosters and scores across instances', () => {
  const instances = new Map(['atm10', 'evo2', 'webcraft-local'].map(alias => [alias, { alias, tabs: [] }]));
  const fixture = devFixtures(instances);
  const names = ['nugwa', 'nightware6', 'drairs'];
  assert.ok(isServerList(fixture.directory));
  assert.ok(isSupportersFeed(fixture.supporters));
  assert.deepEqual(fixture.supporters.showcase, names);
  assert.deepEqual(fixture.supporters.profiles.map(({ name }) => name), names);
  for (const [index, { alias }] of fixture.directory.entries()) {
    const roster = readOnlinePlayersState(fixture.roster(index));
    assert.ok(roster?.status === 'ready');
    assert.deepEqual(roster.players.map(({ name }) => name), names);
    assert.deepEqual(fixture.supporters.players[alias], names);
    const advancements = readLeaderboardScores(fixture.leaderboard(index, false));
    const quests = readLeaderboardScores(fixture.leaderboard(index, true));
    assert.ok(advancements && quests);
    assert.notEqual(advancements[0].player, quests[0].player);
    assert.ok(quests[0].completed > quests[1].completed && quests[1].completed > quests[2].completed);
  }
  const evo2 = fixture.directory.findIndex(({ alias }) => alias === 'evo2');
  assert.deepEqual(fixture.leaderboard(evo2, false).scores.map(({ player }) => player), ['drairs', 'nightware6', 'nugwa']);
  assert.deepEqual(fixture.leaderboard(evo2, true).scores.map(({ player }) => player), ['nightware6', 'nugwa', 'drairs']);
  const byTime = fixture.roster(evo2).players.sort((a, b) => b.playTimeMinutes - a.playTimeMinutes);
  assert.deepEqual(byTime.map(({ name }) => name), names);
});

test('fixture plugin is opt-in and excluded from production build and preview configuration', async () => {
  const previous = process.env.CAPYCRAFT_DEV_MOCK_PLAYERS;
  const hasPlugin = async (command: 'build' | 'serve', mode: string, preview = false) => {
    const config = await resolveConfig({ mode }, command, mode, mode, preview);
    return config.plugins.some(plugin => plugin.name === 'capycraft-dev-player-fixtures');
  };
  try {
    process.env.CAPYCRAFT_DEV_MOCK_PLAYERS = '0';
    assert.equal(await hasPlugin('serve', 'development'), false);
    process.env.CAPYCRAFT_DEV_MOCK_PLAYERS = '1';
    assert.equal(await hasPlugin('serve', 'development'), true);
    assert.equal(await hasPlugin('build', 'production'), false);
    assert.equal(await hasPlugin('serve', 'development', true), false);
  } finally {
    if (previous === undefined) delete process.env.CAPYCRAFT_DEV_MOCK_PLAYERS;
    else process.env.CAPYCRAFT_DEV_MOCK_PLAYERS = previous;
  }
});

test('fixture skin responses have safe fallbacks and account requests pass through', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const hook = devPlayerFixtures(new Map([['evo2', { alias: 'evo2', tabs: [] }]])).configureServer;
  assert.equal(typeof hook, 'function');
  if (typeof hook !== 'function') return;
  type Middleware = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;
  let handle: Middleware | undefined;
  hook({ middlewares: { use(middleware: Middleware) { handle = middleware; } } } as unknown as ViteDevServer);
  assert.ok(handle);
  const middleware = handle;

  function get(url: string) {
    return new Promise<{ status?: number; model?: string; body?: Buffer }>(resolve => {
      let status: number;
      let model: string;
      const response = {
        writeHead(code: number, headers: Record<string, string>) {
          status = code;
          model = headers?.['X-Minecraft-Skin-Model'];
          return this;
        },
        end(body: Buffer) { resolve({ status, model, body }); },
      };
      middleware({ method: 'GET', url } as IncomingMessage, response as unknown as ServerResponse, () => resolve({}));
    });
  }
  assert.deepEqual(await get('/api/account'), {});
  for (const category of ['achievements', 'quests']) {
    const [leaderboard, progress] = await Promise.all([
      get(`/api/leaderboard?server=evo2&category=${category}`),
      get(`/api/${category}?server=evo2&player=Nightware6&view=progress`),
    ]);
    assert.equal(progress.status, 200);
    const { completed, completedIds, total } = JSON.parse(String(progress.body));
    const score = JSON.parse(String(leaderboard.body)).scores.find(({ player }) => player === 'nightware6');
    assert.equal(completed, score.completed);
    assert.equal(completedIds.length, completed);
    assert.ok(total > completed);
  }
  for (const name of ['nugwa', 'nightware6', 'drairs']) {
    const skin = await get(`/api/players?profile=1&skin=${name}`);
    assert.equal(skin.status, 200);
    assert.equal(skin.model, name === 'nugwa' ? 'slim' : 'classic');
    assert.ok(skin.body);
    const image = await sharp(skin.body).metadata();
    assert.equal(image.format, 'png');
    assert.equal(image.width, 64);
    assert.ok(image.height === 32 || image.height === 64);
  }
});
