import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Instance } from '../server/instances.mts';
import { loadInstances } from '../server/instances.mts';
import { createLeaderboard } from '../server/leaderboard.mts';
import { createProgressSnapshots, parseProgressSnapshot } from '../server/progressSnapshot.mts';
import { isServerList } from '../src/directoryUpdates.mts';
import { leaderboardPath } from '../src/leaderboard.mts';

async function call(handler: (request: IncomingMessage, response: ServerResponse) => unknown, url: string) {
  let status = 200;
  let body: unknown;
  const response = {
    setHeader() { return this; },
    writeHead(code: number) { status = code; return this; },
    end(value: string) { body = JSON.parse(value); return this; },
  };
  await handler({ method: 'GET', url } as IncomingMessage, response as unknown as ServerResponse);
  return { status, body };
}

const route = (server: string, category: string) => `${leaderboardPath}?${new URLSearchParams({ server, category })}`;

async function withDirectory(run: (directory: string) => unknown) {
  const directory = mkdtempSync(join(tmpdir(), 'capycraft-progress-'));
  try {
    await run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('accepts exported snapshots and rejects malformed ones', () => {
  const player = { uuid: 'x', name: 'Abe', achievements: ['ftb:evolution/root'], quests: ['78397E6469FC9213'] };
  assert.deepEqual(parseProgressSnapshot({ version: 1, players: [player] }),
    { players: [{ name: 'Abe', achievements: ['ftb:evolution/root'], quests: ['78397E6469FC9213'] }] });
  assert.equal(parseProgressSnapshot({ version: 2, players: [] }), undefined);
  assert.equal(parseProgressSnapshot({ version: 1, players: [{ ...player, name: 'not a name!' }] }), undefined);
  assert.equal(parseProgressSnapshot({ version: 1, players: [{ ...player, quests: ['a', 'a'] }] }), undefined);
  assert.equal(parseProgressSnapshot({ version: 1, players: [{ ...player, achievements: [3] }] }), undefined);
  assert.equal(parseProgressSnapshot({ version: 1, players: [player, { ...player, name: 'abe' }] }), undefined);
});

test('serves ping-server leaderboards from the snapshot and follows file updates', async () => {
  await withDirectory(async directory => {
    const file = join(directory, 'evo2.json');
    const write = (players: unknown[], time: number) => {
      writeFileSync(file, JSON.stringify({ version: 1, generatedAt: 0, players }));
      utimesSync(file, time, time);
    };
    write([
      { name: 'Abe', achievements: ['a:one', 'a:two'], quests: ['0000000000000001'] },
      { name: 'Bea', achievements: ['a:one'], quests: ['0000000000000001', '0000000000000002'] },
      { name: 'Cid', achievements: [], quests: [] },
    ], 1_000);
    const evo2: Instance = {
      alias: 'evo2', tabs: [], progressSnapshot: file,
      ping: { host: '127.0.0.1', port: 25565, name: 'Evo', address: 'evo.example' },
    };
    const ping: Instance = { ...evo2, alias: 'plain', progressSnapshot: undefined };
    const instances = new Map([['evo2', evo2], ['plain', ping]]);
    const snapshots = createProgressSnapshots(instances);
    let now = 0;
    const board = () => createLeaderboard(instances, snapshots.getNames,
      { achievements: snapshots.progress('achievements'), quests: snapshots.progress('quests') },
      (_server, player) => player === 'Cid', () => now);
    const handler = board();

    assert.deepEqual(await call(handler, route('evo2', 'achievements')),
      { status: 200, body: { scores: [{ player: 'Abe', completed: 2 }, { player: 'Bea', completed: 1 }] } });
    assert.deepEqual(await call(handler, route('evo2', 'quests')),
      { status: 200, body: { scores: [{ player: 'Bea', completed: 2 }, { player: 'Abe', completed: 1 }] } });
    assert.deepEqual(await call(handler, route('plain', 'quests')), { status: 404, body: { error: 'quests_disabled' } });

    write([{ name: 'Abe', achievements: ['a:one', 'a:two', 'a:three'], quests: [] }], 2_000);
    now = 10 * 60_000;
    assert.deepEqual(await call(handler, route('evo2', 'achievements')),
      { status: 200, body: { scores: [{ player: 'Abe', completed: 3 }] } });

    writeFileSync(file, '{"version":1,"players":[{"name":"Abe"}]}');
    utimesSync(file, 3_000, 3_000);
    assert.deepEqual(await call(board(), route('evo2', 'achievements')),
      { status: 503, body: { error: 'leaderboard_unavailable' } });
  });
});

test('a ping source accepts only an absolute snapshot path', async () => {
  await withDirectory(directory => {
    const write = (progressSnapshot: unknown) => {
      mkdirSync(join(directory, 'evo2'), { recursive: true });
      writeFileSync(join(directory, 'evo2', 'server.json'), JSON.stringify({
        source: 'ping', ping: { host: '127.0.0.1', port: 25565 }, name: 'Evo', joinAddress: 'evo.example', progressSnapshot,
      }));
    };
    write('/var/lib/capycraft-progress/evo2.json');
    assert.equal(loadInstances(directory).get('evo2')?.progressSnapshot, '/var/lib/capycraft-progress/evo2.json');
    write('relative/evo2.json');
    assert.throws(() => loadInstances(directory));
  });
});

test('the directory accepts a leaderboards list and rejects unknown categories', () => {
  const server = { alias: 'evo2', tabs: [], status: 'ready', source: 'ping' };
  assert.equal(isServerList([{ ...server, leaderboards: ['achievements', 'quests'] }]), true);
  assert.equal(isServerList([{ ...server, leaderboards: ['items'] }]), false);
  assert.equal(isServerList([{ ...server, leaderboards: ['quests', 'quests'] }]), false);
});

test('the exporter counts visible advancements and team quests like WebCraft', async () => {
  await withDirectory(server => {
    const put = (path: string, text: string) => {
      mkdirSync(join(server, path, '..'), { recursive: true });
      writeFileSync(join(server, path), text);
    };
    const uuid = (n: number) => `0000000${n}-0000-0000-0000-000000000000`;
    put('run.sh', 'exec java @libraries/net/neoforged/neoforge/1.0.0/unix_args.txt nogui');
    const datapack = 'datapacks/test/data/test/advancement';
    put(`${datapack}/visible.json`, JSON.stringify({ display: { title: 'x' } }));
    put(`${datapack}/hidden.json`, JSON.stringify({ display: { title: 'x', hidden: true } }));
    put(`${datapack}/technical.json`, JSON.stringify({ criteria: {} }));
    put(`${datapack}/recipes/thing.json`, JSON.stringify({ display: { title: 'x' } }));
    put('usercache.json', JSON.stringify([{ uuid: uuid(1), name: 'Abe' }, { uuid: uuid(2), name: 'Bea' }]));
    const done = { done: true };
    put(`world/players/advancements/${uuid(1)}.json`, JSON.stringify({
      'test:visible': done, 'test:hidden': done, 'test:technical': done, 'test:recipes/thing': done, 'test:gone': done,
    }));
    put(`world/players/advancements/${uuid(2)}.json`, JSON.stringify({ 'test:visible': { done: false } }));
    put('config/ftbquests/quests/chapters/main.json5', `{
      id: "0000000000000010", // chapter
      quests: [ { id: "00000000000000A1", tasks: [ { id: "00000000000000B1", }, ], }, { id: "FFFFFFFFFFFFFFFF" }, ],
    }`);
    put('config/ftbquests/quests/chapters/secret.json5', '{ id: "0000000000000020", always_invisible: true, quests: [ { id: "00000000000000C1" } ] }');
    put('world/ftbteams/party/party.json5', `{ id: "party", ranks: { "${uuid(1)}": "owner", "${uuid(2)}": "member", }, }`);
    // 161 = 0xA1, 177 = a task, -1 = 0xFFFFFFFFFFFFFFFF as a signed long, 193 is in the invisible chapter.
    put('world/ftbquests/party.json5', '{ completed: { "161": 1L, "177": 1L, "-1": 2L, "193": 3L, }, }');

    const output = join(server, 'out', 'progress.json');
    const script = fileURLToPath(new URL('../scripts/export-ftb-progress.py', import.meta.url));
    execFileSync('python3', ['-I', script, '--server-dir', server, '--output', output], { stdio: 'pipe' });
    const snapshot = JSON.parse(execFileSync('cat', [output], { encoding: 'utf8' }));
    assert.deepEqual(snapshot.totals, { achievements: 1, quests: 2 });
    assert.deepEqual(snapshot.players.map(({ name, achievements, quests }: Record<string, unknown>) => ({ name, achievements, quests })), [
      { name: 'Abe', achievements: ['test:visible'], quests: ['00000000000000A1', 'FFFFFFFFFFFFFFFF'] },
      { name: 'Bea', achievements: [], quests: ['00000000000000A1', 'FFFFFFFFFFFFFFFF'] },
    ]);
    assert.ok(parseProgressSnapshot(snapshot));
  });
});
