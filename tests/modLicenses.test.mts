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
  const license = 'Apache License\r\nVersion 2.0\r\n\r\nFull terms and exceptions.\r\n';
  const exception = '  Additional terms\nDo not redistribute the sample artwork.\n';
  let version = '1.0';
  const fetcher = t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname, '/api/v1/internal/mod-attributions');
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${token}`);
    return Response.json({
      schemaVersion: 1, generatedAt: '2026-12-03T10:00:00Z',
      mods: [{ modId: 'example', displayName: 'Example Mod', version, kind: 'mod', artifactId: 'mod:example',
        metadata: { license: { status: 'declared', declared: 'MIT',
          declarations: [{ value: 'MIT', source: { kind: 'loader_metadata' } }] }, contacts: ['private'] } }],
      artifacts: [{ artifactId: 'mod:example', modIds: ['example'],
        issues: [{ code: 'oversized_entry', entry: 'RESTRICTIONS.txt' }], documents: [
        { scope: 'artifact', kind: 'license', source: { kind: 'jar_entry', entry: 'LICENSE' }, text: license },
        { scope: 'mod', modId: 'example', kind: 'exception',
          source: { kind: 'jar_entry', entry: 'META-INF/licenses/example/EXCEPTION.txt' }, text: exception },
        { scope: 'mod', modId: 'someone_else', kind: 'license',
          source: { kind: 'jar_entry', entry: 'META-INF/licenses/someone_else/LICENSE' }, text: 'not public' },
      ] }],
    });
  });
  let handler = createModLicenses(database, instances);
  function read(etag?: string) {
    let result;
    let status = 200;
    let tag: string | undefined;
    handler.serve({ method: 'GET', headers: { 'if-none-match': etag } } as IncomingMessage, {
      setHeader(name: string, value: string) { if (name === 'ETag') tag = value; },
      writeHead(value: number) { status = value; return this; },
      end(body?: string) { if (body) result = JSON.parse(body); },
    } as ServerResponse);
    return { result, status, tag };
  }
  assert.deepEqual(read().result, { servers: [] });
  await handler.refresh([]);
  assert.equal(fetcher.mock.callCount(), 0);
  const run = { alias: 'one', name: 'Instance One', startedAt: 10_000 };
  await Promise.all([handler.refresh([run]), handler.refresh([run])]);
  const first = read();
  const evidence = first.result.servers[0].mods[0];
  assert.equal(first.result.servers[0].name, 'Instance One');
  assert.deepEqual(evidence.declarationSources, ['NeoForge loader metadata']);
  assert.deepEqual(evidence.documents.map(doc => doc.text), [license, exception]);
  assert.equal(evidence.documents[0].mismatch, 'Apache-2.0');
  assert.equal(evidence.documents[1].mismatch, undefined);
  assert.equal(evidence.documentsIncomplete, true);
  assert.ok(!JSON.stringify(first.result).includes('private'));
  assert.equal(read(first.tag).status, 304);
  assert.equal(fetcher.mock.callCount(), 1);
  handler = createModLicenses(database, instances);
  await handler.refresh([{ ...run, startedAt: 11_000 }]);
  await handler.refresh([]);
  assert.equal(fetcher.mock.callCount(), 1);
  version = '2.0';
  await handler.refresh([{ ...run, startedAt: 90_000 }, { ...run, alias: 'two' }]);
  assert.equal(fetcher.mock.callCount(), 3);
  const updated = read();
  assert.notEqual(updated.tag, first.tag);
  assert.equal(updated.result.servers[0].mods[0].version, '2.0');
  assert.deepEqual(updated.result.servers[0].previous, [evidence]);
});
