import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { WebSocketServer } from 'ws';
import type { Instance } from '../server/instances.mts';
import { createServerDirectory } from '../server/serverDirectory.mts';

// WebCraft 1.0 treats WEBCRAFT_TOKEN as a connection token: once it is set, every HTTP request and socket
// upgrade needs it, including the public feeds. Without it, server info (uptime, world time, players) never arrives.
const tokenEnv = 'CAPYCRAFT_TEST_CONNECTION_TOKEN';
const token = 'c'.repeat(43);
process.env[tokenEnv] = token;

const info = { serverName: 'Evo', joinAddress: 'evo.example', motd: 'Hello', playersOnline: 2, maxPlayers: 20,
  uptimeSeconds: 90, totalUptimeSeconds: 1_234, worldGameTimeTicks: 13_771_532 };
const bodies: Record<string, unknown> = {
  '/api/v1/server-info': info,
  '/api/v1/internal/server-status': { status: 'ready' },
};

/** A WebCraft stand-in that rejects any HTTP request or socket upgrade without the connection token. */
async function fakeWebcraft(t: TestContext) {
  const seen: string[] = [];
  const authorized = (request: IncomingMessage) => request.headers.authorization === `Bearer ${token}`;
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '', 'http://localhost').pathname;
    seen.push(`${authorized(request) ? 'token' : 'none'} ${path}`);
    if (!authorized(request)) return void response.writeHead(401).end(JSON.stringify({ error: 'unauthorized' }));
    const body = bodies[path];
    response.writeHead(body ? 200 : 404).end(JSON.stringify(body ?? { error: 'not_found' }));
  });
  const sockets = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    seen.push(`${authorized(request) ? 'token' : 'none'} ${request.url}`);
    if (!authorized(request)) return void socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
    sockets.handleUpgrade(request, socket, head, client => client.on('message', raw => {
      const { id, path } = JSON.parse(raw.toString()) as { id: string; path: string };
      const body = bodies[new URL(path, 'http://localhost').pathname];
      client.send(JSON.stringify({ id, type: 'snapshot', response: { status: body ? 200 : 404, body } }));
    }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    for (const client of sockets.clients) client.terminate();
    sockets.close();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return { origin: `http://127.0.0.1:${address.port}`, seen };
}

function instance(origin: string, directoryTransport: 'http' | 'websocket'): Instance {
  return { alias: 'evo2', tabs: ['players'], webcraft: { origin, tokenEnv, info: 'public', status: 'internal',
    directoryTransport, playerHistory: false } };
}

async function directoryAfterUpdate(t: TestContext, transport: 'http' | 'websocket') {
  const { origin, seen } = await fakeWebcraft(t);
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const directory = createServerDirectory(database, new Map([['evo2', instance(origin, transport)]]), () => false, new Map());
  let stop = () => {};
  const deadline = Date.now() + 5_000;
  await new Promise<void>(resolve => {
    stop = directory.start(async () => {
      const [server] = await directory.snapshot();
      if (server.playersOnline !== undefined || Date.now() > deadline) resolve();
    });
  });
  stop();
  return { server: JSON.parse(JSON.stringify((await directory.snapshot())[0])), seen };
}

for (const transport of ['http', 'websocket'] as const) {
  test(`${transport} directory sends the connection token on public feeds and publishes live server info`, async t => {
    const { server, seen } = await directoryAfterUpdate(t, transport);
    assert.deepEqual(seen.filter(entry => entry.startsWith('none')), [], 'every connection carried the token');
    assert.equal(server.status, 'ready');
    assert.equal(server.playersOnline, 2);
    assert.equal(server.totalUptimeSeconds, 1_234);
    assert.equal(server.worldGameTimeTicks, 13_771_532);
    assert.equal(server.uptimeSeconds, 90);
    assert.equal(server.lastKnownPlayersOnline, undefined);
  });
}
