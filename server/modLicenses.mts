import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { ModLicense, ModLicenseGroup } from '../src/about/modLicenses.mts';
import { isRecord } from '../src/objectPatch.mts';
import { webcraftToken, type Instance } from './instances.mts';

type RunningServer = { alias: string; name: string; startedAt: number };
type Cached = { started_at: number; mods: string };
const feedPath = '/api/v1/internal/mod-attributions';
const clockTolerance = 5000;
const retryInterval = 60_000;

export function readModLicenses(payload: unknown): ModLicense[] | undefined {
  if (!isRecord(payload) || payload.schemaVersion !== 1 || typeof payload.generatedAt !== 'string'
    || !Number.isFinite(Date.parse(payload.generatedAt)) || !Array.isArray(payload.mods)) return;
  const mods: ModLicense[] = [];
  const ids = new Set<string>();
  for (const mod of payload.mods) {
    if (!isRecord(mod) || typeof mod.modId !== 'string' || typeof mod.displayName !== 'string'
      || typeof mod.version !== 'string' || !isRecord(mod.metadata) || !isRecord(mod.metadata.license)) return;
    if (mod.kind === 'minecraft' || mod.kind === 'loader') continue;
    if ((mod.kind !== 'mod' && mod.kind !== 'bundled_mod') || ids.has(mod.modId)) return;
    const license = mod.metadata.license;
    if (typeof license.status !== 'string' || !['declared', 'multiple', 'conflicting', 'ambiguous', 'missing'].includes(license.status)
      || !Array.isArray(license.declarations)) return;
    const licenses = new Set<string>();
    for (const declaration of license.declarations) {
      if (!isRecord(declaration) || typeof declaration.value !== 'string') return;
      if (declaration.value.trim()) licenses.add(declaration.value.trim());
    }
    if (typeof license.declared === 'string' && license.declared.trim()) licenses.add(license.declared.trim());
    ids.add(mod.modId);
    mods.push({ id: mod.modId, name: mod.displayName || mod.modId, version: mod.version,
      licenses: [...licenses], status: license.status });
  }
  return mods;
}

export function createModLicenses(database: DatabaseSync, instances: ReadonlyMap<string, Instance>) {
  database.exec(`CREATE TABLE IF NOT EXISTS mod_licenses (
    server TEXT PRIMARY KEY, origin TEXT NOT NULL, started_at INTEGER NOT NULL, mods TEXT NOT NULL
  ) STRICT`);
  const load = database.prepare('SELECT started_at, mods FROM mod_licenses WHERE server = ? AND origin = ?');
  const save = database.prepare(`INSERT INTO mod_licenses VALUES (?, ?, ?, ?)
    ON CONFLICT(server) DO UPDATE SET origin=excluded.origin, started_at=excluded.started_at, mods=excluded.mods`);
  const names = new Map<string, string>();
  const sessions = new Map<string, { startedAt: number; retryAt: number; pending?: Promise<void> }>();
  const sources = [...instances.values()].flatMap(({ alias, webcraft }) => {
    if (!webcraft || !['127.0.0.1', '[::1]'].includes(new URL(webcraft.origin).hostname)) return [];
    const token = webcraftToken(webcraft.tokenEnv);
    return token ? [{ alias, origin: webcraft.origin, token }] : [];
  });

  async function refresh(running: readonly RunningServer[]) {
    await Promise.all(sources.map(async ({ alias, origin, token }) => {
      const current = running.find(server => server.alias === alias);
      if (!current) return;
      names.set(alias, current.name);
      const cached = load.get(alias, origin) as Cached | undefined;
      if (cached && Math.abs(cached.started_at - current.startedAt) <= clockTolerance) return;
      let session = sessions.get(alias);
      if (!session || Math.abs(session.startedAt - current.startedAt) > clockTolerance) {
        session = { startedAt: current.startedAt, retryAt: 0 };
        sessions.set(alias, session);
      }
      if (session.pending) return session.pending;
      if (Date.now() < session.retryAt) return;
      const attempt = session;
      attempt.retryAt = Date.now() + retryInterval;
      attempt.pending = (async () => {
        try {
          const response = await fetch(new URL(feedPath, origin), {
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
            redirect: 'error', signal: AbortSignal.timeout(10_000),
          });
          if (!response.ok) {
            if (response.status === 503) {
              const info: unknown = await response.json().catch(() => undefined);
              if (isRecord(info) && info.error === 'mod_attributions_unavailable') attempt.retryAt = Infinity;
            } else {
              if (response.status < 500) attempt.retryAt = Infinity;
              await response.body?.cancel();
            }
            return;
          }
          const mods = readModLicenses(await response.json());
          if (!mods) attempt.retryAt = Infinity;
          else if (sessions.get(alias) === attempt) save.run(alias, origin, attempt.startedAt, JSON.stringify(mods));
        } catch {
          // Retain the last successful snapshot during a feed outage.
        } finally {
          attempt.pending = undefined;
        }
      })();
      return attempt.pending;
    }));
  }

  return {
    refresh,
    serve(request: IncomingMessage, response: ServerResponse) {
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      if (request.method !== 'GET') {
        response.writeHead(405, { Allow: 'GET' }).end(JSON.stringify({ error: 'method_not_allowed' }));
        return;
      }
      const servers: ModLicenseGroup[] = sources.flatMap(({ alias, origin }) => {
        const cached = load.get(alias, origin) as Cached | undefined;
        return cached ? [{ server: alias, name: names.get(alias) ?? alias, mods: JSON.parse(cached.mods) }] : [];
      });
      response.end(JSON.stringify({ servers }));
    },
  };
}
