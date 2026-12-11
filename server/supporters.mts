import { readFile } from 'node:fs/promises';
import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { ClerkClient } from '@clerk/backend';
import { supporterAvatarPath, supportersPath, type SupporterProfile, type SupportersFeed } from '../src/supporters.mts';
import { clerkProfileName, minecraftUsernamePattern } from '../src/auth/account.mts';

export { supportersPath };

/**
 * Yuzu Club: the Discord thank-you role for people who donated toward server costs.
 *
 * Capybot gives the role and writes the members' Discord IDs to a shared file
 * (CAPYCRAFT_YUZU_FILE, default /var/lib/capy-shared/yuzu-club.json):
 *   { "updatedAt": "...", "source": "members" | "grants", "discordIds": ["123...", ...] }
 * The site matches those IDs to Capycraft accounts through the Discord account connected in Clerk.
 * Only Discord IDs travel between the services; the bot token stays with Capybot.
 */
type ClerkAccount = { userId: string; discordId: string; name: string; avatar?: string };
export type SupporterStatus = { yuzu: boolean; showInThanks: boolean };

const discordIdPattern = /^\d{17,20}$/;
const yuzuTtl = 30_000;
const clerkTtl = 5 * 60_000;
const feedTtl = 60_000;
const avatarHosts = new Set(['img.clerk.com', 'images.clerk.dev', 'cdn.discordapp.com', 'media.discordapp.net']);
const avatarMedia = /^image\/(?:png|jpeg|webp|gif|avif)$/i;
const avatarLimit = 1024 * 1024;

function avatarSource(value?: string) {
  if (!value || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol === 'https:' && avatarHosts.has(url.hostname) && !url.username && !url.password && !url.port) return url.href;
}

async function serveAvatar(source: string | undefined, request: IncomingMessage, response: ServerResponse) {
  if (!source) return response.writeHead(404, { 'Cache-Control': 'no-store' }).end();
  try {
    const image = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(4000) });
    const type = image.headers.get('Content-Type');
    if (!image.ok || !type || !avatarMedia.test(type) || !image.body
      || Number(image.headers.get('Content-Length')) > avatarLimit) {
      await image.body?.cancel();
      return response.writeHead(502, { 'Cache-Control': 'no-store' }).end();
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const reader = image.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > avatarLimit) {
        await reader.cancel();
        return response.writeHead(502, { 'Cache-Control': 'no-store' }).end();
      }
      chunks.push(Buffer.from(value));
    }
    return response.writeHead(200, {
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Length': size,
    }).end(request.method === 'HEAD' ? undefined : Buffer.concat(chunks, size));
  } catch {
    return response.writeHead(502, { 'Cache-Control': 'no-store' }).end();
  }
}

export function parseYuzuFile(text: string): Set<string> {
  const value: unknown = JSON.parse(text);
  const ids = value && typeof value === 'object' && 'discordIds' in value && Array.isArray(value.discordIds)
    ? value.discordIds : [];
  return new Set(ids.filter((id: unknown): id is string => typeof id === 'string' && discordIdPattern.test(id)));
}

/** Display name for the thank-you list: the same order the header uses, trimmed to plain text. */
export const displayName = clerkProfileName;

export function createSupporters(database: DatabaseSync, clerk: ClerkClient | null,
  file = process.env.CAPYCRAFT_YUZU_FILE?.trim() || '/var/lib/capy-shared/yuzu-club.json') {
  database.exec(`
    CREATE TABLE IF NOT EXISTS supporter_preferences (
      clerk_user_id TEXT PRIMARY KEY,
      show_in_thanks INTEGER NOT NULL
    ) STRICT;
  `);
  const getPreference = database.prepare('SELECT show_in_thanks FROM supporter_preferences WHERE clerk_user_id = ?');
  const setPreference = database.prepare(`INSERT INTO supporter_preferences VALUES (?, ?)
    ON CONFLICT (clerk_user_id) DO UPDATE SET show_in_thanks = excluded.show_in_thanks`);
  // Prepared on first use: the account API creates minecraft_account_links after this module starts
  let listLinks: ReturnType<DatabaseSync['prepare']> | undefined;

  let yuzu: { at: number; ids: Set<string> } | undefined;
  let accounts: { at: number; list: ClerkAccount[] } | undefined;
  const avatarSecret = randomBytes(32);
  let feed: { at: number; body: string; avatars: Map<string, string> } | undefined;
  let pending: ReturnType<typeof buildFeed> | undefined;

  async function yuzuIds(): Promise<Set<string>> {
    if (yuzu && Date.now() - yuzu.at < yuzuTtl) return yuzu.ids;
    try {
      yuzu = { at: Date.now(), ids: parseYuzuFile(await readFile(file, 'utf8')) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[supporters] cannot read', file);
      yuzu = { at: Date.now(), ids: yuzu?.ids ?? new Set() };
    }
    return yuzu.ids;
  }

  async function clerkAccounts(force = false): Promise<ClerkAccount[]> {
    if (!clerk) return [];
    if (!force && accounts && Date.now() - accounts.at < clerkTtl) return accounts.list;
    try {
      const list: ClerkAccount[] = [];
      for (let offset = 0; offset < 10_000; offset += 500) {
        const page = await clerk.users.getUserList({ limit: 500, offset });
        for (const user of page.data) {
          const discord = user.externalAccounts.find(account => account.provider.replace(/^oauth_/, '') === 'discord');
          if (!discord || !discordIdPattern.test(discord.providerUserId)) continue;
          const name = displayName(user.fullName || user.username || discord.username);
          const image = user.hasImage ? user.imageUrl : discord.imageUrl;
          const avatar = avatarSource(image);
          list.push({ userId: user.id, discordId: discord.providerUserId, name, avatar });
        }
        if (page.data.length < 500) break;
      }
      accounts = { at: Date.now(), list };
    } catch {
      // Keep the last good list; Clerk errors can contain request details, so they aren't logged
      accounts = { at: Date.now() - clerkTtl + 30_000, list: accounts?.list ?? [] };
    }
    return accounts.list;
  }

  async function status(userId: string): Promise<SupporterStatus> {
    const ids = await yuzuIds();
    let account = (await clerkAccounts()).find(a => a.userId === userId);
    // A user who just connected Discord may not be in the cached list yet
    if (!account) account = (await clerkAccounts(true)).find(a => a.userId === userId);
    const showInThanks = getPreference.get(userId)?.show_in_thanks === 1;
    return { yuzu: !!account && ids.has(account.discordId), showInThanks };
  }

  function setShowInThanks(userId: string, show: boolean) {
    setPreference.run(userId, show ? 1 : 0);
    invalidate();
  }

  let generation = 0;
  function invalidate() {
    generation++;
    feed = undefined;
  }

  async function buildFeed() {
    const ids = await yuzuIds();
    const members = (await clerkAccounts()).filter(a => ids.has(a.discordId));
    const memberIds = new Set(members.map(a => a.userId));
    const players: Record<string, string[]> = Object.create(null);
    const linksByUser = new Map<string, { name: string; uuid: string }[]>();
    listLinks ??= database.prepare("SELECT clerk_user_id, server, uuid, name FROM minecraft_public_identity_links ORDER BY attempt_id = '', server");
    for (const link of listLinks.all() as { clerk_user_id: string; server: string; name: string; uuid: string }[]) {
      if (!memberIds.has(link.clerk_user_id) || !minecraftUsernamePattern.test(link.name)) continue;
      (players[link.server] ??= []).push(link.name.toLowerCase());
      const links = linksByUser.get(link.clerk_user_id) ?? [];
      links.push(link);
      linksByUser.set(link.clerk_user_id, links);
    }
    for (const names of Object.values(players)) names.sort();
    const profiles: SupporterProfile[] = [];
    const showcase = new Set<string>();
    const avatars = new Map<string, string>();
    const getIdentity = database.prepare(`SELECT p.profile, c.profile_uuid, c.showcase_uuid
      FROM capycraft_accounts a LEFT JOIN capycraft_account_preferences p USING (clerk_user_id)
      LEFT JOIN minecraft_identity_choices c USING (clerk_user_id) WHERE a.clerk_user_id = ?`);
    for (const member of members) {
      if (getPreference.get(member.userId)?.show_in_thanks !== 1) continue;
      const links = linksByUser.get(member.userId) ?? [];
      const identity = getIdentity.get(member.userId);
      const minecraft = (identity?.profile_uuid ? links.find(link => link.uuid === identity.profile_uuid) : links[0])?.name;
      const character = (links.find(link => link.uuid === identity?.showcase_uuid) ?? links[0])?.name;
      if (character) showcase.add(character.toLowerCase());
      if (minecraft && identity?.profile === 'minecraft') {
        profiles.push({ name: minecraft, identity: 'minecraft' });
      } else if (member.name) {
        const key = createHmac('sha256', avatarSecret).update(member.userId).digest('hex');
        const avatar = member.avatar ? `${supportersPath}?avatar=${key}` : undefined;
        if (avatar && member.avatar) avatars.set(avatar, member.avatar);
        profiles.push({ name: member.name, identity: 'clerk', avatar });
      }
    }
    profiles.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    const value: SupportersFeed = { thanks: [...new Set(profiles.map(profile => profile.name))], players, profiles, showcase: [...showcase] };
    return { at: Date.now(), body: JSON.stringify(value), avatars };
  }

  async function serve(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=60');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end(JSON.stringify({ error: 'method_not_allowed' }));
      return;
    }
    try {
      while (!feed || Date.now() - feed.at > feedTtl) {
        const revision = generation;
        pending ??= buildFeed().finally(() => { pending = undefined; });
        const result = await pending;
        if (generation === revision) feed = result;
      }
      if (request.url && supporterAvatarPath.test(request.url)) {
        return await serveAvatar(feed.avatars.get(request.url), request, response);
      }
      response.writeHead(200).end(request.method === 'HEAD' ? undefined : feed.body);
    } catch {
      response.writeHead(503).end(JSON.stringify({ error: 'supporters_unavailable' }));
    }
  }

  return { serve, status, setShowInThanks, invalidate };
}
