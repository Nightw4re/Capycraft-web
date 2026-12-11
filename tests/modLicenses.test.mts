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

function failureSetup(t: import('node:test').TestContext) {
  const token = 'secret_'.repeat(8);
  const old = process.env.TEST_MOD_LICENSE_LOG_TOKEN;
  process.env.TEST_MOD_LICENSE_LOG_TOKEN = token;
  const database = new DatabaseSync(':memory:');
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  t.after(() => {
    Date.now = realNow;
    database.close();
    if (old === undefined) delete process.env.TEST_MOD_LICENSE_LOG_TOKEN;
    else process.env.TEST_MOD_LICENSE_LOG_TOKEN = old;
  });
  const instances = new Map<string, Instance>([['atm10', {
    alias: 'atm10', tabs: [], webcraft: { origin: 'http://127.0.0.1:27150', tokenEnv: 'TEST_MOD_LICENSE_LOG_TOKEN',
      info: 'public', status: 'public', directoryTransport: 'http', playerHistory: false },
  }]]);
  const lines: [string, string][] = [];
  const log = { info: (line: string) => lines.push(['info', line]), warn: (line: string) => lines.push(['warn', line]) };
  const handler = createModLicenses(database, instances, log);
  const run = { alias: 'atm10', name: 'ATM10', startedAt: 10_000 };
  return { token, lines, handler, run, advance: (ms: number) => { now += ms; } };
}

const validPayload = {
  schemaVersion: 1, generatedAt: '2026-12-03T10:00:00Z',
  mods: [{ modId: 'example', displayName: 'Example Mod', version: '1.0', kind: 'mod',
    metadata: { license: { status: 'declared', declared: 'MIT', declarations: [] } } }],
};

test('a disabled feed logs the alias, status, error code and reason once, without the token, and is not retried', async t => {
  const { token, lines, handler, run, advance } = failureSetup(t);
  const fetcher = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'not_found' }, { status: 404 }));
  await handler.refresh([run]);
  advance(10 * 60_000);
  await handler.refresh([run]);
  assert.equal(fetcher.mock.callCount(), 1, 'a 4xx response is not retried during the same server session');
  assert.deepEqual(lines, [['warn', 'Mod licenses for atm10: WebCraft returned HTTP 404 (not_found): the mod attribution feed'
    + ' was not found; enable modAttributionsEnabled in webcraft-server.toml or update WebCraft;'
    + ' not retrying until the server restarts.']]);

  // A server restart starts a new session: the request and its log line happen again.
  await handler.refresh([{ ...run, startedAt: 500_000 }]);
  assert.equal(fetcher.mock.callCount(), 2);
  assert.equal(lines.length, 2);
  assert.ok(lines.every(([, line]) => !line.includes(token) && !line.includes('Bearer')));
});

test('server errors are retried every minute with one log line until the outcome changes', async t => {
  const { lines, handler, run, advance } = failureSetup(t);
  const responses = [
    () => Response.json({ error: 'mod_attributions_loading' }, { status: 503 }),
    () => Response.json({ error: 'mod_attributions_loading' }, { status: 503 }),
    () => new Response('<html>Internal</html>', { status: 500 }),
    () => Response.json(validPayload),
  ];
  const fetcher = t.mock.method(globalThis, 'fetch', async () => responses[fetcher.mock.callCount()]());
  await handler.refresh([run]);
  await handler.refresh([run]);
  assert.equal(fetcher.mock.callCount(), 1, 'the retry interval is unchanged');
  for (let attempt = 0; attempt < 3; attempt++) {
    advance(60_000);
    await handler.refresh([run]);
  }
  assert.equal(fetcher.mock.callCount(), 4);
  assert.deepEqual(lines, [
    ['info', 'Mod licenses for atm10: WebCraft returned HTTP 503 (mod_attributions_loading): WebCraft is still collecting'
      + ' mod attributions; retrying in 60 s.'],
    ['warn', 'Mod licenses for atm10: WebCraft returned HTTP 500: WebCraft reported a server error; retrying in 60 s.'],
    ['info', 'Mod licenses for atm10: loaded 1 mods from WebCraft (HTTP 200).'],
  ]);
});

test('unavailable attributions, rejected tokens and unsupported payloads stop retrying and say why', async t => {
  for (const [response, expected] of [
    [() => Response.json({ error: 'mod_attributions_unavailable' }, { status: 503 }),
      'WebCraft returned HTTP 503 (mod_attributions_unavailable): WebCraft reports mod attributions as unavailable;'
        + ' not retrying until the server restarts.'],
    [() => Response.json({ error: 'unauthorized' }, { status: 401 }),
      'WebCraft returned HTTP 401 (unauthorized): WebCraft rejected the configured token; not retrying until the server restarts.'],
    [() => Response.json({ ...validPayload, schemaVersion: 2 }),
      'WebCraft returned HTTP 200 with an unsupported or invalid mod attribution payload (schemaVersion 1 expected);'
        + ' not retrying until the server restarts.'],
  ] as const) {
    await t.test(expected.slice(0, 40), async t => {
      const { lines, handler, run, advance } = failureSetup(t);
      const fetcher = t.mock.method(globalThis, 'fetch', async () => response());
      await handler.refresh([run]);
      advance(10 * 60_000);
      await handler.refresh([run]);
      assert.equal(fetcher.mock.callCount(), 1);
      assert.deepEqual(lines, [['warn', `Mod licenses for atm10: ${expected}`]]);
    });
  }
});

test('network failures, timeouts and invalid JSON are logged by kind without echoing response text', async t => {
  const connection = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  for (const [fail, expected] of [
    [async () => { throw connection; }, 'request failed: connection failed (ECONNREFUSED); retrying in 60 s.'],
    [async () => { throw timeout; }, 'request failed: no response within 10 s; retrying in 60 s.'],
    [async () => new Response('{"schemaVersion": secret_text_from_the_body', { status: 200 }),
      'response failed: the response was not valid JSON; retrying in 60 s.'],
    [async () => new Response(JSON.stringify({ error: 'Bearer leaked token text!' }), { status: 502 }),
      'WebCraft returned HTTP 502: WebCraft reported a server error; retrying in 60 s.'],
  ] as const) {
    await t.test(expected.slice(0, 40), async t => {
      const { lines, handler, run, advance } = failureSetup(t);
      const fetcher = t.mock.method(globalThis, 'fetch', fail);
      await handler.refresh([run]);
      advance(60_000);
      await handler.refresh([run]);
      assert.equal(fetcher.mock.callCount(), 2, 'transient failures keep the one-minute retry');
      assert.deepEqual(lines, [['warn', `Mod licenses for atm10: ${expected}`]]);
      assert.ok(!lines[0][1].includes('secret_text') && !lines[0][1].includes('leaked'));
    });
  }
});

test('a failed refresh keeps serving the last successful snapshot', async t => {
  const { lines, handler, run } = failureSetup(t);
  const responses = [() => Response.json(validPayload), () => Response.json({ error: 'not_found' }, { status: 404 })];
  const fetcher = t.mock.method(globalThis, 'fetch', async () => responses[fetcher.mock.callCount()]());
  await handler.refresh([run]);
  await handler.refresh([{ ...run, startedAt: 900_000 }]);
  let body = '';
  handler.serve({ method: 'GET', headers: {} } as IncomingMessage, {
    setHeader() {}, writeHead() { return this; }, end(value?: string) { body = value ?? ''; },
  } as unknown as ServerResponse);
  assert.equal(JSON.parse(body).servers[0].mods[0].id, 'example');
  assert.deepEqual(lines.map(([level]) => level), ['info', 'warn']);
});
