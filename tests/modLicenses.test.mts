import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Instance } from '../server/instances.mts';
import { createModLicenses } from '../server/modLicenses.mts';

test('license snapshots are private-feed reads once per instance run and persist through web restarts', async t => {
  const token = 'token_'.repeat(10);
  const old = process.env.TEST_MOD_LICENSE_TOKEN;
  process.env.TEST_MOD_LICENSE_TOKEN = token;
  t.after(() => {
    if (old === undefined) delete process.env.TEST_MOD_LICENSE_TOKEN;
    else process.env.TEST_MOD_LICENSE_TOKEN = old;
  });
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const instances = new Map<string, Instance>(['one', 'two'].map((alias, index) => [alias, {
    alias, tabs: [], webcraft: { origin: `http://127.0.0.1:${9000 + index}`, tokenEnv: 'TEST_MOD_LICENSE_TOKEN',
      info: 'public', status: 'public', directoryTransport: 'http', playerHistory: false },
  }]));
  const fetcher = t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname, '/api/v1/internal/mod-attributions');
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${token}`);
    return Response.json({
      schemaVersion: 1, generatedAt: '2026-12-03T10:00:00Z',
      mods: [{ modId: 'example', displayName: 'Example Mod', version: '1.0', kind: 'mod',
        metadata: { license: { status: 'declared', declared: 'MIT', declarations: [{ value: 'MIT' }] }, contacts: ['private'] } }],
      artifacts: [{ documents: [{ text: 'not public' }] }],
    });
  });
  let handler = createModLicenses(database, instances);
  function read() {
    let result: unknown;
    handler.serve({ method: 'GET' } as IncomingMessage, {
      setHeader() {},
      end(body: string) { result = JSON.parse(body); },
    } as ServerResponse);
    return result;
  }
  assert.deepEqual(read(), { servers: [] });
  await handler.refresh([]);
  assert.equal(fetcher.mock.callCount(), 0);
  const run = { alias: 'one', name: 'Instance One', startedAt: 10_000 };
  await Promise.all([handler.refresh([run]), handler.refresh([run])]);
  assert.deepEqual(read(), { servers: [{ server: 'one', name: 'Instance One',
    mods: [{ id: 'example', name: 'Example Mod', version: '1.0', licenses: ['MIT'], status: 'declared' }] }] });
  assert.equal(fetcher.mock.callCount(), 1);
  handler = createModLicenses(database, instances);
  await handler.refresh([{ ...run, startedAt: 11_000 }]);
  await handler.refresh([]);
  assert.equal(fetcher.mock.callCount(), 1);
  await handler.refresh([{ ...run, startedAt: 90_000 }, { ...run, alias: 'two' }]);
  assert.equal(fetcher.mock.callCount(), 3);
});
