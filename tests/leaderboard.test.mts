import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createAccountApi } from '../server/accounts.mts';
import { createAchievements } from '../server/achievements.mts';
import type { Instance } from '../server/instances.mts';
import { createLeaderboard } from '../server/leaderboard.mts';
import { createQuests } from '../server/quests.mts';
import { createProgressCache } from '../server/progressCache.mts';
import { leaderboardPath, readLeaderboardScores } from '../src/leaderboard.mts';

type Handler = (request: IncomingMessage, response: ServerResponse) => unknown;

async function call(handler: Handler, url: string, method = 'GET') {
  let status = 200;
  let body: unknown;
  const headers = new Map<string, string>();
  const response = {
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); return this; },
    writeHead(code: number) { status = code; return this; },
    end(value: string) { body = JSON.parse(value); return this; },
  };
  await handler({ method, url } as IncomingMessage, response as unknown as ServerResponse);
  return { status, headers, body };
}

const alpha: Instance = {
  alias: 'alpha', tabs: ['achievements', 'quests'], webcraft: {
    origin: 'http://127.0.0.1', tokenEnv: 'CAPYCRAFT_TEST_RANK_TOKEN', info: 'public', status: 'public',
    directoryTransport: 'http', playerHistory: false, achievements: true, quests: true,
  },
};
const instances = new Map([['alpha', alpha], ['beta', { ...alpha, alias: 'beta' }]]);
const route = (server: string, category: string) => `${leaderboardPath}?${new URLSearchParams({ server, category })}`;

function score(player: string, completed: number) {
  return { body: JSON.stringify({ player, completed, completedIds: Array.from({ length: completed }, (_, index) => index) }) };
}

test('shares one five-minute fill per instance and category and ranks matching players', async () => {
  let now = 0;
  const rosterReads: string[] = [];
  const called: string[] = [];
  const handler = createLeaderboard(instances, async server => {
    rosterReads.push(server);
    return ['Zed', 'Abe', 'Bea', 'Missing', 'Cid'];
  }, {
    async achievements(server, player) {
      called.push(`${server}/${player}`);
      if (player === 'Missing') return { status: 404, error: 'player_not_found' };
      return score(player, player === 'Zed' ? 3 : 2);
    },
    async quests(server, player) {
      called.push(`${server}/quests/${player}`);
      if (player === 'Missing') return { status: 404, error: 'team_progress_unavailable' };
      return score(player, 0);
    },
  }, undefined, () => now);
  const board = route('alpha', 'achievements');
  const [first, second] = await Promise.all([call(handler, board), call(handler, board)]);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.deepEqual(first, second);
  assert.deepEqual(readLeaderboardScores(first.body), [
    { player: 'Zed', completed: 3 }, { player: 'Abe', completed: 2 }, { player: 'Bea', completed: 2 },
  ]);
  assert.equal(called.length, 5);
  now += 5 * 60_000 - 1;
  await call(handler, board);
  assert.deepEqual(rosterReads, ['alpha']);
  await call(handler, route('alpha', 'quests'));
  await call(handler, route('beta', 'achievements'));
  assert.deepEqual(rosterReads, ['alpha', 'alpha', 'beta']);
  now++;
  await call(handler, board);
  assert.deepEqual(rosterReads, ['alpha', 'alpha', 'beta', 'alpha']);
});

test('removes private players from cached results and avoids loading initially hidden players', async () => {
  const hidden = new Set(['AlreadyHidden']);
  const called: string[] = [];
  const loadProgress = async (_server: string, player: string) => {
    called.push(player);
    return score(player, 1);
  };
  const handler = createLeaderboard(instances, async () => ['A', 'B', 'C', 'D', 'AlreadyHidden'], {
    achievements: loadProgress, quests: loadProgress,
  }, (_server, player) => hidden.has(player));
  const board = route('alpha', 'quests');
  assert.deepEqual(readLeaderboardScores((await call(handler, board)).body)?.map(row => row.player), ['A', 'B', 'C']);
  assert.deepEqual(called, ['A', 'B', 'C', 'D']);
  hidden.add('A');
  assert.deepEqual(readLeaderboardScores((await call(handler, board)).body)?.map(row => row.player), ['B', 'C', 'D']);
  assert.deepEqual(called, ['A', 'B', 'C', 'D']);
  hidden.delete('AlreadyHidden');
  handler.invalidate('alpha');
  assert.ok(called.includes('A'));
  assert.deepEqual(readLeaderboardScores((await call(handler, board)).body)?.map(row => row.player), ['AlreadyHidden', 'B', 'C']);
  assert.deepEqual(called, ['A', 'B', 'C', 'D', 'B', 'C', 'D', 'AlreadyHidden']);
});

test('leaderboard readers bypass the short profile SQL cache for both categories', async t => {
  const tokenName = alpha.webcraft!.tokenEnv!;
  const previous = process.env[tokenName];
  process.env[tokenName] = 'a'.repeat(43);
  const db = new DatabaseSync(':memory:');
  t.after(() => {
    db.close();
    if (previous === undefined) delete process.env[tokenName];
    else process.env[tokenName] = previous;
  });
  let reads = 0;
  const cache = createProgressCache(db, async () => { reads++; return 'version'; });
  const uuid = '10000000-0000-0000-0000-000000000000';
  const achievements = createAchievements(instances, async () => ['A'], cache);
  const quests = createQuests(instances, async () => ({ uuid, name: 'A' }), cache);
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({ total: 1, completed: 0, completedIds: [] }));
  for (const [handler, feature, player, path] of [
    [achievements, 'achievements', 'A', '/api/achievements'], [quests, 'quests', uuid, '/api/quests'],
  ] as const) {
    const saved = await cache('alpha', feature, player);
    saved.save({ player: 'A', completed: 1, total: 1, completedIds: ['a'] });
    const url = `${path}?server=alpha&player=A&view=progress`;
    assert.equal((await call(handler, url)).body.completed, 1);
    const previousReads = reads;
    const result = await handler.getLeaderboardProgress('alpha', 'A');
    assert.ok('body' in result);
    assert.equal(JSON.parse(result.body).completed, 0);
    assert.equal(reads, previousReads);
  }
  assert.equal(upstream.mock.callCount(), 2);
});

test('caches upstream failures and rejects unsupported requests without loading a roster', async () => {
  let calls = 0;
  const unavailable = async () => {
    calls++;
    return { status: 503, error: 'achievements_unavailable' };
  };
  const handler = createLeaderboard(instances, async () => ['A'], { achievements: unavailable, quests: unavailable });
  assert.equal((await call(handler, route('alpha', 'achievements'), 'POST')).status, 405);
  assert.equal((await call(handler, route('alpha', 'unknown'))).status, 400);
  assert.equal((await call(handler, route('missing', 'achievements'))).status, 404);
  assert.equal(calls, 0);
  assert.equal((await call(handler, route('alpha', 'achievements'))).status, 503);
  assert.equal((await call(handler, route('alpha', 'achievements'))).status, 503);
  assert.equal(calls, 1);
});

test('public progress loses access when a preference changes during an upstream read', async t => {
  const tokenName = alpha.webcraft!.tokenEnv!;
  const previous = process.env[tokenName];
  process.env[tokenName] = 'a'.repeat(43);
  t.after(() => {
    if (previous === undefined) delete process.env[tokenName];
    else process.env[tokenName] = previous;
  });
  let hide = false;
  const canRead = () => !hide;
  const upstream = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    hide = true;
    const id = url.pathname.endsWith('/advancements') ? 'example:a' : 'a';
    return Response.json({ total: 1, completed: 1, completedIds: [id] });
  });
  const achievements = createAchievements(instances, async () => ['A'], undefined, canRead);
  const quests = createQuests(instances, async () => ({ uuid: '10000000-0000-0000-0000-000000000000', name: 'A' }),
    undefined, canRead);
  for (const [handler, path] of [[achievements, '/api/achievements'], [quests, '/api/quests']] as const) {
    hide = false;
    const url = `${path}?server=alpha&player=A&view=progress`;
    const response = await call(handler, url);
    assert.equal(response.status, 404);
    assert.deepEqual(response.body, { error: 'player_not_found' });
    const before = upstream.mock.callCount();
    assert.equal((await call(handler, url)).status, 404);
    assert.equal(upstream.mock.callCount(), before);
  }
  assert.equal(upstream.mock.callCount(), 2);
});

test('leaderboard privacy follows the category, so hiding inventory keeps a linked player on both boards', async t => {
  // Regression: the API checked privacy without a category, so any hidden field (here only inventory)
  // removed a linked player from every Advancements and Quests board on every linked server.
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  database.exec(`
    CREATE TABLE players (uuid TEXT, name TEXT);
    CREATE TABLE webcraft_roster (server TEXT, uuid TEXT, name TEXT);
    CREATE TABLE server_players (server TEXT, uuid TEXT, name TEXT);
    CREATE TABLE player_stats (server TEXT, uuid TEXT, name TEXT);
  `);
  const { privacy } = createAccountApi(database, new Map());
  database.exec(`
    INSERT INTO capycraft_accounts VALUES ('clerk', 0);
    INSERT INTO minecraft_account_links VALUES ('clerk', 'alpha', 'linked-uuid', 'Linked', 'attempt');
    INSERT INTO minecraft_account_links VALUES ('clerk', 'beta', 'linked-uuid', 'Linked', 'second-attempt');
  `);
  const scores: Record<string, number> = { Linked: 536, Unlinked: 485, Other: 348 };
  const progress = async (_server: string, player: string) => score(player, scores[player]);
  // The same wiring as server/index.mts
  const handler = createLeaderboard(instances, async () => Object.keys(scores), { achievements: progress, quests: progress },
    (server, name, category) => privacy.hasHidden(server, name, category));
  const board = async (server: string, category: string) => {
    handler.invalidate(server);
    const { status, body } = await call(handler, route(server, category));
    assert.equal(status, 200);
    return readLeaderboardScores(body)?.map(entry => entry.player);
  };

  privacy.setGlobal('clerk', true, ['inventory']);
  assert.equal(privacy.hasHidden('alpha', 'Linked'), true, 'the uncategorized check still reports a hidden field');
  for (const server of ['alpha', 'beta']) {
    for (const category of ['achievements', 'quests']) {
      assert.deepEqual(await board(server, category), ['Linked', 'Unlinked', 'Other'], `${server} ${category}`);
    }
  }

  // Hiding one category removes the player from that board only, on every server the global setting covers.
  privacy.setGlobal('clerk', true, ['inventory', 'achievements']);
  for (const server of ['alpha', 'beta']) {
    assert.deepEqual(await board(server, 'achievements'), ['Unlinked', 'Other'], server);
    assert.deepEqual(await board(server, 'quests'), ['Linked', 'Unlinked', 'Other'], server);
  }

  // Per-instance settings apply to their own server and category.
  privacy.setGlobal('clerk', false, []);
  privacy.setHidden('alpha', 'linked-uuid', ['quests', 'equipment']);
  privacy.setHidden('beta', 'linked-uuid', ['lastSeen', 'inventory']);
  assert.deepEqual(await board('alpha', 'quests'), ['Unlinked', 'Other']);
  assert.deepEqual(await board('alpha', 'achievements'), ['Linked', 'Unlinked', 'Other']);
  assert.deepEqual(await board('beta', 'quests'), ['Linked', 'Unlinked', 'Other']);
  assert.deepEqual(await board('beta', 'achievements'), ['Linked', 'Unlinked', 'Other']);
});

test('keeps serving the last good board while a rebuild fails, then switches to the next good one', async () => {
  let time = 0;
  let failing = false;
  let calls = 0;
  const points: Record<string, number> = { A: 3, B: 2 };
  const progress = async (_server: string, player: string) => {
    calls++;
    return failing ? { status: 503, error: 'achievements_unavailable' } : score(player, points[player]);
  };
  const handler = createLeaderboard(instances, async () => ['A', 'B'], { achievements: progress, quests: progress },
    undefined, () => time);
  const first = await call(handler, route('alpha', 'achievements'));
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { scores: [{ player: 'A', completed: 3 }, { player: 'B', completed: 2 }] });

  failing = true;
  time += 5 * 60_000;
  const before = calls;
  const stale = await call(handler, route('alpha', 'achievements'));
  assert.equal(stale.status, 200);
  assert.deepEqual(stale.body, first.body);
  assert.ok(calls > before, 'the expired board was rebuilt');

  const failedAt = calls;
  assert.deepEqual((await call(handler, route('alpha', 'achievements'))).body, first.body);
  assert.equal(calls, failedAt, 'a failure is still cached for one second');
  time += 1000;
  assert.deepEqual((await call(handler, route('alpha', 'achievements'))).body, first.body);
  assert.ok(calls > failedAt, 'a failed rebuild is retried after one second');

  failing = false;
  points.B = 5;
  time += 1000;
  assert.deepEqual((await call(handler, route('alpha', 'achievements'))).body,
    { scores: [{ player: 'B', completed: 5 }, { player: 'A', completed: 3 }] });
});

test('a failed rebuild never borrows another instance or category board and still hides private players', async () => {
  let time = 0;
  let failing = false;
  const hidden = new Set<string>();
  const progress = async (_server: string, player: string) =>
    failing ? { status: 503, error: 'leaderboard_unavailable' } : score(player, player === 'A' ? 4 : 1);
  const handler = createLeaderboard(instances, async () => ['A', 'B'], { achievements: progress, quests: progress },
    (_server, player) => hidden.has(player), () => time);
  assert.equal((await call(handler, route('alpha', 'achievements'))).status, 200);

  failing = true;
  assert.equal((await call(handler, route('alpha', 'quests'))).status, 503);
  assert.equal((await call(handler, route('beta', 'achievements'))).status, 503);

  hidden.add('A');
  handler.invalidate('alpha');
  const stale = await call(handler, route('alpha', 'achievements'));
  assert.equal(stale.status, 200);
  assert.deepEqual(stale.body, { scores: [{ player: 'B', completed: 1 }] });
});
