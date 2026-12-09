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
