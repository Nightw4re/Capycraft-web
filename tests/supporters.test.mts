import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { ClerkClient } from '@clerk/backend';
import { createSupporters, displayName, parseYuzuFile } from '../server/supporters.mts';

const yuzuId = '100000000000000001';
const otherId = '100000000000000002';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'yuzu-'));
  const file = join(dir, 'yuzu-club.json');
  writeFileSync(file, JSON.stringify({ discordIds: [yuzuId, 'not-an-id'] }));
  const database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE minecraft_account_links (clerk_user_id TEXT, server TEXT, uuid TEXT, name TEXT, attempt_id TEXT) STRICT;
    INSERT INTO minecraft_account_links VALUES ('user_yuzu', 'atm10', 'u1', 'Nugwa', 'a'), ('user_other', 'atm10', 'u2', 'Steve', 'b');`);
  const users = [
    { id: 'user_yuzu', fullName: 'Nugwa', username: null, externalAccounts: [{ provider: 'oauth_discord', providerUserId: yuzuId, username: 'nugwa' }] },
    { id: 'user_other', fullName: null, username: 'steve', externalAccounts: [{ provider: 'oauth_discord', providerUserId: otherId, username: 'steve' }] },
    { id: 'user_email', fullName: 'Email Only', username: null, externalAccounts: [] },
  ];
  const clerk = { users: { getUserList: async () => ({ data: users, totalCount: users.length }) } } as unknown as ClerkClient;
  return { supporters: createSupporters(database, clerk, file) };
}

async function feed(supporters: ReturnType<typeof setup>['supporters']) {
  let body = '';
  const response = { setHeader() {}, writeHead() { return this; }, end(text: string) { body = text; } };
  await supporters.serve({ method: 'GET' } as never, response as never);
  return JSON.parse(body);
}

test('parses only valid Discord IDs from the shared file', () => {
  assert.deepEqual([...parseYuzuFile(JSON.stringify({ discordIds: [yuzuId, 'x', 5] }))], [yuzuId]);
  assert.equal(parseYuzuFile('{}').size, 0);
});

test('cleans display names', () => {
  assert.equal(displayName('  Nug\u0000wa <b>  '), 'Nugwa b');
  assert.equal(displayName(undefined), '');
});

test('reports Yuzu Club status through the linked Discord account', async () => {
  const { supporters } = setup();
  assert.deepEqual(await supporters.status('user_yuzu'), { yuzu: true, showInThanks: false });
  assert.deepEqual(await supporters.status('user_other'), { yuzu: false, showInThanks: false });
  assert.deepEqual(await supporters.status('user_email'), { yuzu: false, showInThanks: false });
});

test('badges linked Minecraft names but lists only members who opted in', async () => {
  const { supporters } = setup();
  assert.deepEqual(await feed(supporters), { thanks: [], players: { atm10: ['nugwa'] } });
  supporters.setShowInThanks('user_yuzu', true);
  supporters.setShowInThanks('user_other', true); // not a member: never listed
  assert.deepEqual((await feed(supporters)).thanks, ['Nugwa']);
  supporters.setShowInThanks('user_yuzu', false);
  assert.deepEqual((await feed(supporters)).thanks, []);
});
