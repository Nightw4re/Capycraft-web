import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runnerImport } from 'vite';
import { downloadMinecraftSkin } from '../server/minecraftSkin.mts';
import { factScrollControls } from '../src/layout/factScrolling.mts';
import { formatWorldAge } from '../src/layout/worldAge.mts';
import { readOnlinePlayers } from '../src/onlinePlayers.mts';
import { matchesPickerSearch } from '../src/scene/pickerSearch.mts';
import formationTiming from '../portrait-formation.json' with { type: 'json' };

test('world age chooses compact units and keeps the precise game time in days', () => {
  for (const [days, age] of [[5, '5 d'], [21, '3 wk'], [180, '6 mo'], [600.9, '1.6 yr'], [8623.5, '23.6 yr']] as const) {
    assert.equal(formatWorldAge(days * 24_000, 'en').compact, age);
  }
  assert.match(formatWorldAge(600.9 * 24_000, 'cs').compact, /1,6/);
  assert.equal(formatWorldAge(600.9 * 24_000, 'en').precise, '600.9 days');
  assert.equal(formatWorldAge(1, 'en').precise, '0.000042 days');
});

test('language search uses native and English names without accents or case sensitivity', () => {
  assert.ok(matchesPickerSearch('cestina', 'Čeština', 'Czech'));
  assert.ok(matchesPickerSearch('JAPANESE', '日本語', 'Japanese'));
  assert.ok(matchesPickerSearch('  Klingon Hol ', 'tlhIngan Hol / Klingon'));
  assert.equal(matchesPickerSearch('Esperanto', 'Čeština', 'Czech'), false);
  assert.ok(matchesPickerSearch('  ', 'Čeština', 'Czech'));
});

test('fact controls reflect overflow, scroll boundaries and subpixel rounding', () => {
  assert.deepEqual(factScrollControls({ scrollHeight: 145, clientHeight: 145, scrollTop: 0 }), { up: false, down: false });
  assert.deepEqual(factScrollControls({ scrollHeight: 400, clientHeight: 145, scrollTop: 0 }), { up: false, down: true });
  assert.deepEqual(factScrollControls({ scrollHeight: 400, clientHeight: 145, scrollTop: 123 }), { up: true, down: true });
  assert.deepEqual(factScrollControls({ scrollHeight: 400, clientHeight: 145, scrollTop: 254.8 }), { up: true, down: false });
});

test('online rows preserve rank labels without replacing canonical names or publishing UUIDs', () => {
  assert.deepEqual(readOnlinePlayers({ players: [{
    name: 'nightware6', displayName: 'Unobtainium Capy nightware6', uuid: 'private', pingMillis: 20,
  }] }), [{ name: 'nightware6', displayName: 'Unobtainium Capy nightware6', pingMillis: 20 }]);
  assert.equal(readOnlinePlayers({ players: [{ name: 'Unobtainium Capy nightware6', pingMillis: 20 }] }), undefined);
});

test('skin metadata takes precedence and an unlabelled Slim atlas skips the black arm padding', async () => {
  const slimImage = await readFile(new URL('../assets/nugwa-a7cd3a2452c6.png', import.meta.url));
  const classicImage = await readFile(new URL('../assets/nightware6-56ec53e9f367.png', import.meta.url));
  for (const { image, model, expected } of [
    { image: slimImage, model: undefined, expected: 'slim' },
    { image: classicImage, model: undefined, expected: 'classic' },
    { image: slimImage, model: 'classic', expected: 'classic' },
    { image: classicImage, model: 'slim', expected: 'slim' },
  ]) {
    const skin = await downloadMinecraftSkin('Builder', async url => {
      if (url.startsWith('https://api.mojang.com/')) return Response.json({ id: 'a'.repeat(32) });
      if (url.startsWith('https://textures.minecraft.net/')) return new Response(image);
      const SKIN = { url: 'https://textures.minecraft.net/texture/' + 'a'.repeat(64), metadata: model && { model } };
      return Response.json({ properties: [{ name: 'textures', value: Buffer.from(JSON.stringify({ textures: { SKIN } })).toString('base64') }] });
    });
    assert.equal(skin.model, expected);
    assert.deepEqual(skin.bytes, image);
  }
  const { module: { skinFaces } } = await runnerImport('./src/portrait/skinGeometry.ts', { configFile: false });
  const { module: { standing } } = await runnerImport('./src/portrait/nugwaAnimation.ts', { configFile: false });
  for (const [model, width] of [['classic', 4], ['slim', 3]]) {
    const faces = skinFaces(standing, false, model);
    for (const [u, v] of [[44, 20], [44, 36], [36, 52], [52, 52]]) {
      assert.ok(faces.some(face => face.texture[0] === u && face.texture[1] === v && face.width === width));
    }
    const arm = faces.find(face => face.texture[0] === 44 && face.texture[1] === 20);
    assert.ok(arm);
    const measured = Math.hypot(...arm.corners[0].map((value, i) => value - arm.corners[1][i]));
    assert.ok(Math.abs(measured - width) < 1e-8);
    const rearArms = faces.filter(face => face.texture[0] === 48 + width && face.texture[1] === 20
      || face.texture[0] === 40 + width && face.texture[1] === 52);
    assert.equal(rearArms.length, 2);
  }
});

test('showcase fits nine actors with perspective, leaves an open wing slot for even groups and rotates the spotlight', async () => {
  const { module: { showcaseScene, showcaseSceneCount } } = await runnerImport('./src/portrait/showcaseScenes.ts', { configFile: false });
  const { module: { cameraYaw, projectFigure, stageHeight, stageWidth } } = await runnerImport('./src/portrait/portraitScene.ts', { configFile: false });
  const { module: { skinFaces } } = await runnerImport('./src/portrait/skinGeometry.ts', { configFile: false });
  const players = Array.from({ length: 10 }, (_, i) => `player${i}`);
  const formation = showcaseScene(players, 1, 50, true).frames()[0].frame;
  assert.equal(formation.actors.length, 9);
  assert.ok(formation.actors.every(({ yaw, pose }) => yaw === cameraYaw && pose.headYaw === 0));
  assert.equal(formation.spotlight, players[0]);
  assert.equal(formation.actors[1].x + formation.actors[2].x, formation.actors[0].x * 2);
  const center = formation.actors[0].x;
  assert.equal(formation.actors.filter(({ x }) => x < center).length, 4);
  assert.equal(formation.actors.filter(({ x }) => x > center).length, 4);
  const evenGroup = showcaseScene(players.slice(0, 8), 1, 50, true).frames()[0].frame;
  assert.equal(evenGroup.actors.filter(({ x }) => x < center).length, 4);
  assert.equal(evenGroup.actors.filter(({ x }) => x > center).length, 3);
  const wing = [formation.actors[0], ...formation.actors.filter(({ x }) => x > center)];
  assert.ok(wing.slice(1).every((actor, index) =>
    actor.scale < wing[index].scale && actor.y < wing[index].y && actor.depth < wing[index].depth));
  assert.ok(wing[0].scale > 0.9 && wing.at(-1).scale > 0.45);
  assert.ok(wing[1].x - wing[0].x > wing[4].x - wing[3].x);
  for (const actor of formation.actors) {
    const project = projectFigure(actor);
    for (const { corners: [a, b, c] } of skinFaces(actor.pose, false, 'classic')) {
      for (const [x, y] of [a, b, c, b.map((coordinate, i) => coordinate + c[i] - a[i])].map(project)) {
        assert.ok(Math.abs(x - stageWidth / 2) < 160 && y >= 0 && y <= stageHeight);
      }
    }
  }
  const largeScene = showcaseScene(players, 1, 67).frames();
  assert.deepEqual(largeScene.at(-1), { duration: formationTiming.finalHoldMs, frame: formation });
  assert.equal(largeScene.at(-2).frame.actors.length, 9);
  assert.deepEqual(largeScene.at(-2).frame.actors[0], formation.actors[0]);
  assert.ok(showcaseScene(players, 1, 50).frames()[0].frame.actors[0].y < -100);
  assert.equal(showcaseSceneCount, 2);
  assert.equal(Math.abs(showcaseScene(players, 1, 50, true).frames()[0].frame.actors[0].y), 0);
  assert.equal(showcaseScene([players[0]], 0, 50, true).frames().length, 1);
  assert.equal(showcaseScene([], 0, 50).frames().length, 0);
});

test('the next turn starts with the first player outside the formation and each player leads once per round', async () => {
  const { module: { showcaseScene, showcaseSceneCount } } = await runnerImport('./src/portrait/showcaseScenes.ts', { configFile: false });
  for (const count of [3, 10, 18, 30]) {
    const players = Array.from({ length: count }, (_, i) => `player${i}`);
    const turns = players.map((_, i) => showcaseScene(players, i * showcaseSceneCount, 50).cast[0]);
    assert.equal(new Set(turns).size, count);
    if (count > 9) assert.equal(turns[1], players[9]);
    for (const [i, name] of turns.entries()) {
      assert.equal(showcaseScene(players, i * showcaseSceneCount + 1, 50).cast[0], name);
    }
  }
});

test('a three-player roster occupies three formation slots without duplicates', async () => {
  const { module: { showcaseScene } } = await runnerImport('./src/portrait/showcaseScenes.ts', { configFile: false });
  const players = ['nugwa', 'nightware6', 'drairs'];
  const scene = showcaseScene(players, 1, 50, true);
  const [{ frame }] = scene.frames();
  assert.deepEqual(scene.cast, players);
  assert.deepEqual(frame.actors.map(({ player }) => player), players);
  assert.deepEqual(frame.nameplates.map(({ player }) => player), players);
  assert.equal(new Set(frame.actors.map(({ x }) => x)).size, 3);
  assert.equal(showcaseScene(players, 0, 50, true).cast.length, 1);
  assert.equal(showcaseScene([], 1, 50, true).frames().length, 0);
});

test('showcase landing stays upright until a fast ground contact and then braces on one hand', async () => {
  const { module: { showcaseScene } } = await runnerImport('./src/portrait/showcaseScenes.ts', { configFile: false });
  const { module: { skinFaces } } = await runnerImport('./src/portrait/skinGeometry.ts', { configFile: false });
  const players = ['nugwa'];
  const { pose: turn } = showcaseScene(players, 0, 50).frames()[0].frame.actors[0];
  for (const interval of [50, 67]) {
    const frames = showcaseScene(players, 1, interval).frames();
    const actors = frames.map(({ frame }) => frame.actors[0]);
    const contact = actors.findIndex(({ y }) => y === 0);
    const contactTime = contact * frames[0].duration;
    assert.ok(contact > 0 && contactTime >= 300 && contactTime <= 350);
    for (const { pose } of actors.slice(0, contact)) {
      assert.deepEqual(pose.torso, turn.torso);
      assert.deepEqual(pose.leftArm, turn.leftArm);
      assert.deepEqual(pose.rightLeg, turn.rightLeg);
    }
    const { pose: impact } = actors[Math.ceil(550 / frames[0].duration)];
    assert.ok(impact.leftArm[2][1] > -1);
    assert.ok(impact.rightArm[2][1] < -10);
    assert.ok(impact.rightLeg[1][1] < impact.leftLeg[1][1] - 4);
    assert.deepEqual(actors.at(-1).pose.rightArm, turn.rightArm);
    for (const [index, actor] of actors.entries()) {
      if (index && index <= contact) {
        const step = actor.y - actors[index - 1].y;
        assert.ok(step >= 0 && step <= 27, `Unexpected movement per frame: ${step}`);
      }
      for (const model of ['classic', 'slim', 'legacy']) {
        assert.ok(skinFaces(actor.pose, false, model).every(({ corners }) => corners.flat().every(Number.isFinite)));
      }
    }
  }
});

test('showcase landings enter in order, move the whole view on hand contact and hold the final V', async () => {
  const { module: { showcaseScene } } = await runnerImport('./src/portrait/showcaseScenes.ts', { configFile: false });
  const players = ['nugwa', 'nightware6', 'drairs'];
  const frames = showcaseScene(players, 1, 50).frames();
  const secondArrival = formationTiming.arrivalSpacingMs;
  const secondImpact = secondArrival + 495;
  const at = time => frames[Math.min(Math.ceil(time / frames[0].duration), frames.length - 1)].frame.actors;
  assert.deepEqual(at(100).map(({ player }) => player), players.slice(0, 1));
  assert.deepEqual(at(secondArrival - 40).map(({ player }) => player), players.slice(0, 1));
  assert.deepEqual(at(secondArrival + 40).map(({ player }) => player), players.slice(0, 2));
  assert.deepEqual(at(secondArrival * 2 + 40).map(({ player }) => player), players);
  assert.ok(at(secondArrival + 40)[1].y < -100);
  assert.ok(at(secondArrival * 2 + 40)[2].y < -100);

  const [beforeFront, beforeLeft] = at(secondImpact - 40);
  const [impactFront, impactLeft] = at(secondImpact);
  assert.ok(Math.hypot(impactFront.x - beforeFront.x, impactFront.y - beforeFront.y) > 0.1);
  assert.ok(Math.abs((impactFront.x - beforeFront.x) - (impactLeft.x - beforeLeft.x)) < 1e-8);
  assert.ok(Math.abs((impactFront.y - beforeFront.y) - (impactLeft.y - beforeLeft.y)) < 1e-8);
  assert.equal(at(secondImpact + 190)[0].x, beforeFront.x);
  const peak = start => frames.slice(Math.ceil(start / frames[0].duration), Math.floor((start + 90) / frames[0].duration))
    .reduce((max, { frame }) => Math.max(max, Math.hypot(frame.actors[0].x - beforeFront.x, frame.actors[0].y)), 0);
  assert.ok(peak(495) > peak(secondImpact));

  const final = at(5000);
  assert.equal(final[0].x - final[1].x, final[2].x - final[0].x);
  assert.ok(final[0].depth > final[1].depth && final[1].depth === final[2].depth);
  assert.equal(frames.at(-1).duration, formationTiming.finalHoldMs);
  assert.deepEqual(at(4000), final);
  assert.deepEqual(showcaseScene(players, 1, 50, true).frames()[0].frame.actors, final);
});
