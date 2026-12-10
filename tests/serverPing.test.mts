import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { directoryMessage } from '../server/directoryUpdates.mts';
import { loadInstances } from '../server/instances.mts';
import { createServerDirectory } from '../server/serverDirectory.mts';
import { decodeVarInt, encodeVarInt, framePacket, motdText, parseStatus, pingServer, readStatusPacket } from '../server/serverPing.mts';
import { applyDirectoryPatch, isServerList } from '../src/directoryUpdates.mts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const favicon = `data:image/png;base64,${png.toString('base64')}`;

function statusPacket(json: string) {
  const body = Buffer.from(json);
  return framePacket(0, encodeVarInt(body.length), body);
}

async function listen(t: TestContext, onRequest: (socket: Socket, request: Buffer) => void, port = 0) {
  const sockets = new Set<Socket>();
  const server: Server = createServer(socket => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    let request: Buffer = Buffer.alloc(0);
    let answered = false;
    socket.on('data', chunk => {
      request = Buffer.concat([request, chunk]);
      // The status request is the final, empty packet after the handshake.
      if (answered || !request.subarray(-2).equals(Buffer.from([1, 0]))) return;
      answered = true;
      onRequest(socket, request);
    });
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const close = async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
  };
  t.after(close);
  return { port: (server.address() as { port: number }).port, close };
}

test('VarInts round-trip, wait for missing bytes, and reject overlong input', () => {
  const samples: [number, number[]][] = [[0, [0]], [127, [0x7f]], [128, [0x80, 1]], [25565, [0xdd, 0xc7, 1]],
    [2147483647, [255, 255, 255, 255, 7]], [-1, [255, 255, 255, 255, 15]]];
  for (const [value, bytes] of samples) {
    assert.deepEqual([...encodeVarInt(value)], bytes);
    assert.deepEqual(decodeVarInt(Buffer.from(bytes)), { value, end: bytes.length });
    assert.equal(decodeVarInt(Buffer.from(bytes.slice(0, -1))), undefined);
  }
  assert.throws(() => decodeVarInt(Buffer.alloc(5, 0x80)));
});

test('status packets are complete or pending and malformed frames are rejected', () => {
  const packet = statusPacket('{"description":"ahoj ž"}');
  for (let length = 0; length < packet.length; length++) assert.equal(readStatusPacket(packet.subarray(0, length)), undefined);
  assert.equal(readStatusPacket(packet), '{"description":"ahoj ž"}');
  assert.throws(() => readStatusPacket(encodeVarInt(256 * 1024 + 1)), /length/);
  assert.throws(() => readStatusPacket(encodeVarInt(-1)), /length/);
  assert.throws(() => readStatusPacket(Buffer.from([0])), /length/);
  assert.throws(() => readStatusPacket(framePacket(1, encodeVarInt(2), Buffer.from('{}'))), /packet/);
  assert.throws(() => readStatusPacket(framePacket(0, encodeVarInt(9), Buffer.from('{}'))), /packet/);
  assert.throws(() => readStatusPacket(Buffer.from('HTTP/1.1 400 Bad Request\r\n\r\n'.padEnd(200))), /packet/);
});

test('status JSON accepts string and component messages without exposing the player sample', () => {
  assert.deepEqual(parseStatus(JSON.stringify({
    version: { name: '26.1.2', protocol: 775 }, description: 'FTB Evolution 2 | Capycraft', favicon,
    players: { online: 3, max: 20, sample: [{ name: 'Private', id: 'x' }] }, isModded: true,
  })), { motd: 'FTB Evolution 2 | Capycraft', favicon, playersOnline: 3, maxPlayers: 20 });
  assert.deepEqual(parseStatus(JSON.stringify({
    version: {}, description: { text: 'Legacy' }, favicon: favicon.replace('AAAA', 'AA\nAA'),
  })), { motd: 'Legacy', favicon, playersOnline: undefined, maxPlayers: undefined });
  for (const json of ['', 'null', '[]', '{}', '"text"', '{"players":']) assert.throws(() => parseStatus(json));
});

test('message components keep their inherited formatting', () => {
  assert.equal(motdText('§aGreen'), '§aGreen');
  assert.equal(motdText({ text: 'A', color: 'gold', bold: true, extra: [
    { text: 'B', bold: false }, 'C', { text: 'D', color: '#12abEF' },
  ] }), '§6§lA§r§6B§r§6§lC§r§#12abEF§lD');
  assert.equal(motdText(['', { text: 'x', color: 'red' }, '\ny']), '§cx§r\ny');
  assert.equal(motdText([{ text: 'x', color: 'red' }, 'y']), '§cxy');
  assert.equal(motdText({ text: '§lA', extra: [{ text: 'B' }] }), '§lA§rB');
  assert.equal(motdText({ translate: 'motd.title', fallback: 'Fallback' }), 'Fallback');
  for (const value of [undefined, null, 4, {}, { text: 4 }, { text: '', color: 'constructor' }]) {
    assert.equal(motdText(value), undefined);
  }
  let nested: unknown = 'deep';
  for (let depth = 0; depth < 5_000; depth++) nested = [nested];
  assert.equal(motdText(nested), undefined);
});

test('a ping sends only a status handshake and reads a fragmented response', async t => {
  let request: Buffer | undefined;
  const { port } = await listen(t, (socket, data) => {
    request = data;
    const packet = statusPacket(JSON.stringify({ description: 'Hi', favicon, players: { online: 1, max: 2 } }));
    socket.write(packet.subarray(0, 1));
    setTimeout(() => socket.write(packet.subarray(1, 40)), 10);
    setTimeout(() => socket.write(packet.subarray(40)), 20);
  });
  assert.deepEqual(await pingServer({ host: '127.0.0.1', port }), { motd: 'Hi', favicon, playersOnline: 1, maxPlayers: 2 });
  const portBytes = Buffer.from([port >> 8, port & 255]);
  assert.deepEqual(request, Buffer.concat([
    framePacket(0, encodeVarInt(-1), Buffer.from([9]), Buffer.from('127.0.0.1'), portBytes, Buffer.from([1])), Buffer.from([1, 0]),
  ]));
});

test('silent, dripping, oversized, garbage, closed, and refused connections fail', async t => {
  const silent = await listen(t, () => undefined);
  await assert.rejects(pingServer({ host: '127.0.0.1', port: silent.port }, 50), /timed out/);
  // Activity must not extend the deadline.
  const dripping = await listen(t, socket => {
    socket.write(encodeVarInt(1_000));
    const timer = setInterval(() => socket.write('\0'), 10);
    socket.once('close', () => clearInterval(timer));
  });
  await assert.rejects(pingServer({ host: '127.0.0.1', port: dripping.port }, 100), /timed out/);
  const oversized = await listen(t, socket => socket.write(encodeVarInt(10_000_000)));
  await assert.rejects(pingServer({ host: '127.0.0.1', port: oversized.port }), /length/);
  const garbage = await listen(t, socket => socket.write(statusPacket('not json')));
  await assert.rejects(pingServer({ host: '127.0.0.1', port: garbage.port }), SyntaxError);
  const closed = await listen(t, socket => socket.end(Buffer.from([50, 0])));
  await assert.rejects(pingServer({ host: '127.0.0.1', port: closed.port }), /closed/);
  await closed.close();
  await assert.rejects(pingServer({ host: '127.0.0.1', port: closed.port }), /ECONNREFUSED/);
});

async function instanceRoot(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'capycraft-ping-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

const evo2 = { alias: 'evo2', source: 'ping', ping: { host: '192.0.2.1', port: 54161 },
  name: 'FTB Evolution 2', joinAddress: 'evo2.capycraft.net', tabs: [] };

test('ping instances need no WebCraft settings and reject invalid or mixed configuration', async t => {
  const root = await instanceRoot(t);
  const directory = join(root, 'Evo 2');
  await mkdir(directory);
  const load = async (config: object) => {
    await writeFile(join(directory, 'server.json'), JSON.stringify(config));
    return loadInstances(root);
  };
  const expected = { alias: 'evo2', name: 'FTB Evolution 2', tabs: [], catalog: join(directory, 'catalog'),
    ping: { host: '192.0.2.1', port: 54161, name: 'FTB Evolution 2', address: 'evo2.capycraft.net', icon: undefined } };
  assert.deepEqual((await load(evo2)).get('evo2'), expected);
  assert.deepEqual((await load({ ...evo2, tabs: undefined })).get('evo2'), expected);
  assert.deepEqual((await load({ ...evo2, order: 2 })).get('evo2'), { ...expected, order: 2 });

  await writeFile(join(directory, 'icon.png'), png);
  assert.equal((await load({ ...evo2, icon: 'icon.png' })).get('evo2')?.ping?.icon, favicon);
  await writeFile(join(directory, 'fake.png'), 'not a PNG');
  await writeFile(join(directory, 'large.png'), Buffer.concat([png, Buffer.alloc(72_000)]));

  const invalid: object[] = [
    { alias: 'Evo 2' }, { ping: undefined }, { ping: null }, { ping: { host: 'host' } }, { ping: { host: 'a b', port: 1 } },
    { ping: { host: 'http://host', port: 1 } }, { ping: { host: 'host', port: 0 } }, { ping: { host: 'host', port: 65_536 } },
    { ping: { host: 'host', port: '25565' } }, { name: undefined }, { name: ' ' }, { name: 'x'.repeat(161) },
    { joinAddress: undefined }, { joinAddress: 'a b' }, { tabs: ['players'] }, { tabs: 'items' },
    { webcraftUrl: 'http://127.0.0.1:1' }, { tokenEnv: 'TOKEN' }, { quests: true },
    { icon: '../icon.png' }, { icon: 'missing.png' }, { icon: 'fake.png' }, { icon: 'large.png' }, { source: 'other' },
    { order: -1 }, { order: 1.5 }, { order: '1' },
  ];
  for (const change of invalid) {
    await assert.rejects(load({ ...evo2, ...change }), /Invalid server configuration/, JSON.stringify(change));
  }
});

test('WebCraft instances keep their existing defaults and requirements', async t => {
  const root = await instanceRoot(t);
  const directory = join(root, 'atm10');
  await mkdir(directory);
  await writeFile(join(directory, 'server.json'), JSON.stringify({ webcraftUrl: 'http://127.0.0.1:27150' }));
  assert.deepEqual(loadInstances(root).get('atm10'), {
    alias: 'atm10', name: undefined, order: undefined, tabs: ['items', 'players'], inbox: join(directory, 'imports'), catalog: join(directory, 'catalog'),
    webcraft: { origin: 'http://127.0.0.1:27150', tokenEnv: undefined, accountLinks: false, info: 'public', status: 'public',
      directoryTransport: 'http', onlinePlayersTransport: undefined, playerHistory: false, playerRoster: false, accountRoster: false,
      achievements: false, quests: false, ponder: false },
  });
  await writeFile(join(directory, 'server.json'), '{}');
  assert.throws(() => loadInstances(root), error => /Set webcraftUrl/.test(String((error as Error).cause)));
});

test('the directory publishes ping data, keeps it through outages and restarts, and sends valid deltas', async t => {
  const root = await instanceRoot(t);
  await mkdir(join(root, 'evo2'));
  await writeFile(join(root, 'evo2', 'icon.png'), png);
  const status = (online: number, icon?: string) => statusPacket(JSON.stringify({ version: { name: '26.1.2', protocol: 775 },
    description: { text: 'Welcome', color: 'gold' }, favicon: icon, players: { online, max: 20, sample: [{ name: 'Hidden', id: 'x' }] } }));
  let reply = status(3, favicon);
  const fake = await listen(t, socket => socket.end(reply));
  const configure = (config: object) => writeFile(join(root, 'evo2', 'server.json'),
    JSON.stringify({ ...evo2, ping: { host: '127.0.0.1', port: fake.port }, ...config }));
  await configure({});
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const create = () => createServerDirectory(database, loadInstances(root), () => false, new Map());
  // Round-trip as the browser receives it.
  const read = async (directory: ReturnType<typeof create>) => JSON.parse(JSON.stringify(await directory.snapshot()));
  async function poll(directory: ReturnType<typeof create>) {
    let stop = () => {};
    await new Promise<void>(resolve => { stop = directory.start(resolve); });
    stop();
    return read(directory);
  }

  const directory = create();
  const base = { alias: 'evo2', tabs: [], source: 'ping', name: 'FTB Evolution 2', address: 'evo2.capycraft.net' };
  const initial = await read(directory);
  assert.deepEqual(initial, [{ ...base, status: 'waiting' }]);
  const online = await poll(directory);
  assert.deepEqual(online, [{ ...base, status: 'ready', lastSeenAt: online[0].lastSeenAt, logo: favicon, motd: '§6Welcome',
    playersOnline: 3, maxPlayers: 20 }]);
  assert.ok(isServerList(online));
  assert.deepEqual(applyDirectoryPatch(initial, JSON.parse(directoryMessage(online, initial)!)), online);

  await fake.close();
  const { playersOnline, ...cached } = online[0];
  const offline = await poll(directory);
  assert.deepEqual(offline, [{ ...cached, status: 'offline', lastKnownPlayersOnline: playersOnline }]);
  assert.deepEqual(applyDirectoryPatch(online, JSON.parse(directoryMessage(offline, online)!)), offline);

  // Static settings apply after a restart even while the server is down.
  await configure({ name: 'Evo 2' });
  assert.deepEqual(await read(create()), [{ ...offline[0], name: 'Evo 2', status: 'unavailable' }]);

  // Invalid values are dropped and the configured icon fills in for an unusable favicon.
  reply = status(-1, 'data:image/svg+xml;base64,AAAA');
  await listen(t, socket => socket.end(reply), fake.port);
  await configure({ icon: 'icon.png' });
  const [fallback] = await poll(create());
  assert.equal(fallback.status, 'ready');
  assert.equal(fallback.logo, favicon);
  assert.equal(fallback.playersOnline, undefined);
  reply = status(1, `data:image/png;base64,iVBORw0KGgo${'A'.repeat(96_000)}`);
  const [oversized] = await poll(create());
  assert.equal(oversized.playersOnline, 1);
  assert.equal(oversized.logo, favicon);
});

test('a ping server that has never answered is offline and stays selectable', async t => {
  const root = await instanceRoot(t);
  const fake = await listen(t, () => undefined);
  await fake.close();
  await mkdir(join(root, 'evo2'));
  await writeFile(join(root, 'evo2', 'server.json'), JSON.stringify({ ...evo2, ping: { host: '127.0.0.1', port: fake.port } }));
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const directory = createServerDirectory(database, loadInstances(root), () => false, new Map());
  let stop = () => {};
  await new Promise<void>(resolve => { stop = directory.start(resolve); });
  stop();
  const [server] = await directory.snapshot();
  assert.equal(server.status, 'offline');
  assert.equal(server.access, undefined);
  assert.equal(server.name, 'FTB Evolution 2');
});
