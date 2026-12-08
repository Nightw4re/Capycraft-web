import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { ClerkClient } from '@clerk/backend';
import { supportersPath, type SupportersFeed } from '../src/supporters.mts';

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
type ClerkAccount = { userId: string; discordId: string; name: string };
export type SupporterStatus = { yuzu: boolean; showInThanks: boolean };

const discordIdPattern = /^\d{17,20}$/;
const yuzuTtl = 30_000;
const clerkTtl = 5 * 60_000;
const feedTtl = 60_000;

export function parseYuzuFile(text: string): Set<string> {
  const value: unknown = JSON.parse(text);
  const ids = value && typeof value === 'object' && 'discordIds' in value && Array.isArray(value.discordIds)
    ? value.discordIds : [];
  return new Set(ids.filter((id: unknown): id is string => typeof id === 'string' && discordIdPattern.test(id)));
}

/** Display name for the thank-you list: the same order the header uses, trimmed to plain text. */
export function displayName(name: string | null | undefined): string {
  return (name ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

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
  let feed: { at: number; body: string } | undefined;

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
          list.push({ userId: user.id, discordId: discord.providerUserId, name });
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
    feed = undefined;
  }

  async function buildFeed(): Promise<SupportersFeed> {
    const ids = await yuzuIds();
    const members = (await clerkAccounts()).filter(a => ids.has(a.discordId));
    const memberIds = new Set(members.map(a => a.userId));
    const thanks = members
      .filter(a => a.name && getPreference.get(a.userId)?.show_in_thanks === 1)
      .map(a => a.name)
      .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    const players: Record<string, string[]> = {};
    listLinks ??= database.prepare('SELECT clerk_user_id, server, name FROM minecraft_account_links');
    for (const link of listLinks.all() as { clerk_user_id: string; server: string; name: string }[]) {
      if (!memberIds.has(link.clerk_user_id)) continue;
      (players[link.server] ??= []).push(link.name.toLowerCase());
    }
    for (const names of Object.values(players)) names.sort();
    return { thanks: [...new Set(thanks)], players };
  }

  async function serve(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=60');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end(JSON.stringify({ error: 'method_not_allowed' }));
      return;
    }
    try {
      if (!feed || Date.now() - feed.at > feedTtl) feed = { at: Date.now(), body: JSON.stringify(await buildFeed()) };
      response.writeHead(200).end(request.method === 'HEAD' ? undefined : feed.body);
    } catch {
      response.writeHead(503).end(JSON.stringify({ error: 'supporters_unavailable' }));
    }
  }

  return { serve, status, setShowInThanks };
}
