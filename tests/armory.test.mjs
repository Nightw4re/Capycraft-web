import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { createArmory } from '../server/armory.mts';
import { importRevision } from '../scripts/import-items.mjs';
import { armoryShareUrl, readArmoryLook, steveSkin } from '../src/equipment/armoryLook.mts';
import { armorChoiceLabel } from '../src/equipment/armoryText.ts';
import { createArmorScene } from '../src/equipment/armor-geometry.mjs';
import { loadArmorAtlases } from '../src/equipment/armorPreview.ts';
import { playerVisibilityMasks } from '../src/equipment/playerVisibility.mjs';
import { armoryItemCandidates, readArmorArchiveDesign, readArmorDesign } from '../src/equipment/armory.mts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V0AAAAASUVORK5CYII=', 'base64');
const digest = value => createHash('sha256').update(value).digest('hex');
const hash = digest(png);
const unavailable = 'f'.repeat(64);
const design = (item, texture = hash) => ({
  version: 1, pieces: [{ id: item, name: item, slot: 'head', profile: 'minecraft:iron/outer', layers: [{ texture }] }],
  profiles: { 'minecraft:iron/outer': [{ material: 'minecraft:gold', pattern: 'minecraft:spire', texture }] },
  materials: [{ id: 'minecraft:gold', name: 'Gold' }], patterns: [{ id: 'minecraft:spire', name: 'Spire' }],
});

test('Tide Guardian scale variants with equal names get distinct labels', () => {
  const variants = ['blue', 'bronze', 'deepblue', 'green', 'purple', 'red', 'teal']
    .map(color => ({ id: `iceandfire:tide_${color}_helmet`, name: 'Tide Guardian Helmet' }));
  const colors = { blue: 'Blue', green: 'Green', purple: 'Purple', red: 'Red' };
  assert.deepEqual(variants.map(piece => armorChoiceLabel(piece, variants, 'en', colors)),
    ['Blue', 'Bronze', 'Deep blue', 'Green', 'Purple', 'Red', 'Teal'].map(color => `Tide Guardian Helmet (${color})`));
  assert.equal(armorChoiceLabel(variants[2], variants, 'cs', colors), 'Tide Guardian Helmet (Tmavě modrá)');
  const distinguished = { ...variants[0], name: 'Blue Sea Serpent Scale Helmet' };
  assert.equal(armorChoiceLabel(distinguished, variants, 'en', colors), distinguished.name);
});

test('trim icons and item details use the exported item ID or a legacy catalog match', () => {
  const manifest = design('minecraft:iron_helmet');
  manifest.patterns.push({ id: 'example:spiral', name: 'Spiral', itemId: 'example:custom_template' });
  const parsed = readArmorDesign(manifest);
  assert.deepEqual(armoryItemCandidates(parsed.patterns[1], 'pattern'), ['example:custom_template']);
  assert.equal(armoryItemCandidates(parsed.patterns[0], 'pattern')[0], 'minecraft:spire_armor_trim_smithing_template');
  assert.deepEqual(armoryItemCandidates(parsed.materials[0], 'material'), ['minecraft:gold_ingot']);
  assert.deepEqual(armoryItemCandidates(parsed.pieces[0], 'piece'), ['minecraft:iron_helmet']);
  manifest.patterns[1].itemId = 'https://example.test?unexpected=1';
  assert.equal(readArmorDesign(manifest), undefined);
});

test('only explicit coverage from rendered armor hides skin regions', async t => {
  const id = 'mekanism:mekasuit_helmet';
  const key = id + '/mekasuit_armor_helmet';
  const fixture = design(id);
  fixture.pieces[0].layers[0].mesh = key;
  assert.equal(readArmorDesign(fixture).pieces[0].hideSkin, undefined);
  fixture.pieces[0].hideSkin = ['eyes'];
  assert.equal(readArmorDesign(fixture), undefined);
  const makeCanvas = () => {
    const canvas = { getContext: () => ({ canvas, drawImage() {} }) };
    return canvas;
  };
  const oldDocument = globalThis.document;
  globalThis.document = { createElement: makeCanvas };
  t.after(() => { globalThis.document = oldDocument; });
  const load = () => loadArmorAtlases(fixture, { head: { id } }, async () => ({ width: 64, height: 64 }));
  delete fixture.pieces[0].hideSkin;
  const unflagged = await load();
  assert.deepEqual(unflagged[0].slice(2), [key, undefined, id]);
  fixture.pieces[0].hideSkin = ['head'];
  const flagged = await load();
  assert.deepEqual(flagged[0].slice(2), [key, ['head'], id]);

  const quad = (u, v) => [
    0, 0, 0, u, v, 0, 0, 1, 1, 0, 0, u + 0.125, v, 0, 0, 1,
    1, 1, 0, u + 0.125, v + 0.125, 0, 0, 1, 0, 1, 0, u, v + 0.125, 0, 0, 1,
  ];
  const head = quad(0, 0.125);
  const hat = quad(0.5, 0.125);
  const body = quad(0, 0.25);
  const meshes = {
    mannequin: [...head, ...body], mannequin_slim: [...head, ...body],
    skin_overlay: [...hat, ...body], skin_overlay_slim: [...hat, ...body],
    head, chest: body, legs: body, feet: body, [key]: head,
  };
  const draws = [];
  const coverage = [];
  const observedMasks = [];
  const gl = new Proxy({
    drawElements: (_mode, count) => draws.push(count),
    getUniformLocation: (_program, name) => name,
    uniform4f: (name, ...values) => { if (name === 'coveredSkin') coverage.push(values); },
    uniform1f: (name, value) => { if (name === 'hiddenPlayerParts') observedMasks.push(value); },
    getProgramParameter: () => true,
    getShaderParameter: () => true,
  }, { get: (target, key) => target[key] ?? (() => ({})) });
  const scene = createArmorScene({ width: 64, height: 64, getContext: () => gl }, { version: 1, meshes });
  const image = flagged[0][1];
  for (const slim of [false, true]) {
    scene.setSkin({ image, slim });
    for (const [equipped, expected, armorDraws] of [
      [unflagged, [], [6]],
      [flagged, [[1, 0, 0, 0], [0, 0, 0, 0]], [6]],
      [[['chest', image, undefined, ['chest', 'legs']], ['feet', image, undefined, ['feet']]],
        [[0, 1, 1, 1], [0, 0, 0, 0]], [6, 6]],
      [[['chest', image, 'fixture:missing', ['chest']]], [], []],
      [[], [], []],
    ]) {
      scene.equip(equipped);
      scene.draw(0, 0);
      assert.deepEqual(draws.splice(0), [12, 12, ...armorDraws]);
      assert.deepEqual(coverage.splice(0), expected);
    }
  }
  const visibility = { version: 1, loadouts: [{ equipment: { head: id },
    classic: { head: 'hidden', hat: 'visible' }, slim: { head: 'partial', hat: 'hidden' } }] };
  for (const slim of [false, true]) {
    scene.setSkin({ image, slim });
    scene.equip(unflagged, visibility);
    scene.draw(0, 0);
    assert.deepEqual(observedMasks.splice(0), [slim ? 2 : 1, 0]);
    scene.equip([['head', image, key, undefined, 'example:replacement']], visibility);
    scene.draw(0, 0);
    scene.equip([], visibility);
    scene.draw(0, 0);
    assert.deepEqual(observedMasks.splice(0), []);
  }
  scene.dispose();
});

test('observed visibility distinguishes individual parts, skin models and exact combinations', () => {
  const maple = design('minecraft:iron_helmet');
  const iron = { head: 'minecraft:iron_helmet' };
  const meka = { head: 'mekanism:mekasuit_helmet', chest: 'mekanism:mekasuit_bodyarmor',
    legs: 'mekanism:mekasuit_pants', feet: 'mekanism:mekasuit_boots' };
  const mixed = { ...meka, ...iron };
  const row = (equipment, classic = {}, slim = {}) => ({ equipment, classic, slim });
  assert.equal(readArmorDesign(maple).playerVisibility, undefined);
  maple.playerVisibility = { version: 1, loadouts: [
    row(iron, { head: 'visible', hat: 'visible' }),
    ...Object.entries(meka).map(([slot, item]) => row({ [slot]: item }, { head: 'visible', jacket: 'unknown' })),
    row(meka, { leftArm: 'hidden', leftSleeve: 'partial', jacket: 'visible' }, { rightPants: 'hidden' }),
    row(mixed, { jacket: 'hidden', body: 'visible' }),
  ] };
  const visibility = readArmorDesign(maple).playerVisibility;
  // The hidden outcomes are synthetic. Stock Mekanism's behavior belongs to a client probe.
  assert.deepEqual(playerVisibilityMasks(visibility, iron), [0, 0]);
  for (const [slot, item] of Object.entries(meka)) {
    assert.deepEqual(playerVisibilityMasks(visibility, { [slot]: item }), [0, 0]);
  }
  assert.deepEqual(playerVisibilityMasks(visibility, meka), [1 << 6, 1 << 9]);
  assert.deepEqual(playerVisibilityMasks(visibility, mixed), [1 << 3, 0]);
  assert.deepEqual(playerVisibilityMasks(visibility, { head: meka.head, chest: meka.chest }), [0, 0]);
  assert.deepEqual(playerVisibilityMasks(visibility, {}), [0, 0]);
  maple.playerVisibility.loadouts.push(row(iron, { hat: 'hidden' }));
  assert.equal(readArmorDesign(maple).playerVisibility, undefined);
});

function addModpackTrimProfiles(catalog) {
  const [trim] = catalog.profiles['minecraft:iron/outer'];
  for (let profile = 0; profile < 128; profile++) {
    catalog.profiles[`fixture:armor_${profile}/outer`] = Array.from({ length: 128 }, (_, pattern) =>
      ({ ...trim, pattern: `fixture:pattern_${pattern}` }));
  }
  assert(Buffer.byteLength(JSON.stringify(catalog)) > 2 * 1024 * 1024);
  return catalog;
}

test('archive manifests validate and omit legacy body armor while player manifests reject it', () => {
  const catalog = design('minecraft:iron_helmet');
  const horse = { id: 'minecraft:iron_horse_armor', name: 'Iron Horse Armor', slot: 'body',
    profile: 'minecraft:iron_horse_armor/untrimmed', layers: [{ texture: unavailable }] };
  catalog.pieces.push(horse);
  assert.equal(readArmorDesign(catalog), undefined);
  assert.deepEqual(readArmorArchiveDesign(catalog).pieces, [catalog.pieces[0]]);
  assert.equal(readArmorArchiveDesign({ ...catalog, pieces: [horse] }), undefined);
  horse.layers[0].texture = 'invalid';
  assert.equal(readArmorArchiveDesign(catalog), undefined);
  horse.layers[0].texture = unavailable;
  horse.slot = 'hand';
  assert.equal(readArmorArchiveDesign(catalog), undefined);
});

test('a shared look keeps the skin, camera and independent trim selections on the same instance', () => {
  const catalog = design('minecraft:iron_helmet');
  const address = new URL('https://capycraft.test/server/evo2/armory?lang=cs&chest.piece=old');
  const head = { piece: '', material: 'minecraft:gold', pattern: 'minecraft:spire', dye: 'blue' };
  const angles = { turn: -112, tilt: 23 };
  const link = new URL(armoryShareUrl(address, { head }, angles, 'Nightware6'));
  assert.equal(link.pathname, address.pathname);
  assert.equal(link.searchParams.get('lang'), 'cs');
  assert.equal(link.searchParams.has('chest.piece'), false);
  let restored = readArmoryLook(link.searchParams, catalog);
  assert.deepEqual(restored.selected.head, head);
  assert.deepEqual(restored.angles, angles);
  assert.equal(restored.skin, 'Nightware6');
  assert.equal(readArmoryLook(new URLSearchParams({ skin: steveSkin }), catalog).skin, steveSkin);

  link.searchParams.set('chest.piece', 'minecraft:iron_helmet');
  link.searchParams.set('chest.dye', 'transparent');
  link.searchParams.set('skin', 'https://other.invalid');
  link.searchParams.set('turn', '1010');
  link.searchParams.set('tilt', '-90');
  restored = readArmoryLook(link.searchParams, catalog);
  assert.equal(restored.selected.chest.piece, '');
  assert.equal(restored.selected.chest.dye, undefined);
  assert.equal(restored.skin, undefined);
  assert.deepEqual(restored.angles, { turn: 20, tilt: -35 });
});

function request(serve, query, method = 'GET') {
  const result = {};
  return serve({ url: '/api/armory?' + query, method }, {
    writeHead(status, headers) { Object.assign(result, { status, headers }); return this; },
    end(body) { result.body = body; },
  }).then(() => result);
}

test('large armor manifests import and proxy per instance and only expose referenced textures', async t => {
  const root = await mkdtemp(join(tmpdir(), 'capycraft-armory-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = addModpackTrimProfiles(design('minecraft:iron_helmet'));
  const key = 'advanced_ae:quantum_helmet/base';
  catalog.pieces.push({ id: 'advanced_ae:quantum_helmet', name: 'Quantum Helmet', slot: 'head',
    profile: 'advanced_ae:quantum_helmet/custom', layers: [{ texture: hash, mesh: key }], hideSkin: ['head'] });
  const nativeKey = 'webcraft:armor/test-dragonsteel';
  catalog.pieces.push({ id: 'iceandfire:dragonsteel_fire_helmet', name: 'Fire Dragonsteel Helmet', slot: 'head',
    profile: 'minecraft:iron/outer', mesh: nativeKey, layers: [{ texture: hash }] });
  catalog.pieces.push({ id: 'minecraft:iron_horse_armor', name: 'Iron Horse Armor', slot: 'body',
    profile: 'minecraft:iron_horse_armor/untrimmed', layers: [{ texture: unavailable }] });
  catalog.playerVisibility = { version: 1, loadouts: [{
    equipment: { head: 'advanced_ae:quantum_helmet' }, classic: { head: 'hidden', hat: 'visible' }, slim: {},
  }] };
  const geometry = { version: 1, meshes: { [key]: Array(32).fill(0), [nativeKey]: Array(64).fill(0) } };
  const files = zipSync({
    'format.txt': strToU8('webcraft-previews-v1/1.0'),
    'catalog.json': strToU8('[]'),
    'designs/webcraft_designs/armor.json': strToU8(JSON.stringify(catalog)),
    'designs/webcraft_designs/armor_geometry.json': strToU8(JSON.stringify(geometry)),
    ['textures/' + hash + '.png']: png,
    ['textures/' + unavailable + '.png']: png,
    'inventory.json': strToU8('{"private":true}'),
  });
  const source = join(root, 'export.zip');
  await writeFile(source, files);
  const output = join(root, 'catalog');
  const revision = 'a'.repeat(64);
  const report = new Proxy({}, { get: () => async () => {} });
  await importRevision(output, source, digest(files), undefined, revision, report, false);
  await assert.rejects(readFile(join(output, 'revisions', revision, 'armory', 'textures', unavailable + '.png')),
    { code: 'ENOENT' });

  const hits = [];
  const serve = createArmory(new Map([
    ['one', { alias: 'one' }],
    ['two', { alias: 'two', webcraft: { origin: 'https://other.invalid' } }],
    ['three', { alias: 'three' }],
  ]), new Map([['one', output]]), undefined, async (url, options) => {
    hits.push(url.href);
    assert.equal(url.origin, 'https://other.invalid');
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, 'error');
    return Response.json(addModpackTrimProfiles(design('minecraft:diamond_helmet', unavailable)));
  });
  const [one, two] = await Promise.all([request(serve, 'server=one'), request(serve, 'server=two')]);
  const firstDesign = JSON.parse(one.body);
  const secondDesign = JSON.parse(two.body);
  assert.equal(firstDesign.pieces[0].id, 'minecraft:iron_helmet');
  assert.equal(secondDesign.pieces[0].id, 'minecraft:diamond_helmet');
  assert.equal(firstDesign.profiles['minecraft:iron/outer'][0].pattern, 'minecraft:spire');
  assert.equal(firstDesign.pieces.length, 3);
  assert.equal(Object.keys(firstDesign.profiles).length, 129);
  assert.equal(Object.keys(secondDesign.profiles).length, 129);
  assert.equal(firstDesign.pieces[1].layers[0].mesh, key);
  assert.deepEqual(firstDesign.pieces[1].hideSkin, ['head']);
  assert.deepEqual(firstDesign.playerVisibility, catalog.playerVisibility);
  assert.equal(firstDesign.pieces[2].mesh, nativeKey);
  assert.equal(firstDesign.pieces[2].profile, 'minecraft:iron/outer');
  assert.deepEqual(JSON.parse((await request(serve, 'server=one&view=geometry')).body), geometry);
  assert.deepEqual((await request(serve, 'server=one&view=texture&hash=' + hash)).body, png);
  assert.equal((await request(serve, 'server=two&view=texture&hash=' + hash)).status, 404);
  assert.equal((await request(serve, 'server=one&view=texture&hash=' + unavailable)).status, 404);
  assert.equal((await request(serve, 'server=three')).status, 404);
  assert.equal((await request(serve, 'server=missing')).status, 404);
  assert.equal((await request(serve, 'server=one', 'POST')).status, 405);
  assert.deepEqual(hits, ['https://other.invalid/api/v1/modules/webcraft_designs/armor/data']);
});

test('the WebCraft Designs module is read with the instance connection token', async t => {
  // WebCraft 1.0 rejects every request without WEBCRAFT_TOKEN once it is set, including public modules.
  const tokenEnv = 'CAPYCRAFT_TEST_ARMORY_TOKEN';
  const token = 'a'.repeat(43);
  process.env[tokenEnv] = token;
  t.after(() => delete process.env[tokenEnv]);
  const seen = [];
  const serve = createArmory(new Map([
    ['locked', { alias: 'locked', webcraft: { origin: 'http://127.0.0.1:27150', tokenEnv } }],
    ['open', { alias: 'open', webcraft: { origin: 'http://127.0.0.1:27151' } }],
  ]), new Map(), undefined, async (url, options) => {
    const authorization = options.headers?.Authorization;
    seen.push([url.origin, authorization]);
    if (url.port === '27150' && authorization !== `Bearer ${token}`) return new Response(null, { status: 401 });
    if (url.pathname.endsWith('/texture')) return new Response(png);
    return Response.json(addModpackTrimProfiles(design('minecraft:diamond_helmet')));
  });
  const locked = await request(serve, 'server=locked');
  assert.equal(locked.status, 200);
  assert.equal(JSON.parse(locked.body).pieces[0].id, 'minecraft:diamond_helmet');
  assert.deepEqual((await request(serve, 'server=locked&view=texture&hash=' + hash)).body, png);
  assert.equal((await request(serve, 'server=open')).status, 200);
  assert.deepEqual(seen, [
    ['http://127.0.0.1:27150', `Bearer ${token}`],
    ['http://127.0.0.1:27150', `Bearer ${token}`],
    ['http://127.0.0.1:27151', undefined],
  ]);
});
