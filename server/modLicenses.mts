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
const fetchTimeout = 10_000;
const errorBodyLimit = 4096;
const errorCode = /^[a-z0-9_]{1,64}$/;
type Log = Pick<Console, 'info' | 'warn'>;

// Reads at most errorBodyLimit bytes of an error response and returns its WebCraft error code, if any.
async function readErrorCode(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (length <= errorBodyLimit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      length += value.length;
    }
  } catch {
    return;
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (length > errorBodyLimit) return;
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return isRecord(body) && typeof body.error === 'string' && errorCode.test(body.error) ? body.error : undefined;
  } catch {
    return;
  }
}

function describeStatus(status: number, code: string | undefined) {
  if (status === 404) return 'the mod attribution feed was not found; enable modAttributionsEnabled in webcraft-server.toml'
    + ' or update WebCraft';
  if (status === 401 || status === 403) return 'WebCraft rejected the configured token';
  if (code === 'mod_attributions_loading') return 'WebCraft is still collecting mod attributions';
  if (code === 'mod_attributions_unavailable') return 'WebCraft reports mod attributions as unavailable';
  if (status === 429) return 'WebCraft rate-limited the request';
  return status >= 500 ? 'WebCraft reported a server error' : 'WebCraft rejected the request';
}

// Names the failure without echoing error messages, which can contain response text.
function describeError(error: unknown) {
  if (!(error instanceof Error)) return 'unexpected error';
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return `no response within ${fetchTimeout / 1000} s`;
  if (error instanceof SyntaxError) return 'the response was not valid JSON';
  const code = isRecord(error.cause) && typeof error.cause.code === 'string' && /^[A-Z_]{1,32}$/.test(error.cause.code)
    ? error.cause.code : undefined;
  return code ? `connection failed (${code})` : `request failed (${error.name})`;
}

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

export function createModLicenses(database: DatabaseSync, instances: ReadonlyMap<string, Instance>, log: Log = console) {
  // One line per outcome and server session: minute-by-minute retries of the same failure stay quiet,
  // while a changed outcome or a server restart is logged again.
  const reported = new Map<string, string>();
  const report = (alias: string, startedAt: number, level: 'info' | 'warn', message: string) => {
    const key = `${startedAt}\n${message}`;
    if (reported.get(alias) === key) return;
    reported.set(alias, key);
    log[level](`Mod licenses for ${alias}: ${message}`);
  };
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
      const retry = () => attempt.retryAt === Infinity ? 'not retrying until the server restarts'
        : `retrying in ${retryInterval / 1000} s`;
      let stage = 'request';
      attempt.pending = (async () => {
        try {
          const response = await fetch(new URL(feedPath, origin), {
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
            redirect: 'error', signal: AbortSignal.timeout(fetchTimeout),
          });
          if (!response.ok) {
            const code = await readErrorCode(response);
            if (response.status === 503) {
              if (code === 'mod_attributions_unavailable') attempt.retryAt = Infinity;
            } else if (response.status < 500) {
              attempt.retryAt = Infinity;
            }
            const loading = code === 'mod_attributions_loading';
            report(alias, attempt.startedAt, loading ? 'info' : 'warn', `WebCraft returned HTTP ${response.status}`
              + `${code ? ` (${code})` : ''}: ${describeStatus(response.status, code)}; ${retry()}.`);
            return;
          }
          stage = 'response';
          const mods = readModLicenses(await response.json());
          if (!mods) {
            attempt.retryAt = Infinity;
            report(alias, attempt.startedAt, 'warn', `WebCraft returned HTTP ${response.status} with an unsupported or invalid mod attribution payload`
              + ` (schemaVersion 1 expected); ${retry()}.`);
          } else if (sessions.get(alias) === attempt) {
            stage = 'save';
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
            report(alias, attempt.startedAt, 'info', `loaded ${mods.length} mods from WebCraft (HTTP ${response.status}).`);
          }
          // Otherwise a newer server session replaced this one while the request ran; its own refresh saves the snapshot.
        } catch (error) {
          // Keep the last successful snapshot during a feed outage and retry after retryInterval.
          const reason = stage === 'save' ? 'could not save the snapshot' : describeError(error);
          report(alias, attempt.startedAt, 'warn', `${stage === 'request' ? 'request' : stage === 'save' ? 'snapshot' : 'response'} failed:`
            + ` ${reason}; ${retry()}.`);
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
