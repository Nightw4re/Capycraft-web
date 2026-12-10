import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import type { ClerkClient } from '@clerk/backend';
import { createSupporters, displayName, parseYuzuFile } from '../server/supporters.mts';
import { createAccountApi } from '../server/accounts.mts';
import { isSupportersFeed } from '../src/supporters.mts';

const yuzuId = '100000000000000001';
const otherId = '100000000000000002';

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'yuzu-'));
  const file = join(dir, 'yuzu-club.json');
  writeFileSync(file, JSON.stringify({ discordIds: [yuzuId, 'not-an-id'] }));
  const database = new DatabaseSync(':memory:');
  t.after(() => { database.close(); rmSync(dir, { recursive: true, force: true }); });
  const { privacy } = createAccountApi(database, new Map());
  database.exec(`INSERT INTO capycraft_accounts VALUES ('user_yuzu', 0), ('user_other', 0);
    INSERT INTO minecraft_account_links VALUES ('user_yuzu', 'atm10', 'u1', 'Nugwa', 'a'),
      ('user_yuzu', 'evo2', 'u1', 'nugwa', ''), ('user_other', 'atm10', 'u2', 'Steve', 'b');`);
  const users = [
    { id: 'user_yuzu', fullName: 'Nugwa on Discord', username: null, externalAccounts: [
      { provider: 'oauth_discord', providerUserId: yuzuId, username: 'nugwa', imageUrl: `https://cdn.discordapp.com/avatars/${yuzuId}/id.png` },
    ] },
    { id: 'user_other', fullName: null, username: 'steve', externalAccounts: [{ provider: 'oauth_discord', providerUserId: otherId, username: 'steve' }] },
    { id: 'user_email', fullName: 'Email Only', username: null, externalAccounts: [] },
  ];
  const clerk = { users: { getUserList: async () => ({ data: users, totalCount: users.length }) } } as unknown as ClerkClient;
  return { supporters: createSupporters(database, clerk, file), privacy, database };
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

test('reports Yuzu Club status through the linked Discord account', async t => {
  const { supporters } = setup(t);
  assert.deepEqual(await supporters.status('user_yuzu'), { yuzu: true, showInThanks: false });
  assert.deepEqual(await supporters.status('user_other'), { yuzu: false, showInThanks: false });
  assert.deepEqual(await supporters.status('user_email'), { yuzu: false, showInThanks: false });
});

test('badges canonical names on both instances and publishes identities and showcase entries only after opt-in', async t => {
  const { supporters, privacy, database } = setup(t);
  assert.deepEqual(await feed(supporters), { thanks: [], players: { atm10: ['nugwa'], evo2: ['nugwa'] }, profiles: [], showcase: [] });
  supporters.setShowInThanks('user_yuzu', true);
  supporters.setShowInThanks('user_other', true); // not a member: never listed
  const clerk = await feed(supporters);
  assert.ok(isSupportersFeed(clerk));
  assert.deepEqual(clerk.thanks, ['Nugwa on Discord']);
  assert.equal(clerk.profiles?.[0].identity, 'clerk');
  assert.match(clerk.profiles?.[0].avatar ?? '', /^\/api\/supporters\?avatar=[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(clerk).includes(yuzuId));
  assert.deepEqual(clerk.showcase, ['nugwa']);
  privacy.setProfile('user_yuzu', 'minecraft');
  supporters.invalidate();
  assert.deepEqual((await feed(supporters)).profiles, [{ name: 'Nugwa', identity: 'minecraft' }]);
  database.exec("DELETE FROM minecraft_account_links WHERE clerk_user_id = 'user_yuzu'");
  supporters.invalidate();
  const unlinked = await feed(supporters);
  assert.equal(unlinked.profiles[0].identity, 'clerk');
  assert.deepEqual(unlinked.showcase, []);
  supporters.setShowInThanks('user_yuzu', false);
  assert.deepEqual((await feed(supporters)).thanks, []);
});

test('public avatar references proxy the image only while its supporter is opted in', async t => {
  const { supporters } = setup(t);
  supporters.setShowInThanks('user_yuzu', true);
  const { profiles: [{ avatar }] } = await feed(supporters);
  const image = Buffer.from([137, 80, 78, 71]);
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response(image, {
    headers: { 'Content-Type': 'image/png' },
  }));
  async function getAvatar() {
    let status;
    let body;
    const response = {
      setHeader() {},
      writeHead(code: number) { status = code; return this; },
      end(value: Buffer) { body = value; },
    };
    await supporters.serve({ method: 'GET', url: avatar } as never, response as never);
    return { status, body };
  }
  assert.deepEqual(await getAvatar(), { status: 200, body: image });
  supporters.setShowInThanks('user_yuzu', false);
  assert.deepEqual(await getAvatar(), { status: 404, body: undefined });
  assert.equal(upstream.mock.callCount(), 1);
});

test('one supporter can choose a different public profile and showcase character', async t => {
  const { supporters, privacy, database } = setup(t);
  const first = database.prepare("SELECT uuid FROM minecraft_account_links WHERE clerk_user_id = 'user_yuzu' AND server = 'atm10'").get()?.uuid;
  assert.ok(first);
  database.exec("INSERT INTO minecraft_account_links VALUES ('user_yuzu', 'atm10', 'other', 'Another', 'verified')");
  database.prepare("INSERT INTO minecraft_identity_choices VALUES ('user_yuzu', ?, 'other')").run(first);
  supporters.setShowInThanks('user_yuzu', true);
  privacy.setProfile('user_yuzu', 'minecraft');
  const visible = await feed(supporters);
  assert.deepEqual(visible.profiles, [{ name: 'Nugwa', identity: 'minecraft' }]);
  assert.deepEqual(visible.showcase, ['another']);
  assert.deepEqual(visible.players.atm10, ['another', 'nugwa']);
});

test('a recycled roster name suppresses the ambiguous badge and falls back to the Clerk profile if all links conflict', async t => {
  const { supporters, privacy, database } = setup(t);
  supporters.setShowInThanks('user_yuzu', true);
  privacy.setProfile('user_yuzu', 'minecraft');
  const record = database.prepare("INSERT INTO webcraft_roster VALUES (?, 'different-uuid', 'NUGWA', 0)");

  record.run('atm10');
  supporters.invalidate();
  const scoped = await feed(supporters);
  assert.deepEqual(scoped.players, { evo2: ['nugwa'] });
  assert.deepEqual(scoped.profiles, [{ name: 'nugwa', identity: 'minecraft' }]);

  record.run('evo2');
  supporters.invalidate();
  const ambiguous = await feed(supporters);
  assert.deepEqual(ambiguous.players, {});
  assert.deepEqual(ambiguous.showcase, []);
  assert.equal(ambiguous.profiles[0].identity, 'clerk');
  assert.equal(privacy.preferences('user_yuzu').profile, 'minecraft');
  assert.equal(database.prepare("SELECT count(*) AS count FROM minecraft_account_links WHERE clerk_user_id = 'user_yuzu'").get()?.count, 2);
});
