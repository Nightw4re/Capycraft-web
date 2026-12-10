import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import type { Plugin } from 'vite';
import type { Instance } from '../server/instances.mts';
import { downloadMinecraftSkin } from '../server/minecraftSkin.mts';
import { serverDirectoryPath } from '../src/liveUpdates.mts';
import { leaderboardPath } from '../src/leaderboard.mts';
import { achievementsPath } from '../src/achievements.mts';
import { questsPath } from '../src/quests.mts';
import { portraitCast } from '../src/portrait/portraitCast.mts';

const players = [
  { name: 'nugwa', pin: 23, color: '#548992' },
  { name: 'nightware6', pin: 68, color: '#59436f' },
  { name: 'drairs', pin: 125, color: '#a76b43' },
] as const;
const names = players.map(player => player.name);

export function devFixtures(instances: ReadonlyMap<string, Instance>) {
  const directory = [...instances.values()].map(({ alias, name, tabs }, index) => ({
    alias, name: name ?? alias, tabs: [...new Set([...tabs, 'players', 'achievements', 'quests'])],
    status: 'ready', playersOnline: names.length, maxPlayers: 20 + index * 10,
    totalUptimeSeconds: 86400 * (index + 2), worldGameTimeTicks: 2456789 * (index + 1),
    performance: { tps: 20, mspt: 18.2 + index, msptP95: 45.6 + index },
  }));
  const leaderboard = (index: number, quests: boolean) => {
    const rotation = directory[index]?.alias === 'evo2' ? 0 : index;
    return { scores: names.map((player, rank) => ({
      player, completed: (quests ? 260 : 870) + index * 59 + ((rank + rotation + Number(quests)) % names.length) * 157,
    })).sort((a, b) => b.completed - a.completed) };
  };
  return {
    directory,
    supporters: { players: Object.fromEntries(directory.map(({ alias }) => [alias, names])),
      thanks: names, profiles: names.map(name => ({ name, identity: 'minecraft' })), showcase: names },
    roster: (index: number) => ({ status: 'ready', players: players.map(({ name, pin }, player) => ({
      name, pingMillis: pin + index * 5, maxHealth: 20, gameMode: 'survival',
      playTimeMinutes: 765 + index * 90 + (directory[index]?.alias === 'evo2' ? players.length - 1 - player : player) * 350,
    })) }),
    leaderboard,
    progress(index: number, quests: boolean, requestedPlayer: string) {
      const { scores } = leaderboard(index, quests);
      const score = scores.find(({ player }) => player === requestedPlayer.toLowerCase());
      if (!score) return;
      const completedIds = Array.from({ length: score.completed }, (_, i) =>
        quests ? (i + 1).toString(16) : `demo:advancement_${i + 1}`);
      return { ...score, total: scores[0].completed + 157, completedIds };
    },
  };
}

async function skinFor(player: typeof players[number]) {
  try {
    return await downloadMinecraftSkin(player.name, url => fetch(url, {
      redirect: 'error', signal: AbortSignal.timeout(1400),
    }));
  } catch {
    const bundled = portraitCast.find(({ name }) => name.toLowerCase() === player.name);
    if (bundled) return { bytes: await readFile(bundled.skin), model: bundled.model };
    const bytes = await sharp({ create: { width: 64, height: 32, channels: 4, background: '#00000000' } })
      .composite([
        { input: { create: { width: 32, height: 16, channels: 4, background: '#b88e69' } }, left: 0, top: 0 },
        { input: { create: { width: 64, height: 16, channels: 4, background: player.color } }, left: 0, top: 16 },
        { input: { create: { width: 6, height: 1, channels: 4, background: '#373442' } }, left: 9, top: 11 },
      ]).png().toBuffer();
    return { bytes, model: 'classic' };
  }
}

export function devPlayerFixtures(instances: ReadonlyMap<string, Instance>): Plugin {
  return {
    name: 'capycraft-dev-player-fixtures',
    apply: 'serve',
    configureServer({ middlewares }) {
      const fixture = devFixtures(instances);
      const skins = new Map<string, ReturnType<typeof skinFor>>();
      middlewares.use((request, response, next) => {
        if (request.method !== 'GET' || !request.url) return next();
        const { pathname, searchParams } = new URL(request.url, 'http://localhost');
        const alias = searchParams.get('server');
        const index = fixture.directory.findIndex(server => server.alias === alias);
        const json = (body: object) => response.writeHead(200, {
          'Content-Type': 'application/json', 'Cache-Control': 'no-store',
        }).end(JSON.stringify(body));
        if (pathname === serverDirectoryPath) return void json({ servers: fixture.directory });
        if (pathname === '/api/supporters' && !searchParams.has('avatar')) return void json(fixture.supporters);
        if (pathname === leaderboardPath && index >= 0) {
          const category = searchParams.get('category');
          if (category === 'quests' || category === 'achievements') return void json(fixture.leaderboard(index, category === 'quests'));
        }
        if ((pathname === achievementsPath || pathname === questsPath) && index >= 0 && searchParams.get('view') === 'progress') {
          const progress = fixture.progress(index, pathname === questsPath, searchParams.get('player') ?? '');
          if (progress) return void json(progress);
        }
        if (pathname === '/api/players') {
          if (searchParams.get('roster') === '1' && (alias === null || index >= 0)) return void json({ players: names });
          if (searchParams.get('online') === '1' && index >= 0) return void json(fixture.roster(index));
          const player = players.find(({ name }) => name === searchParams.get('skin')?.toLowerCase());
          if (player) {
            let skin = skins.get(player.name);
            if (!skin) skins.set(player.name, skin = skinFor(player));
            void skin.then(({ bytes, model }) => response.writeHead(200, {
              'Content-Type': 'image/png', 'X-Minecraft-Skin-Model': model, 'Cache-Control': 'no-store',
            }).end(bytes), () => response.writeHead(503).end());
            return;
          }
        }
        next();
      });
    },
  };
}
