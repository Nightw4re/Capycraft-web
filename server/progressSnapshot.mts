import { readFile, stat } from 'node:fs/promises';
import type { LeaderboardCategory } from '../src/leaderboard.mts';
import { isRecord } from '../src/objectPatch.mts';
import type { Instance } from './instances.mts';
import { playerNamePattern } from './playerRoster.mts';
import type { ProgressResult } from './playerProgressResult.mts';

/** One player's completed advancement and quest IDs, as written by scripts/export-ftb-progress.py. */
type SnapshotPlayer = { name: string } & Record<LeaderboardCategory, string[]>;
type Snapshot = { players: SnapshotPlayer[] };
type Loaded = { modified: number; snapshot: Snapshot };

const completedIdPattern = /^[a-z0-9_.-]+:[a-z0-9_./-]+$|^[0-9A-F]{16}$/;

export function parseProgressSnapshot(value: unknown): Snapshot | undefined {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.players)) return;
  const players: SnapshotPlayer[] = [];
  const seen = new Set<string>();
  for (const entry of value.players) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !playerNamePattern.test(entry.name)) return;
    const { achievements, quests } = entry;
    if (![achievements, quests].every(ids => Array.isArray(ids)
      && ids.every(id => typeof id === 'string' && completedIdPattern.test(id)) && new Set(ids).size === ids.length)) return;
    const key = entry.name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    players.push({ name: entry.name, achievements: achievements as string[], quests: quests as string[] });
  }
  return { players };
}

/** Leaderboard data for servers without WebCraft, read from an exported progress snapshot file. */
export function createProgressSnapshots(instances: ReadonlyMap<string, Instance>) {
  const loaded = new Map<string, Promise<Loaded | undefined>>();
  const modifiedAt = new Map<string, number>();

  async function load(server: string): Promise<Snapshot | undefined> {
    const path = instances.get(server)?.progressSnapshot;
    if (!path) return;
    const modified = (await stat(path)).mtimeMs;
    if (modifiedAt.get(server) !== modified || !loaded.has(server)) {
      modifiedAt.set(server, modified);
      loaded.set(server, readFile(path, 'utf8').then(text => {
        const snapshot = parseProgressSnapshot(JSON.parse(text));
        return snapshot && { modified, snapshot };
      }).catch(() => undefined));
    }
    const result = await loaded.get(server)!;
    if (!result) throw new Error('The progress snapshot is invalid.');
    return result.snapshot;
  }

  return {
    has: (server: string) => !!instances.get(server)?.progressSnapshot,
    async getNames(server: string) {
      return (await load(server))?.players.map(player => player.name) ?? [];
    },
    progress(category: LeaderboardCategory) {
      return async (server: string, name: string): Promise<ProgressResult> => {
        const snapshot = await load(server).catch(() => undefined);
        if (!snapshot) return { status: 503, error: 'progress_unavailable' };
        const player = snapshot.players.find(entry => entry.name.toLowerCase() === name.toLowerCase());
        if (!player) return { status: 404, error: 'player_not_found' };
        const completedIds = player[category];
        return { body: JSON.stringify({ player: player.name, completed: completedIds.length, completedIds }) };
      };
    },
  };
}
