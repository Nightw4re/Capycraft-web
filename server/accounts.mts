import { createHmac, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { createClerkClient } from '@clerk/backend';
import { linkCodePattern, minecraftUsernamePattern, type MinecraftIdentity, type MinecraftLink } from '../src/auth/account.mts';
import { readPrivacyFields } from '../src/auth/playerPrivacy.mts';
import { isServerAlias } from '../src/minecraftServers.mjs';
import { webcraftToken, type Instance } from './instances.mts';
import { uuidPattern } from './playerRoster.mts';
import { createPlayerPrivacy } from './playerPrivacy.mts';
import { createAccountLinks } from './accountLinks.mts';
import { migrateAccountLinks } from './accountLinkSchema.mts';

const redeemPath = '/api/v1/internal/account-links/redeem';
const attemptLifetime = 10 * 60_000;
const maxBodyBytes = 1024;

export function clerkConfiguration() {
  const publishableKey = process.env.VITE_CLERK_PUBLISHABLE_KEY?.trim();
  const secretKey = process.env.CLERK_SECRET_KEY?.trim();
  const jwtKey = process.env.CLERK_JWT_KEY?.replace(/\\n/g, '\n').trim();
  const origins = (process.env.CLERK_AUTHORIZED_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
  if (!publishableKey || !secretKey || !origins.length || origins.some(origin => {
    const url = URL.canParse(origin) ? new URL(origin) : null;
    return !url || url.origin !== origin || (url.protocol !== 'https:'
      && (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
  })) return null;
  const clerk = createClerkClient({ publishableKey, secretKey, jwtKey });
  return { clerk, origins };
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return null;
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > maxBodyBytes) return null;
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    // Treat malformed or interrupted input as an invalid submission.
    return null;
  }
}

function readCodeSubmission(value: unknown) {
  if (value && typeof value === 'object' && 'server' in value && isServerAlias(value.server)
    && 'code' in value && typeof value.code === 'string' && linkCodePattern.test(value.code)) {
    return { server: value.server, code: value.code };
  }
  return null;
}

function readThanksPreference(value: unknown) {
  if (value && typeof value === 'object' && Object.keys(value).length === 1
    && 'showInThanks' in value && typeof value.showInThanks === 'boolean') return value.showInThanks;
  return null;
}

function redemptionRateLimit() {
  const accounts = new Map<string, number>();
  const clients = new Map<string, number>();
  let reset = 0;
  return (userId: string, request: IncomingMessage, now: number) => {
    // The loopback API is behind Caddy or Vite. Use the address supplied by the nearest proxy.
    const header = request.headers['x-forwarded-for'];
    const forwarded = typeof header === 'string' ? header.split(',').at(-1)?.trim() : undefined;
    const client = forwarded && isIP(forwarded) ? forwarded : request.socket.remoteAddress ?? '';
    if (now >= reset) {
      accounts.clear();
      clients.clear();
      reset = now + 60_000;
    }
    const accountCount = accounts.get(userId) ?? 0;
    const clientCount = clients.get(client) ?? 0;
    if (accountCount >= 8 || clientCount >= 24 || accounts.size >= 4096 || clients.size >= 4096) {
      return Math.ceil((reset - now) / 1000);
    }
    accounts.set(userId, accountCount + 1);
    clients.set(client, clientCount + 1);
    return 0;
  };
}

type SupporterAccounts = {
  status(userId: string): Promise<{ yuzu: boolean; showInThanks: boolean }>;
  setShowInThanks(userId: string, show: boolean): void;
  invalidate?(): void;
};

export function createAccountApi(database: DatabaseSync, instances: ReadonlyMap<string, Instance>,
  supporters?: SupporterAccounts, config = clerkConfiguration(),
  onPrivacyChange: (server: string) => void = () => {}) {
  const destinations = new Map<string, { url: URL; token: string }>();
  for (const { alias, webcraft } of instances.values()) {
    if (!webcraft?.accountLinks) continue;
    // Same WEBCRAFT_TOKEN as the instance's other internal routes
    const token = webcraftToken(webcraft.tokenEnv);
    if (token) destinations.set(alias, { url: new URL(redeemPath, webcraft.origin), token });
  }

  database.exec(`
    CREATE TABLE IF NOT EXISTS capycraft_accounts (
      clerk_user_id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS minecraft_link_attempts (
      clerk_user_id TEXT NOT NULL REFERENCES capycraft_accounts(clerk_user_id),
      server TEXT NOT NULL,
      code_digest TEXT NOT NULL,
      attempt_id TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (clerk_user_id, server, code_digest)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS minecraft_link_attempt_expiry ON minecraft_link_attempts (expires_at);
  `);
  migrateAccountLinks(database);
  const trusted = [...instances.values()].filter(({alias, webcraft}) =>
    destinations.has(alias) || webcraft?.accountRoster && webcraftToken(webcraft.tokenEnv)).map(({alias}) => alias);
  const matches = createAccountLinks(database, trusted);
  const configuredServers = [...instances.values()].map(({alias}) => alias);
  const instanceNames = Object.fromEntries([...instances.values()].flatMap(({ alias, name }) => name ? [[alias, name]] : []));
  const createAccount = database.prepare('INSERT INTO capycraft_accounts VALUES (?, ?) ON CONFLICT DO NOTHING');
  const listLinks = database.prepare('SELECT server, uuid, name FROM minecraft_account_links WHERE clerk_user_id = ? ORDER BY server, uuid');
  const profileLinks = database.prepare(`SELECT server, uuid, name FROM minecraft_public_identity_links WHERE clerk_user_id = ?
    ORDER BY attempt_id = '', server, uuid`);
  const findLinkedName = database.prepare('SELECT 1 FROM minecraft_public_identity_links WHERE name = ? COLLATE NOCASE LIMIT 1');
  const getLink = database.prepare('SELECT uuid, name, attempt_id FROM minecraft_account_links WHERE clerk_user_id = ? AND server = ? AND uuid = ?');
  const receiptLink = database.prepare('SELECT uuid, name FROM minecraft_account_links WHERE clerk_user_id = ? AND server = ? AND attempt_id = ?');
  const saveLink = database.prepare(`INSERT INTO minecraft_account_links VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(clerk_user_id, server, uuid) DO UPDATE SET name = excluded.name, attempt_id = excluded.attempt_id`);
  const ownsIdentity = database.prepare('SELECT 1 FROM minecraft_account_links WHERE clerk_user_id = ? AND uuid = ?');
  const otherOwner = database.prepare('SELECT 1 FROM minecraft_account_links WHERE uuid = ? AND clerk_user_id <> ? LIMIT 1');
  const cleanAttempts = database.prepare('DELETE FROM minecraft_link_attempts WHERE expires_at <= ?');
  const createAttempt = database.prepare('INSERT INTO minecraft_link_attempts VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING');
  const getAttempt = database.prepare('SELECT attempt_id FROM minecraft_link_attempts WHERE clerk_user_id = ? AND server = ? AND code_digest = ?');
  const rateLimit = redemptionRateLimit();
  cleanAttempts.run(Date.now());
  const privacy = createPlayerPrivacy(database);
  const getChoices = database.prepare('SELECT profile_uuid, showcase_uuid FROM minecraft_identity_choices WHERE clerk_user_id = ?');
  const setChoice = (column: 'profile_uuid' | 'showcase_uuid') => database.prepare(`
    INSERT INTO minecraft_identity_choices (clerk_user_id, ${column}) VALUES (?, ?)
    ON CONFLICT(clerk_user_id) DO UPDATE SET ${column} = excluded.${column}`);
  const setProfileChoice = setChoice('profile_uuid');
  const setShowcaseChoice = setChoice('showcase_uuid');
  const deleteLinks = database.prepare('DELETE FROM minecraft_account_links WHERE clerk_user_id = ? AND uuid = ? RETURNING server');
  const deletePending = database.prepare('DELETE FROM minecraft_instance_preferences WHERE clerk_user_id = ? AND uuid = ?');
  const deleteAttempts = database.prepare(`DELETE FROM minecraft_link_attempts AS attempt WHERE clerk_user_id = ?
    AND NOT EXISTS (SELECT 1 FROM minecraft_account_links l WHERE l.attempt_id = attempt.attempt_id)`);
  const eligible = (userId: string) => profileLinks.all(userId)
    .filter(({ name, uuid }) => typeof name === 'string' && minecraftUsernamePattern.test(name) && !otherOwner.get(uuid, userId));
  const chosenProfile = (userId: string) => {
    const uuid = getChoices.get(userId)?.profile_uuid;
    const rows = eligible(userId);
    return uuid ? rows.find(row => row.uuid === uuid) : rows[0];
  };
  const parseUuid = (value: unknown) => typeof value === 'string' && uuidPattern.test(value) ? value.toLowerCase() : undefined;
  const scopedIdentity = (userId: string, value: unknown, links: ReturnType<typeof listLinks.all>) => {
    if (value !== undefined) {
      const uuid = parseUuid(value);
      return uuid && ownsIdentity.get(userId, uuid) && !otherOwner.get(uuid, userId) ? uuid : undefined;
    }
    const owned = new Set(links.map(link => String(link.uuid)));
    const uuid = owned.size === 1 ? [...owned][0] : undefined;
    return uuid && !otherOwner.get(uuid, userId) ? uuid : undefined;
  };

  function syncLinks(notify = true) {
    const changed = matches.sync();
    if (changed.length) supporters?.invalidate?.();
    if (notify) for (const server of new Set(changed)) onPrivacyChange(server);
  }
  syncLinks(false);
  const legacyProfiles = database.prepare(`SELECT clerk_user_id FROM capycraft_account_preferences
    WHERE profile = 'minecraft' AND NOT EXISTS (
      SELECT 1 FROM minecraft_identity_choices c WHERE c.clerk_user_id = capycraft_account_preferences.clerk_user_id
        AND c.profile_uuid IS NOT NULL)`);
  for (const { clerk_user_id } of legacyProfiles.all()) {
    const userId = String(clerk_user_id);
    const selected = chosenProfile(userId);
    if (selected) setProfileChoice.run(userId, selected.uuid);
  }

  async function serveAccount(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    const send = (status: number, body: object) => response.writeHead(status).end(JSON.stringify(body));
    const fail = (status: number, error: string) => send(status, { error });
    const limited = (seconds: string) => {
      response.setHeader('Retry-After', seconds);
      return fail(429, 'rate_limited');
    };

    try {
      if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'PUT') {
        response.setHeader('Allow', 'GET, POST, PUT');
        return fail(405, 'method_not_allowed');
      }
      if (request.url?.includes('?')) return fail(400, 'invalid_request');
      if (!config) return fail(503, 'account_unavailable');
      const origin = request.headers.origin;
      if (request.method !== 'GET' && (!origin || !config.origins.includes(origin))) {
        return fail(403, 'origin_not_allowed');
      }
      const authorization = request.headers.authorization;
      if (!authorization || !/^Bearer [^\s,]+$/.test(authorization)) return fail(401, 'sign_in_required');
      const state = await config.clerk.authenticateRequest(new Request(config.origins[0], { headers: { authorization } }), {
        acceptsToken: 'session_token',
        authorizedParties: config.origins,
      });
      const auth = state.toAuth({ treatPendingAsSignedOut: true });
      if (!auth?.isAuthenticated || !auth.userId || !auth.sessionId || auth.actor || !auth.sessionClaims?.azp
        || !config.origins.includes(auth.sessionClaims.azp) || (origin && origin !== auth.sessionClaims.azp)) {
        return fail(401, 'sign_in_required');
      }

      const userId = auth.userId;
      const now = Date.now();
      if (request.method === 'GET') {
        createAccount.run(userId, now);
        const supporter = supporters ? await supporters.status(userId).catch(() => null) : null;
        const links = listLinks.all(userId).map(row => {
          const link = { server: String(row.server), uuid: String(row.uuid), name: String(row.name) };
          const hidden = privacy.getHidden(link.server, link.uuid);
            return hidden.length ? { ...link, hidden } : link;
        });
        const available = eligible(userId);
        const chosen = chosenProfile(userId);
        const choices = getChoices.get(userId);
        const preferences = privacy.preferences(userId);
        const identities: MinecraftIdentity[] = [...new Set(links.map(link => link.uuid))].map(uuid => {
          const eligibleLinks = available.filter(row => row.uuid === uuid);
          const canonical = eligibleLinks[0];
          const linked = new Set(links.filter(link => link.uuid === uuid).map(link => link.server));
          const recognized = new Set(eligibleLinks.map(row => row.server));
          return {
            uuid, name: String(canonical?.name ?? links.find(link => link.uuid === uuid)?.name ?? ''),
            displayEligible: !!canonical, globalPrivacy: preferences.globalPrivacy,
            instances: configuredServers.map(server => ({
              server, recognized: recognized.has(server), hidden: privacy.forInstance(userId, uuid, server, linked.has(server)),
            })),
          };
        });
        return send(200, { servers: [...destinations.keys()].sort(), instances: configuredServers, links, identities,
          instanceNames: Object.keys(instanceNames).length ? instanceNames : undefined,
          ...supporter, ...preferences, minecraftName: chosen?.name,
          profileUuid: preferences.profile === 'minecraft' ? chosen?.uuid : undefined,
          showcaseUuid: choices?.showcase_uuid ?? undefined,
        });
      }
      if (request.method === 'POST') {
        const delay = rateLimit(userId, request, now);
        if (delay) return limited(String(delay));
      }
      const body = await readJsonBody(request);
      if (request.method === 'PUT') {
        if (body && typeof body === 'object' && 'profile' in body && Object.keys(body).every(key => key === 'profile' || key === 'uuid')) {
          if (body.profile !== 'clerk' && body.profile !== 'minecraft') return fail(400, 'invalid_request');
          const rows = eligible(userId);
          const selected = 'uuid' in body ? rows.find(row => row.uuid === parseUuid(body.uuid)) : rows[0];
          if (body.profile === 'minecraft' && !selected) return fail(404, 'player_not_found');
          createAccount.run(userId, now);
          privacy.setProfile(userId, body.profile);
          setProfileChoice.run(userId, body.profile === 'minecraft' ? selected!.uuid : null);
          supporters?.invalidate?.();
          return send(200, { profile: body.profile, minecraftName: selected?.name,
            profileUuid: body.profile === 'minecraft' ? selected?.uuid : undefined });
        }
        if (body && typeof body === 'object' && 'showcaseUuid' in body && Object.keys(body).length === 1) {
          const uuid = parseUuid(body.showcaseUuid);
          if (body.showcaseUuid !== null && !eligible(userId).some(row => row.uuid === uuid)) return fail(404, 'player_not_found');
          createAccount.run(userId, now);
          setShowcaseChoice.run(userId, uuid ?? null);
          supporters?.invalidate?.();
          return send(200, { showcaseUuid: uuid ?? null });
        }
        if (body && typeof body === 'object' && 'globalPrivacy' in body && Object.keys(body).every(key => key === 'globalPrivacy' || key === 'uuid')) {
          const global = body.globalPrivacy;
          if (!global || typeof global !== 'object' || !Object.keys(global).length
            || Object.keys(global).some(key => key !== 'enabled' && key !== 'hidden')
            || ('enabled' in global && typeof global.enabled !== 'boolean')) return fail(400, 'invalid_request');
          const links = listLinks.all(userId);
          if ('uuid' in body ? !scopedIdentity(userId, body.uuid, links)
            : !links.some(link => !otherOwner.get(link.uuid, userId))) return fail(404, 'player_not_found');
          const recognized = new Set(links.map(link => String(link.server)));
          const saved = privacy.preferences(userId).globalPrivacy;
          const enabled = 'enabled' in global ? global.enabled === true : saved.enabled;
          // On first activation, start with every restriction the player already selected.
          const defaults = enabled && !privacy.hasGlobalSettings(userId) ? privacy.instanceRestrictions(userId) : saved.hidden;
          const hidden = 'hidden' in global ? readPrivacyFields(global.hidden) : defaults;
          if (!hidden) return fail(400, 'invalid_request');
          privacy.setGlobal(userId, enabled, hidden);
          for (const server of recognized) onPrivacyChange(server);
          return send(200, { globalPrivacy: { enabled, hidden } });
        }
        if (!body || typeof body !== 'object' || !('server' in body) || !isServerAlias(body.server)) {
          return fail(400, 'invalid_request');
        }
        const { server } = body;
        const hidden = 'hidden' in body ? readPrivacyFields(body.hidden) : undefined;
        if (!hidden) return fail(400, 'invalid_request');
        const uuid = scopedIdentity(userId, 'uuid' in body ? body.uuid : undefined, listLinks.all(userId));
        if (!uuid || !instances.has(server)) return fail(404, 'player_not_found');
        privacy.setInstance(userId, uuid, server, hidden);
        onPrivacyChange(server);
        return send(200, { server, hidden });
      }
      if (body && typeof body === 'object' && 'unlink' in body && Object.keys(body).length === 1) {
        const uuid = parseUuid(body.unlink);
        if (!uuid) return fail(400, 'invalid_request');
        database.exec('BEGIN IMMEDIATE');
        let removed;
        try {
          removed = deleteLinks.all(userId, uuid);
          if (removed.length) {
            deletePending.run(userId, uuid);
            // Invalidate pending verifications apart from receipts belonging to remaining identities.
            deleteAttempts.run(userId);
            const choices = getChoices.get(userId);
            if (choices?.profile_uuid === uuid || (!choices?.profile_uuid && !chosenProfile(userId))) {
              setProfileChoice.run(userId, null);
              privacy.setProfile(userId, 'clerk');
            }
            if (choices?.showcase_uuid === uuid) setShowcaseChoice.run(userId, null);
          }
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
        if (!removed.length) return fail(404, 'player_not_found');
        syncLinks();
        supporters?.invalidate?.();
        for (const { server } of removed) onPrivacyChange(String(server));
        return send(200, { unlinked: uuid });
      }
      const showInThanks = readThanksPreference(body);
      if (showInThanks !== null) {
        if (!supporters) return fail(404, 'not_found');
        createAccount.run(userId, now);
        supporters.setShowInThanks(userId, showInThanks);
        return send(200, await supporters.status(userId));
      }
      const submission = readCodeSubmission(body);
      if (!submission) return fail(400, 'invalid_request');
      const { server, code } = submission;
      const destination = destinations.get(server);
      if (!destination) return fail(404, 'server_unavailable');

      createAccount.run(userId, now);
      cleanAttempts.run(Date.now());
      const digest = createHmac('sha256', destination.token).update(code).digest('hex');
      const previousAttempt = getAttempt.get(userId, server, digest)?.attempt_id;
      const existing = typeof previousAttempt === 'string' ? receiptLink.get(userId, server, previousAttempt) : undefined;
      if (existing) return send(200, { server, uuid: existing.uuid, name: existing.name });

      // Save the operation before contacting WebCraft so a restart can replay the same attempt.
      createAttempt.run(userId, server, digest, randomUUID(), Date.now() + attemptLifetime);
      const attemptId = getAttempt.get(userId, server, digest)?.attempt_id;
      if (typeof attemptId !== 'string') return fail(503, 'account_unavailable');
      let linked: MinecraftLink;
      try {
        const upstream = await fetch(destination.url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${destination.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, attemptId }),
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
        if (upstream.status === 429) {
          const retry = upstream.headers.get('Retry-After');
          void upstream.body?.cancel().catch(() => {});
          return limited(retry && /^\d{1,6}$/.test(retry) ? retry : '60');
        }
        if (upstream.status === 404) {
          const result = await upstream.json();
          if (result?.error === 'invalid_code') return fail(404, 'invalid_code');
          return fail(503, 'account_unavailable');
        }
        if (upstream.status !== 200) {
          void upstream.body?.cancel().catch(() => {});
          return fail(503, upstream.status >= 500 ? 'webcraft_unavailable' : 'account_unavailable');
        }
        const result = await upstream.json();
        if (typeof result?.uuid !== 'string' || !uuidPattern.test(result.uuid) || typeof result.name !== 'string') {
          return fail(503, 'account_unavailable');
        }
        const uuid = result.uuid.toLowerCase();
        const name = matches.canonicalName(server, uuid, result.name);
        if (!name) return fail(503, 'account_unavailable');
        linked = { server, uuid, name };
      } catch {
        return fail(503, 'webcraft_unavailable');
      }
      // Check and save under a write transaction so separate API workers cannot claim the
      // same authenticated Minecraft identity for different Capycraft accounts.
      database.exec('BEGIN IMMEDIATE');
      let stored;
      try {
        if (getAttempt.get(userId, server, digest)?.attempt_id === attemptId && !otherOwner.get(linked.uuid, userId)) {
          saveLink.run(userId, server, linked.uuid, linked.name, attemptId);
          stored = getLink.get(userId, server, linked.uuid);
        }
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
      if (stored?.uuid === linked.uuid) {
        syncLinks();
        supporters?.invalidate?.();
        onPrivacyChange(server);
        const name = getLink.get(userId, server, linked.uuid)?.name ?? stored.name;
        return send(200, { ...linked, name });
      }
      return fail(409, 'minecraft_account_in_use');
    } catch {
      // Upstream errors can contain request details. Return a generic failure without logging them.
      return fail(503, 'account_unavailable');
    } finally {
      request.resume();
    }
  }
  return Object.assign(serveAccount, { privacy, syncLinks, knowsSkin: (name: string) => !!findLinkedName.get(name) });
}
