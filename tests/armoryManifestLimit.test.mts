import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { importRevision } from '../scripts/import-items.mjs';
import { createArmory } from '../server/armory.mts';
import {
  armoryManifestLimitVariable, defaultArmoryManifestLimitMiB, readArmoryManifestLimit,
} from '../server/armoryManifestLimit.mts';
import type { Instance } from '../server/instances.mts';

const mib = 1024 * 1024;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V0AAAAASUVORK5CYII=', 'base64');
const texture = createHash('sha256').update(png).digest('hex');

// A valid design padded with trim rows until its JSON is at least `size` bytes
function design(size = 0) {
  const trim = { material: 'minecraft:gold', pattern: 'minecraft:spire', texture };
  const value = {
    version: 1,
    pieces: [{ id: 'minecraft:iron_helmet', name: 'Iron Helmet', slot: 'head', profile: 'minecraft:iron/outer', layers: [{ texture }] }],
    profiles: { 'minecraft:iron/outer': [trim] as typeof trim[] },
    materials: [{ id: 'minecraft:gold', name: 'Gold' }], patterns: [{ id: 'minecraft:spire', name: 'Spire' }],
  };
  const row = JSON.stringify(trim).length + 1;
  const rows = Math.max(0, Math.ceil((size - JSON.stringify(value).length) / row));
  value.profiles['minecraft:iron/outer'] = Array.from({ length: rows + 1 }, () => trim);
  return Buffer.from(JSON.stringify(value));
}

function request(serve: ReturnType<typeof createArmory>) {
  const result: { status?: number; body?: Buffer } = {};
  return serve({ url: '/api/armory?server=universum', method: 'GET' } as never, {
    writeHead(status: number) { result.status = status; return this; },
    end(body?: Buffer) { result.body = body; },
  } as never).then(() => result);
}

function recorder() {
  const lines: [string, string][] = [];
  return { lines, log: { info: (line: string) => lines.push(['info', line]), warn: (line: string) => lines.push(['warn', line]) } };
}

const remote = { alias: 'universum', webcraft: { origin: 'http://127.0.0.1:27199' } } as Instance;

test('the manifest limit defaults to 64 MiB and accepts whole MiB from 1 to 1024', () => {
  assert.equal(defaultArmoryManifestLimitMiB, 64);
  for (const value of [undefined, '', '  ']) {
    assert.deepEqual(readArmoryManifestLimit({ [armoryManifestLimitVariable]: value }), { bytes: 64 * mib, mib: 64 });
  }
  assert.deepEqual(readArmoryManifestLimit({}), { bytes: 64 * mib, mib: 64 });
  assert.deepEqual(readArmoryManifestLimit({ [armoryManifestLimitVariable]: '1' }), { bytes: mib, mib: 1 });
  assert.deepEqual(readArmoryManifestLimit({ [armoryManifestLimitVariable]: ' 96 ' }), { bytes: 96 * mib, mib: 96 });
  assert.deepEqual(readArmoryManifestLimit({ [armoryManifestLimitVariable]: '1024' }), { bytes: 1024 * mib, mib: 1024 });
});

test('an invalid manifest limit warns by variable name and keeps the default', () => {
  for (const value of ['0', '1025', '-5', '1.5', '64MB', 'abc', '1e3', '0x40', '99999999999999999999']) {
    const limit = readArmoryManifestLimit({ [armoryManifestLimitVariable]: value });
    assert.equal(limit.bytes, 64 * mib, value);
    assert.equal(limit.mib, 64, value);
    assert.match(limit.warning ?? '', new RegExp(`^${armoryManifestLimitVariable} must be a whole number of MiB from 1 to 1024`), value);
  }
});

test('the API enforces the configured limit and logs the manifest size and limit once per change', async () => {
  let body = design(2 * mib);
  const { lines, log } = recorder();
  const fetchAsset = async () => new Response(body, { headers: { 'Content-Length': String(body.length) } });
  const serve = createArmory(new Map([['universum', remote]]), new Map(), undefined, fetchAsset as typeof fetch,
    { manifestLimit: readArmoryManifestLimit({ [armoryManifestLimitVariable]: '1' }), log });

  assert.equal((await request(serve)).status, 404);
  assert.deepEqual(lines.map(([level]) => level), ['warn']);
  assert.match(lines[0][1], /^Armory universum: WebCraft Designs module armor manifest is 2\.00 MiB \(\d+ bytes\), over the configured limit of 1 MiB; set CAPYCRAFT_ARMORY_MANIFEST_LIMIT_MIB/);

  const accepting = createArmory(new Map([['universum', remote]]), new Map(), undefined, fetchAsset as typeof fetch,
    { manifestLimit: readArmoryManifestLimit({ [armoryManifestLimitVariable]: '3' }), log });
  const accepted = await request(accepting);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body?.length, body.length);
  assert.equal(lines.at(-1)?.[0], 'info');
  assert.equal(lines.at(-1)?.[1], `Armory universum: loaded ${(body.length / mib).toFixed(2)} MiB (${body.length} bytes) armor manifest`
    + ' from WebCraft Designs module (limit 3 MiB).');

  // Unchanged reloads stay quiet; a different manifest size is logged again.
  const count = lines.length;
  const original = Date.now;
  try {
    Date.now = () => original() + 60_000;
    await request(accepting);
    assert.equal(lines.length, count);
    body = design(mib / 2);
    Date.now = () => original() + 120_000;
    await request(accepting);
    assert.equal(lines.length, count + 1);
    assert.match(lines.at(-1)?.[1] ?? '', /^Armory universum: loaded 0\.\d\d MiB \(\d+ bytes\) armor manifest from WebCraft Designs module \(limit 3 MiB\)\.$/);
  } finally {
    Date.now = original;
  }
});

test('the default 64 MiB limit accepts manifests over the old 16 MiB limit', async () => {
  const body = design(17 * mib);
  const { lines, log } = recorder();
  const serve = createArmory(new Map([['universum', remote]]), new Map(), undefined,
    (async () => new Response(body)) as typeof fetch, { manifestLimit: readArmoryManifestLimit({}), log });
  const result = await request(serve);
  assert.equal(result.status, 200);
  assert.equal(result.body?.length, body.length);
  assert.match(lines[0][1], /^Armory universum: loaded 17\.\d\d MiB \(\d+ bytes\) armor manifest from WebCraft Designs module \(limit 64 MiB\)\.$/);
});

test('a streamed manifest without Content-Length is cut off at the limit', async () => {
  const body = design(2 * mib);
  const { lines, log } = recorder();
  const stream = () => new Response(new ReadableStream({
    start(controller) {
      for (let at = 0; at < body.length; at += 64 * 1024) controller.enqueue(body.subarray(at, at + 64 * 1024));
      controller.close();
    },
  }));
  const serve = createArmory(new Map([['universum', remote]]), new Map(), undefined, (async () => stream()) as typeof fetch,
    { manifestLimit: readArmoryManifestLimit({ [armoryManifestLimitVariable]: '1' }), log });
  assert.equal((await request(serve)).status, 404);
  assert.deepEqual(lines, [['warn', 'Armory universum: WebCraft Designs module armor manifest is larger than the limit,'
    + ' over the configured limit of 1 MiB; set CAPYCRAFT_ARMORY_MANIFEST_LIMIT_MIB to accept it.']]);
});

test('an oversized published manifest is reported with its size and the next source is used', async t => {
  const root = await mkdtemp(join(tmpdir(), 'capycraft-armory-limit-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const revision = 'b'.repeat(64);
  await mkdir(join(root, 'revisions', revision, 'armory'), { recursive: true });
  await writeFile(join(root, 'catalog.json'), JSON.stringify({ state: 'ready', revision }));
  const published = design(2 * mib);
  await writeFile(join(root, 'revisions', revision, 'armory', 'armor.json'), published);
  const small = design();
  const { lines, log } = recorder();
  const serve = createArmory(new Map([['universum', remote]]), new Map([['universum', root]]), undefined,
    (async () => new Response(small)) as typeof fetch,
    { manifestLimit: readArmoryManifestLimit({ [armoryManifestLimitVariable]: '1' }), log });
  const result = await request(serve);
  assert.equal(result.status, 200);
  assert.equal(result.body?.length, small.length);
  assert.deepEqual(lines.map(([level]) => level), ['warn', 'info']);
  assert.equal(lines[0][1], `Armory universum: published catalog armor manifest is ${(published.length / mib).toFixed(2)} MiB`
    + ` (${published.length} bytes), over the configured limit of 1 MiB; set CAPYCRAFT_ARMORY_MANIFEST_LIMIT_MIB to accept it.`);
  assert.match(lines[1][1], /from WebCraft Designs module \(limit 1 MiB\)\.$/);
});

test('the importer logs the manifest size and limit and rejects a manifest over the configured limit', async t => {
  const root = await mkdtemp(join(tmpdir(), 'capycraft-armory-import-'));
  const previous = process.env[armoryManifestLimitVariable];
  const lines: string[] = [];
  const log = console.log;
  t.after(async () => {
    console.log = log;
    if (previous === undefined) delete process.env[armoryManifestLimitVariable];
    else process.env[armoryManifestLimitVariable] = previous;
    await rm(root, { recursive: true, force: true });
  });
  console.log = (...args: unknown[]) => { lines.push(args.join(' ')); };
  const manifest = design(2 * mib);
  const archive = (body: Buffer) => zipSync({
    'format.txt': strToU8('webcraft-previews-v1/1.0'),
    'catalog.json': strToU8('[]'),
    'designs/webcraft_designs/armor.json': body,
    [`textures/${texture}.png`]: png,
  });
  const report = new Proxy({}, { get: () => async () => {} });
  const run = async (name: string, body: Buffer) => {
    const files = archive(body);
    const source = join(root, `${name}.zip`);
    await writeFile(source, files);
    const digest = createHash('sha256').update(files).digest('hex');
    return importRevision(join(root, name), source, digest, undefined, createHash('sha256').update(name).digest('hex'), report, false);
  };

  process.env[armoryManifestLimitVariable] = '1';
  await assert.rejects(run('over', manifest), {
    message: `Armor manifest is ${(manifest.length / mib).toFixed(2)} MiB (${manifest.length} bytes), limit 1 MiB;`
      + ` raise ${armoryManifestLimitVariable} to import it.`,
  });

  process.env[armoryManifestLimitVariable] = '3';
  await run('within', manifest);
  assert.ok(lines.includes(`Armor manifest: ${(manifest.length / mib).toFixed(2)} MiB (${manifest.length} bytes), limit 3 MiB.`), lines.join('\n'));
});
