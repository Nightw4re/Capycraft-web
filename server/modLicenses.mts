import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ModLicense, ModLicenseGroup } from '../src/about/modLicenses.mts';
import { isRecord } from '../src/objectPatch.mts';
import { webcraftToken, type Instance } from './instances.mts';
import { modDocuments } from './licenseEvidence.mts';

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
    const declarationSources = new Set<string>();
    for (const declaration of license.declarations) {
      if (!isRecord(declaration) || typeof declaration.value !== 'string') return;
      if (declaration.value.trim()) licenses.add(declaration.value.trim());
      const source = declaration.source;
      if (isRecord(source)) {
        if (typeof source.entry === 'string' && /^META-INF\/[\w.-]+\.toml$/i.test(source.entry)) declarationSources.add(source.entry);
        else if (source.kind === 'loader_metadata') declarationSources.add('NeoForge loader metadata');
      }
    }
    if (typeof license.declared === 'string' && license.declared.trim()) licenses.add(license.declared.trim());
    ids.add(mod.modId);
    mods.push({ id: mod.modId, name: mod.displayName || mod.modId, version: mod.version,
      licenses: [...licenses], status: license.status, declarationSources: [...declarationSources],
      ...modDocuments(payload, mod.artifactId, mod.modId, [...licenses]) });
  }
  return mods;
}

export function createModLicenses(database: DatabaseSync, instances: ReadonlyMap<string, Instance>) {
  database.exec(`CREATE TABLE IF NOT EXISTS mod_licenses (
    server TEXT PRIMARY KEY, origin TEXT NOT NULL, started_at INTEGER NOT NULL, mods TEXT NOT NULL
  ) STRICT`);
  const versioned = database.prepare('PRAGMA table_info(mod_licenses)').all().some(column => column.name === 'evidence_version');
  if (!versioned) database.exec('ALTER TABLE mod_licenses ADD COLUMN evidence_version INTEGER NOT NULL DEFAULT 0');
  database.exec(`CREATE TABLE IF NOT EXISTS previous_mod_licenses (
    server TEXT NOT NULL, origin TEXT NOT NULL, mod_id TEXT NOT NULL, version TEXT NOT NULL, evidence TEXT NOT NULL,
    PRIMARY KEY (server, origin, mod_id, version)
  ) STRICT`);
  const load = database.prepare('SELECT started_at, mods FROM mod_licenses WHERE server = ? AND origin = ?');
  const isCurrent = database.prepare('SELECT 1 FROM mod_licenses WHERE server = ? AND origin = ? AND evidence_version = 1');
  const save = database.prepare(`INSERT INTO mod_licenses VALUES (?, ?, ?, ?, 1)
    ON CONFLICT(server) DO UPDATE SET origin=excluded.origin, started_at=excluded.started_at, mods=excluded.mods, evidence_version=1`);
  const archive = database.prepare(`INSERT INTO previous_mod_licenses VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(server, origin, mod_id, version) DO UPDATE SET evidence=excluded.evidence`);
  const archived = database.prepare(`SELECT evidence FROM previous_mod_licenses
    WHERE server = ? AND origin = ? ORDER BY mod_id, version`);
  const versionKey = (mod: ModLicense) => JSON.stringify([mod.id, mod.version]);
  const names = new Map<string, string>();
  let published: { body: string; tag: string } | undefined;
  const sessions = new Map<string, { startedAt: number; retryAt: number; pending?: Promise<void> }>();
  const sources = [...instances.values()].flatMap(({ alias, name, webcraft }) => {
    if (!webcraft || !['127.0.0.1', '[::1]'].includes(new URL(webcraft.origin).hostname)) return [];
    const token = webcraftToken(webcraft.tokenEnv);
    return token ? [{ alias, name, origin: webcraft.origin, token }] : [];
  });

  async function refresh(running: readonly RunningServer[]) {
    await Promise.all(sources.map(async ({ alias, origin, token }) => {
      const current = running.find(server => server.alias === alias);
      if (!current) return;
      if (names.get(alias) !== current.name) {
        names.set(alias, current.name);
        published = undefined;
      }
      const cached = load.get(alias, origin) as Cached | undefined;
      if (cached && Math.abs(cached.started_at - current.startedAt) <= clockTolerance && isCurrent.get(alias, origin)) return;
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
          else if (sessions.get(alias) === attempt) {
            const active = new Set(mods.map(versionKey));
            const previous: ModLicense[] = cached ? JSON.parse(cached.mods) : [];
            database.exec('BEGIN');
            try {
              for (const mod of previous) {
                if (!active.has(versionKey(mod))) archive.run(alias, origin, mod.id, mod.version, JSON.stringify(mod));
              }
              save.run(alias, origin, attempt.startedAt, JSON.stringify(mods));
              database.exec('COMMIT');
            } catch (error) {
              database.exec('ROLLBACK');
              throw error;
            }
            published = undefined;
          }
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
      response.setHeader('Cache-Control', 'no-cache');
      if (request.method !== 'GET') {
        response.writeHead(405, { Allow: 'GET' }).end(JSON.stringify({ error: 'method_not_allowed' }));
        return;
      }
      if (!published) {
        const servers: ModLicenseGroup[] = sources.flatMap(({ alias, origin, name }) => {
          const cached = load.get(alias, origin) as Cached | undefined;
          if (!cached) return [];
          const mods: ModLicense[] = JSON.parse(cached.mods);
          const active = new Set(mods.map(versionKey));
          const previous = archived.all(alias, origin).map(row => JSON.parse(String(row.evidence)) as ModLicense)
            .filter(mod => !active.has(versionKey(mod)));
          return [{ server: alias, name: names.get(alias) ?? name ?? alias, mods,
            ...(previous.length && { previous }) }];
        });
        const body = JSON.stringify({ servers });
        published = { body, tag: '"' + createHash('sha256').update(body).digest('base64url') + '"' };
      }
      response.setHeader('ETag', published.tag);
      if (request.headers?.['if-none-match'] === published.tag) {
        response.writeHead(304).end();
        return;
      }
      response.end(published.body);
    },
  };
}
