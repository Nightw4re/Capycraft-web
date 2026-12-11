import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createAccountApi } from '../server/accounts.mts';
import type { Instance } from '../server/instances.mts';

const site = 'http://127.0.0.1:5173';
const issuer = 'clerk-fixture.accounts.dev';
const bearer = 'test_'.repeat(10);
const code = 'Abc_234-defG567Z';
const otherCode = 'Abc_234-defG567X';
const retryCode = 'Abc_234-defG567R';
const additionalCode = 'Abc_234-defG567T';
const additionalUuid = '67d6a036-40b5-48be-90d9-52c035624832';
const uuid = 'bb019a8e-de4b-4674-a886-70188c2f4c3b';
const otherUuid = '1f79b823-0381-40a5-9db5-024789411eaf';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

test('Clerk sessions, WebCraft recovery and persistent Minecraft ownership', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'capycraft-accounts-'));
  const file = join(directory, 'players.sqlite');
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = {
    VITE_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from(`${issuer}$`).toString('base64')}`,
    CLERK_SECRET_KEY: 'sk_test_fixture',
    CLERK_JWT_KEY: keys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    CLERK_AUTHORIZED_ORIGINS: site,
    CLERK_TELEMETRY_DISABLED: '1',
    CAPYCRAFT_TEST_LINK_TOKEN: bearer,
  };
  for (const [key, value] of Object.entries(env)) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }

  function token(sub: string, sid: string, claims = {}) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const payload = [
      encode({ alg: 'RS256', typ: 'JWT', kid: 'fixture', cat: 'cl_B7d4PD111AAA' }),
      encode({ iss: `https://${issuer}`, sub, sid, azp: site, iat: now, nbf: now - 1, exp: now + 120, v: 2, ...claims }),
    ].join('.');
    return `${payload}.${sign('RSA-SHA256', Buffer.from(payload), keys.privateKey).toString('base64url')}`;
  }
  const calls: Array<{ code: string; attemptId: string }> = [];
  const webcraft = createServer(async (request, response) => {
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/api/v1/internal/account-links/redeem');
    assert.equal(request.headers.authorization, `Bearer ${bearer}`);
    assert.equal(request.headers['content-type'], 'application/json');
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    assert.deepEqual(Object.keys(body).sort(), ['attemptId', 'code']);
    assert.match(body.attemptId, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    const previous = calls.find(call => call.code === body.code);
    calls.push(body);
    if (body.code === retryCode && !previous) {
      // WebCraft records the receipt, but Capycraft does not receive the response.
      request.socket.destroy();
      return;
    }
    response.setHeader('Content-Type', 'application/json');
    if (body.code === retryCode) assert.equal(body.attemptId, previous?.attemptId);
    if (body.code === 'Limit_123456789A') {
      response.writeHead(429, { 'Retry-After': '25' }).end('{"error":"rate_limited"}');
    } else if (body.code === 'Offline_12345678') {
      response.writeHead(503).end('{"error":"unavailable"}');
    } else if ([code, otherCode, retryCode, additionalCode].includes(body.code)) {
      response.end(JSON.stringify(body.code === retryCode
        ? { uuid: otherUuid, name: 'OtherPlayer' } : body.code === additionalCode
          ? { uuid: additionalUuid, name: 'AnotherPlayer' } : { uuid, name: 'ExamplePlayer' }));
    } else {
      response.writeHead(404).end('{"error":"invalid_code"}');
    }
  });
  const origin = await listen(webcraft);
  t.after(() => { webcraft.closeAllConnections(); webcraft.close(); });
  const webcraftConfig = {
    origin, tokenEnv: 'CAPYCRAFT_TEST_LINK_TOKEN', accountLinks: true, info: 'public', status: 'public',
    directoryTransport: 'http', playerHistory: false,
  } as const;
  const instances: ReadonlyMap<string, Instance> = new Map([
    ...['universum', 'second'].map(alias => [alias, { alias, tabs: [], webcraft: webcraftConfig }] as const),
    ['offline', { alias: 'offline', tabs: [] }],
    ['roster-only', { alias: 'roster-only', tabs: [], webcraft: { ...webcraftConfig, accountLinks: false, playerRoster: true, accountRoster: true } }],
  ]);
  let database = new DatabaseSync(file);
  t.after(async () => {
    database.close();
    await rm(directory, { recursive: true, force: true });
  });
  database.exec("CREATE TABLE players (uuid TEXT PRIMARY KEY); INSERT INTO players VALUES ('legacy')");
  let handler = createAccountApi(database, instances);
  const api = createServer((request, response) => void handler(request, response));
  const apiOrigin = await listen(api);
  t.after(() => { api.closeAllConnections(); api.close(); });

  const alice = token('user_alice', 'sess_first');
  const bob = token('user_bob', 'sess_bob');
  const get = (jwt?: string) => fetch(`${apiOrigin}/api/account`, {
    headers: jwt ? { Authorization: `Bearer ${jwt}` } : {},
  });
  const post = (jwt: string, gameCode: string, server = 'universum', requestOrigin = site) =>
    fetch(`${apiOrigin}/api/account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, Origin: requestOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ server, code: gameCode }),
    });

  assert.equal((await get()).status, 401);
  assert.equal((await get(`${alice.slice(0, -8)}12345678`)).status, 401);
  assert.equal((await get(token('user_alice', 'sess_old', { exp: 1 }))).status, 401);
  assert.equal((await get(token('user_alice', 'sess_old', { azp: 'https://other.example' }))).status, 401);
  assert.equal((await post(alice, code, 'universum', 'https://other.example')).status, 403);
  assert.equal((await post(alice, 'bad-code')).status, 400);
  assert.equal(calls.length, 0);

  handler = createAccountApi(database, new Map([['universum', {
    alias: 'universum', tabs: [], webcraft: { ...webcraftConfig, accountLinks: false },
  }]]));
  const unconfigured = await get(alice);
  assert.equal(unconfigured.status, 200);
  const defaults = { profile: 'clerk', globalPrivacy: { enabled: false, hidden: [] } };
  assert.deepEqual(await unconfigured.json(), { servers: [], instances: ['universum'], links: [], identities: [], ...defaults });
  assert.equal(calls.length, 0);

  handler = createAccountApi(database, instances);
  const before = await get(alice);
  assert.equal(before.headers.get('Cache-Control'), 'no-store');
  const configured = ['universum', 'second', 'offline', 'roster-only'];
  assert.deepEqual(await before.json(), { servers: ['second', 'universum'], instances: configured, links: [], identities: [], ...defaults });

  const first = await post(alice, code);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { server: 'universum', uuid, name: 'ExamplePlayer' });
  assert.equal((await post(alice, code)).status, 200);
  assert.equal(calls.length, 1);

  const conflict = await post(bob, otherCode);
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: 'minecraft_account_in_use' });
  assert.equal((await post(bob, otherCode, 'second')).status, 409);
  const interrupted = await post(bob, retryCode);
  assert.equal(interrupted.status, 503);
  assert.deepEqual(await interrupted.json(), { error: 'webcraft_unavailable' });
  database.close();
  database = new DatabaseSync(file);
  handler = createAccountApi(database, instances);
  assert.equal((await post(bob, retryCode)).status, 200);
  assert.equal(calls[0].code, code);
  assert.notEqual(calls[0].attemptId, calls[1].attemptId);
  assert.deepEqual(database.prepare('SELECT uuid FROM players').all().map(row => row.uuid), ['legacy']);
  const digests = database.prepare('SELECT code_digest FROM minecraft_link_attempts').all();
  assert.ok(digests.every(row => /^[0-9a-f]{64}$/.test(String(row.code_digest))));

  const newSession = await get(token('user_alice', 'sess_new'));
  assert.deepEqual(await newSession.json(), {
    servers: ['second', 'universum'],
    instances: configured,
    links: [{ server: 'universum', uuid, name: 'ExamplePlayer' }], ...defaults, minecraftName: 'ExamplePlayer',
    identities: [{ uuid, name: 'ExamplePlayer', displayEligible: true, globalPrivacy: defaults.globalPrivacy,
      instances: configured.map(server => ({ server, recognized: server === 'universum', hidden: [] })) }],
  });

  const charlie = token('user_charlie', 'sess_charlie');
  const expired = await post(charlie, 'Expired_12345678');
  assert.equal(expired.status, 404);
  assert.deepEqual(await expired.json(), { error: 'invalid_code' });
  const offline = await post(charlie, 'Offline_12345678');
  assert.equal(offline.status, 503);
  assert.deepEqual(await offline.json(), { error: 'webcraft_unavailable' });
  const limited = await post(charlie, 'Limit_123456789A');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '25');

  const put = (jwt: string | undefined, hidden: string[], requestOrigin = site) => fetch(`${apiOrigin}/api/account`, {
    method: 'PUT',
    headers: { ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}), Origin: requestOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ server: 'universum', hidden }),
  });
  assert.equal((await put(undefined, ['quests'])).status, 401);
  assert.equal((await put(alice, ['quests'], 'https://other.example')).status, 403);
  assert.equal((await put(charlie, ['quests'])).status, 404);
  assert.equal((await put(alice, ['unknown'])).status, 400);
  assert.deepEqual(await (await put(alice, ['lastSeen', 'quests'])).json(), { server: 'universum', hidden: ['lastSeen', 'quests'] });
  assert.deepEqual((await (await get(alice)).json()).links[0].hidden, ['lastSeen', 'quests']);
  assert.equal((await (await get(bob)).json()).links.find(link => link.server === 'universum').hidden, undefined);
  const preference = (jwt: string, value: object) => fetch(`${apiOrigin}/api/account`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${jwt}`, Origin: site, 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  assert.equal((await preference(charlie, { profile: 'minecraft' })).status, 404);
  assert.equal((await preference(charlie, { globalPrivacy: { enabled: true } })).status, 404);
  assert.equal((await preference(alice, { globalPrivacy: { enabled: true, hidden: ['unknown'] } })).status, 400);
  assert.deepEqual(await (await preference(alice, { profile: 'minecraft' })).json(),
    { profile: 'minecraft', minecraftName: 'ExamplePlayer', profileUuid: uuid });
  assert.deepEqual(await (await preference(alice, { globalPrivacy: { enabled: true } })).json(),
    { globalPrivacy: { enabled: true, hidden: ['lastSeen', 'quests'] } });
  assert.deepEqual(await (await preference(alice, { globalPrivacy: { hidden: ['inventory'] } })).json(),
    { globalPrivacy: { enabled: true, hidden: ['inventory'] } });
  database.close();
  database = new DatabaseSync(file);
  handler = createAccountApi(database, instances);
  const persisted = await (await get(alice)).json();
  assert.equal(persisted.profile, 'minecraft');
  assert.deepEqual(persisted.globalPrivacy, { enabled: true, hidden: ['inventory'] });
  database.prepare("INSERT INTO webcraft_roster VALUES ('universum', ?, 'exampleplayer', 0)").run('different-uuid');
  const ambiguous = await (await get(alice)).json();
  assert.equal(ambiguous.minecraftName, undefined);
  assert.equal(ambiguous.links[0].uuid, uuid);
  assert.equal((await preference(alice, { profile: 'minecraft' })).status, 404);
  database.prepare('DELETE FROM webcraft_roster WHERE uuid = ?').run('different-uuid');
  assert.equal((await (await get(alice)).json()).minecraftName, 'ExamplePlayer');
  assert.deepEqual(await (await preference(alice, { globalPrivacy: { enabled: false } })).json(),
    { globalPrivacy: { enabled: false, hidden: ['inventory'] } });
  assert.deepEqual(handler.privacy.getHidden('universum', uuid), ['lastSeen', 'quests']);
  assert.equal((await put(alice, [])).status, 200);
  assert.deepEqual(handler.privacy.getHidden('universum', uuid), []);
  const mutate = (jwt: string, method: 'PUT' | 'POST', value: object) => fetch(`${apiOrigin}/api/account`, {
    method, headers: { Authorization: `Bearer ${jwt}`, Origin: site, 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  assert.equal((await post(alice, additionalCode)).status, 200);
  assert.equal((await post(bob, additionalCode)).status, 409);
  assert.equal((await get(alice).then(r => r.json())).identities.length, 2);
  assert.equal((await preference(alice, { server: 'offline', hidden: ['quests'] })).status, 404);
  assert.equal((await preference(bob, { uuid, server: 'roster-only', hidden: ['quests'] })).status, 404);
  assert.equal((await preference(bob, { profile: 'minecraft', uuid })).status, 404);
  assert.equal((await preference(alice, { showcaseUuid: otherUuid })).status, 404);
  assert.equal((await mutate(bob, 'POST', { unlink: uuid })).status, 404);
  assert.equal((await preference(alice, { uuid, server: 'roster-only', hidden: ['quests'] })).status, 200);
  assert.equal((await preference(alice, { uuid: additionalUuid, server: 'roster-only', hidden: ['inventory'] })).status, 200);
  assert.equal((await preference(alice, { profile: 'minecraft', uuid: additionalUuid })).status, 200);
  assert.equal((await preference(alice, { showcaseUuid: uuid })).status, 200);
  const pending = await get(alice).then(r => r.json());
  assert.equal(pending.profileUuid, additionalUuid);
  assert.equal(pending.showcaseUuid, uuid);
  assert.equal(pending.minecraftName, 'AnotherPlayer');
  assert.deepEqual(pending.identities.find(identity => identity.uuid === uuid).instances.find(instance => instance.server === 'roster-only'),
    { server: 'roster-only', recognized: false, hidden: ['quests'] });
  const roster = database.prepare('INSERT INTO webcraft_roster VALUES (?, ?, ?, 0)');
  roster.run('offline', uuid, 'ExamplePlayer');
  roster.run('roster-only', uuid, 'ExamplePlayer');
  roster.run('roster-only', additionalUuid, 'AnotherPlayer');
  handler.syncLinks();
  const recognized = await get(alice).then(r => r.json());
  assert.deepEqual(recognized.identities.find(identity => identity.uuid === uuid).instances.find(instance => instance.server === 'roster-only'),
    { server: 'roster-only', recognized: true, hidden: ['quests'] });
  assert.equal(recognized.identities.find(identity => identity.uuid === uuid).instances.find(instance => instance.server === 'offline').recognized, false);
  assert.deepEqual(handler.privacy.getHidden('roster-only', additionalUuid), ['inventory']);
  assert.equal((await preference(bob, { uuid, globalPrivacy: { enabled: true, hidden: ['equipment'] } })).status, 404);
  assert.equal((await preference(alice, { globalPrivacy: { enabled: true, hidden: ['equipment'] } })).status, 200);
  const shared = await get(alice).then(r => r.json());
  assert.deepEqual(shared.globalPrivacy, { enabled: true, hidden: ['equipment'] });
  assert.ok(shared.identities.every(identity => JSON.stringify(identity.globalPrivacy) === JSON.stringify(shared.globalPrivacy)));
  assert.equal((await mutate(alice, 'POST', { unlink: additionalUuid })).status, 200);
  const remaining = await get(alice).then(r => r.json());
  assert.equal(remaining.profile, 'clerk');
  assert.equal(remaining.showcaseUuid, uuid);
  assert.deepEqual(remaining.identities.map(identity => identity.uuid), [uuid]);
  assert.deepEqual(handler.privacy.getHidden('roster-only', uuid), ['quests']);
  assert.deepEqual(handler.privacy.getHidden('roster-only', additionalUuid), []);

});
