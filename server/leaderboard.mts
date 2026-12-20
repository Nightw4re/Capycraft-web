import type { IncomingMessage, ServerResponse } from 'node:http';
import { leaderboardSize, type LeaderboardCategory, type LeaderboardScore } from '../src/leaderboard.mts';
import { isRecord } from '../src/objectPatch.mts';
import type { Instance } from './instances.mts';
import { playerNamePattern } from './playerRoster.mts';
import type { ProgressResult } from './playerProgressResult.mts';

const cacheLifetime = 5 * 60_000;
const batchSize = 6;

type BoardResult = { scores: LeaderboardScore[] } | { error: string; status: number };
type BoardEntry = { expiresAt: number; result: Promise<BoardResult> };
type ProgressReader = (server: string, player: string) => Promise<ProgressResult>;

export function createLeaderboard(
  instances: ReadonlyMap<string, Instance>,
  getNames: (server: string) => Promise<string[]>,
  progress: Record<LeaderboardCategory, ProgressReader>,
  isHidden = (_server: string, _player: string, _category: LeaderboardCategory) => false,
  now: () => number = Date.now,
) {
  const cache = new Map<string, BoardEntry>();
  // The last board that loaded fully, per instance and category. A rebuild can fail when WebCraft rate-limits the
  // burst of progress reads or is briefly offline; serving this keeps the homepage populated until a rebuild succeeds.
  // Privacy is still applied when serving, so a player who hides a category afterwards is removed from it too.
  const lastGood = new Map<string, { scores: LeaderboardScore[] }>();

  async function load(server: string, category: LeaderboardCategory): Promise<BoardResult> {
    try {
      const roster = (await getNames(server)).filter(player => !isHidden(server, player, category));
      const scores: LeaderboardScore[] = [];
      for (let start = 0; start < roster.length; start += batchSize) {
        const batch = await Promise.all(roster.slice(start, start + batchSize).map(async player => ({
          player,
          result: isHidden(server, player, category) ? undefined : await progress[category](server, player),
        })));
        for (const { player, result } of batch) {
          if (!result || isHidden(server, player, category)) continue;
          if ('error' in result) {
            if (result.error === 'player_not_found' || result.error === 'team_progress_unavailable') continue;
            return result;
          }
          const entry: unknown = JSON.parse(result.body);
          if (!isRecord(entry) || typeof entry.player !== 'string' || entry.player.toLowerCase() !== player.toLowerCase()
            || !playerNamePattern.test(entry.player) || typeof entry.completed !== 'number'
            || !Number.isSafeInteger(entry.completed) || entry.completed < 0
            || !Array.isArray(entry.completedIds) || entry.completedIds.length !== entry.completed) {
            return { status: 502, error: 'invalid_progress' };
          }
          scores.push({ player: entry.player, completed: entry.completed });
        }
      }
      scores.sort((left, right) => right.completed - left.completed || left.player.localeCompare(right.player, 'en'));
      return { scores };
    } catch {
      return { status: 503, error: 'leaderboard_unavailable' };
    }
  }

  async function getBoard(server: string, category: LeaderboardCategory) {
    const key = `${server}/${category}`;
    for (;;) {
      let entry = cache.get(key);
      if (!entry || entry.expiresAt <= now()) {
        entry = { expiresAt: Infinity, result: load(server, category) };
        cache.set(key, entry);
      }
      const result = await entry.result;
      if (cache.get(key) !== entry) continue;
      if (entry.expiresAt === Infinity) entry.expiresAt = now() + ('error' in result ? 1000 : cacheLifetime);
      if (!('error' in result)) {
        lastGood.set(key, result);
        return result;
      }
      return lastGood.get(key) ?? result;
    }
  }

  async function serve(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    const fail = (status: number, error: string) => response.writeHead(status).end(JSON.stringify({ error }));
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return fail(405, 'method_not_allowed');
    }
    const params = new URL(request.url ?? '', 'http://localhost').searchParams;
    const server = params.get('server');
    const category = params.get('category');
    if (!server || (category !== 'achievements' && category !== 'quests')) return fail(400, 'invalid_request');
    const instance = instances.get(server);
    if (!instance?.webcraft?.[category] || !instance.tabs.includes(category)) return fail(404, `${category}_disabled`);
    const result = await getBoard(server, category);
    if ('error' in result) return fail(result.status, result.error);
    const scores = [];
    for (const score of result.scores) {
      if (isHidden(server, score.player, category)) continue;
      scores.push(score);
      if (scores.length === leaderboardSize) break;
    }
    response.end(JSON.stringify({ scores }));
  }
  return Object.assign(serve, { invalidate(server: string) {
    cache.delete(`${server}/achievements`);
    cache.delete(`${server}/quests`);
  } });
}
