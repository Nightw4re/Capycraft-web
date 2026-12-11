import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createAccountApi } from '../server/accounts.mts';
import { projectRosterPrivacy } from '../server/onlinePlayers.mts';
import { createLocalEquipment } from '../server/localEquipment.mts';

test('privacy follows the verified UUID across current names and shields cached roster timestamps', t => {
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
    INSERT INTO minecraft_account_links VALUES ('clerk', 'one', 'uuid', 'Original', 'attempt');
    INSERT INTO webcraft_roster VALUES ('one', 'uuid', 'Renamed');
  `);
  privacy.setHidden('one', 'uuid', ['lastSeen', 'equipment']);
  assert.equal(privacy.hasHidden('one', 'original'), true);
  assert.equal(privacy.hasHidden('one', 'RENAMED', 'lastSeen'), true);
  assert.equal(privacy.hasHidden('one', 'Renamed', 'inventory'), false);
  assert.equal(privacy.hasHidden('two', 'Renamed'), false);
  const state = { status: 'ready' as const, players: [{ name: 'Renamed', pingMillis: 1 }],
    previousPlayers: [{ name: 'Original', playTimeMinutes: 10, lastSeenAt: 123 },
      { name: 'Public', playTimeMinutes: 10, lastSeenAt: 456 }] };
  assert.deepEqual(projectRosterPrivacy(state, name => privacy.hasHidden('one', name, 'lastSeen')), {
    status: 'ready', players: [{ name: 'Renamed', pingMillis: 1, lastSeenHidden: true }],
    previousPlayers: [{ name: 'Original', playTimeMinutes: 10 }, state.previousPlayers[1]],
  });
  assert.equal(state.previousPlayers[0].lastSeenAt, 123);
  privacy.setHidden('one', 'uuid', []);
  assert.equal(privacy.hasHidden('one', 'Renamed'), false);
});

test('global privacy covers every linked identity and restores per-instance settings on disable', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  database.exec(`
    CREATE TABLE players (uuid TEXT, name TEXT);
    CREATE TABLE server_players (server TEXT, uuid TEXT, name TEXT);
    CREATE TABLE player_stats (server TEXT, uuid TEXT, name TEXT);
  `);
  const { privacy } = createAccountApi(database, new Map());
  database.exec(`
    INSERT INTO capycraft_accounts VALUES ('clerk', 0);
    INSERT INTO minecraft_account_links VALUES ('clerk', 'atm10', 'uuid', 'Player', 'attempt');
    INSERT INTO minecraft_account_links VALUES ('clerk', 'evo2', 'second', 'Another', 'second-attempt');
  `);
  privacy.setHidden('atm10', 'uuid', ['quests']);
  privacy.setHidden('evo2', 'second', ['inventory']);
  privacy.setGlobal('clerk', true, ['equipment']);
  for (const [server, player] of [['atm10', 'Player'], ['evo2', 'Another']]) {
    assert.equal(privacy.hasHidden(server, player), true);
    assert.equal(privacy.hasHidden(server, player, 'equipment'), true);
    assert.equal(privacy.hasHidden(server, player, 'inventory'), false);
    assert.equal(privacy.hasHidden(server, player, 'quests'), false);
  }
  database.exec("INSERT INTO minecraft_account_links VALUES ('clerk', 'evo2', 'third', 'NewPlayer', 'third-attempt')");
  assert.equal(privacy.hasHidden('evo2', 'NewPlayer', 'equipment'), true);
  privacy.setGlobal('clerk', true, []);
  assert.equal(privacy.hasHidden('evo2', 'Another'), false);
  privacy.setGlobal('clerk', false, []);
  assert.equal(privacy.hasHidden('atm10', 'Player', 'quests'), true);
  assert.equal(privacy.hasHidden('evo2', 'Another', 'inventory'), true);
  assert.equal(privacy.hasHidden('atm10', 'Player', 'inventory'), false);
});

test('migration joins the previously effective restrictions without re-enabling a disabled override on restart', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  database.exec(`
    CREATE TABLE capycraft_accounts (clerk_user_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
    CREATE TABLE minecraft_account_links (
      clerk_user_id TEXT NOT NULL, server TEXT NOT NULL, uuid TEXT NOT NULL, name TEXT NOT NULL, attempt_id TEXT NOT NULL,
      PRIMARY KEY (clerk_user_id, server, uuid), UNIQUE (server, uuid)
    );
    CREATE TABLE minecraft_player_privacy (server TEXT NOT NULL, uuid TEXT NOT NULL, hidden TEXT NOT NULL, PRIMARY KEY (server, uuid));
    CREATE TABLE minecraft_identity_privacy (
      clerk_user_id TEXT NOT NULL, uuid TEXT NOT NULL, enabled INTEGER NOT NULL, hidden TEXT, PRIMARY KEY (clerk_user_id, uuid)
    );
    INSERT INTO capycraft_accounts VALUES ('clerk', 0);
    INSERT INTO minecraft_account_links VALUES
      ('clerk', 'atm10', 'first', 'Player', 'attempt'), ('clerk', 'evo2', 'second', 'Another', 'second-attempt');
    INSERT INTO minecraft_identity_privacy VALUES ('clerk', 'first', 1, '["quests"]'), ('clerk', 'second', 0, '["equipment"]');
    INSERT INTO minecraft_player_privacy VALUES ('atm10', 'first', '["achievements"]'), ('evo2', 'second', '["inventory"]');
  `);
  const { privacy } = createAccountApi(database, new Map());
  assert.deepEqual(privacy.preferences('clerk').globalPrivacy, { enabled: true, hidden: ['inventory', 'quests'] });
  privacy.setGlobal('clerk', false, ['quests']);
  assert.deepEqual(createAccountApi(database, new Map()).privacy.preferences('clerk').globalPrivacy,
    { enabled: false, hidden: ['quests'] });
  assert.deepEqual(privacy.getHidden('atm10', 'first'), ['achievements']);
  assert.deepEqual(privacy.getHidden('evo2', 'second'), ['inventory']);
});

test('equipment responses honor privacy even when an outage serves a cached loadout with hotbar data', async t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const origin = 'http://127.0.0.1:8765';
  const equipment = createLocalEquipment(database, {
    CAPYCRAFT_LOCAL_EQUIPMENT_URL: origin,
    CAPYCRAFT_LOCAL_EQUIPMENT_TOKEN: 'a'.repeat(43),
    CAPYCRAFT_LOCAL_EQUIPMENT_PLAYER: 'Example',
  });
  const cached = JSON.stringify({ player: 'Example', slots: { head: null, '0': null }, selectedSlot: 0 });
  database.prepare('INSERT INTO player_equipment VALUES (?, ?, ?, ?, ?, ?)').run('one', 'example', 'loadout', origin, cached, 123);
  const fetcher = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  async function read(view: string, hidden: boolean, inventoryHidden: boolean) {
    let status;
    let result;
    const request = { headers: { host: 'localhost' }, socket: { remoteAddress: '127.0.0.1' } } as IncomingMessage;
    const response = {
      writeHead(code: number) { status = code; return this; },
      end(body: string) { result = JSON.parse(body); },
    } as ServerResponse;
    await equipment.serve(request, response, 'one', origin, 'Example', view, null, () => hidden, () => inventoryHidden);
    return { status, result };
  }
  assert.equal((await read('inventory', true, true)).status, 404);
  assert.equal((await read('loadout', true, false)).status, 404);
  assert.equal(fetcher.mock.callCount(), 0);
  assert.deepEqual(await read('loadout', false, true), {
    status: 200, result: { player: 'Example', slots: { head: null }, savedAt: 123 },
  });
});
