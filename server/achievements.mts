import { isItemId } from '../src/items/itemRoutes.mts';
import { compactProgress, type createProgressCache } from './progressCache.mts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readAchievementCatalog } from '../src/achievements.mts';
import { webcraftToken, type Instance } from './instances.mts';
import { playerNamePattern } from './playerRoster.mts';
import type { ProgressResult } from './playerProgressResult.mts';

export function createAchievements(instances: ReadonlyMap<string, Instance>, getNames: (server: string) => Promise<string[]>,
  cache?: ReturnType<typeof createProgressCache>, canRead = (_server: string, _player: string) => true) {
  async function load(server: string, player: string | null, progressView: boolean, usePlayerCache = true): Promise<ProgressResult> {
    const fail = (status: number, error: string) => ({ status, error });
    const instance = instances.get(server);
    const webcraft = instance?.webcraft;
    if (!webcraft?.achievements || !instance?.tabs.includes('achievements')) return fail(404, 'achievements_disabled');
    const token = webcraftToken(webcraft.tokenEnv);
    if (!token) return fail(403, 'feed_restricted');

    try {
      const url = new URL('/api/v1/internal/advancements', webcraft.origin);
      let knownPlayer: string | undefined;
      if (player !== null) {
        knownPlayer = (await getNames(server)).find(name => name.toLowerCase() === player.toLowerCase());
        if (!knownPlayer) return fail(404, 'player_not_found');
        url.searchParams.set('player', knownPlayer);
      }
      const compact = progressView && knownPlayer !== undefined;
      // Check older catalogs more often so new server layout data becomes visible after an upgrade.
      const saved = player === null ? await cache?.(server, 'achievements-catalog-v3', null)
        : compact && usePlayerCache ? await cache?.(server, 'achievements', knownPlayer ?? null) : undefined;
      const legacy = player === null ? await cache?.(server, 'achievements-catalog-v2', null, 60_000) : undefined;
      const fresh = saved?.fresh ?? legacy?.fresh;
      if (fresh) return { body: fresh };
      const unavailable = async () => {
        const stale = saved?.stale ?? legacy?.stale
          ?? (player === null ? (await cache?.(server, 'achievements', null))?.stale : undefined);
        return stale ? { body: stale } : fail(503, 'achievements_unavailable');
      };
      if (compact) url.searchParams.set('view', 'progress');
      const fetchUpstream = () => fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(8_000),
      }).catch(() => undefined);
      let upstream = await fetchUpstream();
      if (compact && upstream?.status === 400) {
        await upstream.body?.cancel().catch(() => undefined);
        url.searchParams.delete('view');
        upstream = await fetchUpstream();
      }
      if (!upstream) return unavailable();
      if (!upstream.ok) {
        const error = upstream.status === 404 && knownPlayer ? await upstream.json().catch(() => undefined) : undefined;
        if (error?.error === 'player_not_found') return fail(404, 'player_not_found');
        if (!upstream.bodyUsed) await upstream.body?.cancel().catch(() => {});
        if (upstream.status === 401 || upstream.status === 403) return fail(403, 'feed_restricted');
        return unavailable();
      }
      const raw: unknown = await upstream.json();
      if (compact) {
        const progress = compactProgress(raw, isItemId);
        if (!progress) return fail(502, 'invalid_achievements');
        const body = { ...progress, player: knownPlayer };
        return { body: saved?.save(body) ?? JSON.stringify(body) };
      }
      const data = readAchievementCatalog(raw, knownPlayer);
      if (!data) return fail(502, 'invalid_achievements');
      const target = player === null && !data.advancements.some(entry => entry.position) ? legacy : saved;
      return { body: target?.save(data) ?? JSON.stringify(data) };
    } catch {
      return fail(502, 'invalid_achievements');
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
    const player = params.get('player');
    if (!server || (player !== null && !playerNamePattern.test(player))) return fail(400, 'invalid_request');
    if (player !== null && !canRead(server, player)) return fail(404, 'player_not_found');
    const result = await load(server, player, params.get('view') === 'progress');
    if (player !== null && !canRead(server, player)) return fail(404, 'player_not_found');
    return 'error' in result ? fail(result.status, result.error) : response.end(result.body);
  }

  return Object.assign(serve, {
    getProgress: (server: string, player: string) => load(server, player, true),
    getLeaderboardProgress: (server: string, player: string) => load(server, player, true, false),
  });
}
