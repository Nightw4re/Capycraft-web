import { existsSync, readFileSync, readdirSync, type Dirent } from 'node:fs';
import { isIP } from 'node:net';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { catalogSubdirectory, defaultAlias, defaultTabs, isServerAlias, isServerPage, type ServerPage } from '../src/minecraftServers.mjs';

export type Exposure = 'public' | 'internal';

export type Instance = {
  alias: string;
  name?: string;
  order?: number;
  tabs: readonly ServerPage[];
  inbox?: string;
  catalog?: string;
  /** Server List Ping source for a server without WebCraft. */
  ping?: { host: string; port: number; name: string; address: string; icon?: string };
  /** Progress snapshot written by scripts/export-ftb-progress.py; enables leaderboards without WebCraft. */
  progressSnapshot?: string;
  webcraft?: {
    origin: string;
    /** Environment variable holding this instance's WEBCRAFT_TOKEN (one token per instance) */
    tokenEnv?: string;
    /** Redeem account-link codes on this instance with its tokenEnv token */
    accountLinks?: boolean;
    info: Exposure;
    status: Exposure;
    directoryTransport: 'http' | 'websocket';
    onlinePlayersTransport?: 'http' | 'websocket';
    playerHistory: boolean;
    playerRoster?: boolean;
    achievements?: boolean;
    quests?: boolean;
    ponder?: boolean;
  };
};

export function instanceDirectory(path?: string, root = process.cwd()) {
  const directory = resolve(root, path?.trim() || 'data/instances');
  for (const publicFolder of ['public', 'dist']) {
    const fromPublic = relative(resolve(root, publicFolder), directory);
    if (!isAbsolute(fromPublic) && fromPublic !== '..' && !fromPublic.startsWith(`..${sep}`)) {
      throw new Error('CAPYCRAFT_INSTANCE_DIR must be outside public and dist.');
    }
  }
  return directory;
}

export function loadInstances(directory: string): ReadonlyMap<string, Instance> {
  const instances = new Map<string, Instance>();
  let folders: Dirent[];
  try {
    folders = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    folders = [];
  }

  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const instancePath = join(directory, folder.name);
    const configPath = join(instancePath, 'server.json');
    let raw: string;
    try {
      raw = readFileSync(configPath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    try {
      const config: unknown = JSON.parse(raw);
      const instance = parseInstance(folder.name, config, instancePath);
      if (instances.has(instance.alias)) throw new Error(`Duplicate server alias ${instance.alias}.`);
      instances.set(instance.alias, instance);
    } catch (cause) {
      throw new Error(`Invalid server configuration at ${configPath}.`, { cause });
    }
  }

  // Existing installations can still use the default catalog before configuring a WebCraft listener.
  if (!instances.size) instances.set(defaultAlias, { alias: defaultAlias, tabs: defaultTabs });
  return instances;
}

export function itemCatalogDirectory(instance: Instance, legacyDirectory: string) {
  const legacy = resolve(legacyDirectory, catalogSubdirectory(instance.alias));
  if (!instance.catalog || existsSync(join(legacy, 'catalog.json'))) return legacy;
  return instance.catalog;
}

export function itemCatalogDirectories(instances: ReadonlyMap<string, Instance>, legacyDirectory: string) {
  return new Map(Array.from(instances, ([alias, instance]) => [alias, itemCatalogDirectory(instance, legacyDirectory)]));
}

function parsePingInstance(folder: string, value: object, directory: string): Instance {
  const config = value as Record<string, unknown>;
  const allowed = ['alias', 'source', 'ping', 'name', 'joinAddress', 'icon', 'tabs', 'order', 'progressSnapshot'];
  const unsupported = Object.keys(config).find(key => !allowed.includes(key));
  if (unsupported) throw new Error(`${unsupported} is not available with the ping source.`);
  const alias = config.alias ?? folder;
  if (!isServerAlias(alias)) throw new Error('Use lowercase letters, digits, and hyphens in the server alias.');
  const { host, port } = (config.ping ?? {}) as Record<string, unknown>;
  if (typeof host !== 'string' || host.length > 253 || (!isIP(host) && !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(host))
    || typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('ping must contain a host name or IP address and a port.');
  }
  const { name, joinAddress: address, icon: iconFile, tabs = [] } = config;
  if (typeof name !== 'string' || !name.trim() || name.length > 160
    || typeof address !== 'string' || !/^\S{1,255}$/.test(address)) {
    throw new Error('Set name and joinAddress to the public server name and Minecraft address.');
  }
  if (!Array.isArray(tabs) || tabs.length) throw new Error('A ping source has no tabs.');
  const { order, progressSnapshot } = config;
  if (order !== undefined && (typeof order !== 'number' || !Number.isSafeInteger(order) || order < 0)) {
    throw new Error('order must be a non-negative integer.');
  }
  if (progressSnapshot !== undefined && (typeof progressSnapshot !== 'string' || !isAbsolute(progressSnapshot)
    || !progressSnapshot.endsWith('.json'))) {
    throw new Error('progressSnapshot must be the absolute path of a .json progress snapshot.');
  }
  let icon: string | undefined;
  if (iconFile !== undefined) {
    if (typeof iconFile !== 'string' || !/^[a-z0-9_-]+\.png$/i.test(iconFile)) {
      throw new Error('icon must name a PNG file beside server.json.');
    }
    const png = readFileSync(join(directory, iconFile));
    icon = `data:image/png;base64,${png.toString('base64')}`;
    if (png.toString('latin1', 0, 8) !== '\x89PNG\r\n\x1a\n' || icon.length > 96_000) {
      throw new Error('icon must be a PNG of at most 96,000 characters as a data URL.');
    }
  }
  return { alias, name: name.trim(), ...(order !== undefined && { order }), tabs: [], catalog: join(directory, 'catalog'),
    ping: { host, port, name: name.trim(), address, icon }, ...(progressSnapshot !== undefined && { progressSnapshot }) };
}

function parseInstance(folder: string, value: unknown, directory: string): Instance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('An instance configuration must be a JSON object.');
  }
  if ('source' in value && value.source === 'ping') {
    return parsePingInstance(folder, value, directory);
  }
  const alias = 'alias' in value ? value.alias : folder;
  if (!isServerAlias(alias)) throw new Error('Use lowercase letters, digits, and hyphens in the server alias.');
  const name = 'name' in value ? value.name : undefined;
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 160)) {
    throw new Error('name must be a non-empty label of up to 160 characters.');
  }
  const order = 'order' in value ? value.order : undefined;
  if (order !== undefined && (typeof order !== 'number' || !Number.isSafeInteger(order) || order < 0)) {
    throw new Error('order must be a non-negative integer.');
  }
  const storage = { alias, name: name?.trim(), order, inbox: join(directory, 'imports'), catalog: join(directory, 'catalog') };
  if (!('webcraftUrl' in value)) {
    if (!name || Object.keys(value).some(key => !['alias', 'name', 'order', 'tabs'].includes(key))) {
      throw new Error('Set webcraftUrl for live settings, or name the catalog-only instance.');
    }
    const tabs = 'tabs' in value ? value.tabs : ['items'];
    if (!Array.isArray(tabs) || tabs.length > 1 || tabs.some(tab => tab !== 'items')) {
      throw new Error('An instance without webcraftUrl can only enable the Items tab.');
    }
    return { ...storage, tabs };
  }
  if (typeof value.webcraftUrl !== 'string') throw new Error('Set webcraftUrl to the WebCraft HTTP origin.');
  const url = new URL(value.webcraftUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('webcraftUrl must be an HTTP or HTTPS origin without credentials or a path.');
  }
  const tokenEnv = 'tokenEnv' in value ? value.tokenEnv : undefined;
  if (tokenEnv !== undefined && (typeof tokenEnv !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(tokenEnv))) {
    throw new Error('tokenEnv must name an environment variable.');
  }
  // WebCraft 1.0.0-beta.1 authenticates every internal route, account linking included, with the
  // instance's single WEBCRAFT_TOKEN. The former separate account-link token is no longer read.
  if ('accountLinkTokenEnv' in value) {
    console.warn(`${folder}: accountLinkTokenEnv is no longer used; account linking uses tokenEnv. Replace it with "accountLinks": true.`);
  }
  const accountLinks = 'accountLinks' in value ? value.accountLinks : 'accountLinkTokenEnv' in value;
  if (typeof accountLinks !== 'boolean') throw new Error('accountLinks must be true or false.');
  if (accountLinks && (!tokenEnv || !['127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Account linking requires tokenEnv and a loopback WebCraft origin.');
  }
  const info = 'infoExposure' in value ? value.infoExposure : 'public';
  const status = 'statusExposure' in value ? value.statusExposure : tokenEnv ? 'internal' : 'public';
  if ((info !== 'public' && info !== 'internal') || (status !== 'public' && status !== 'internal')) {
    throw new Error('Feed exposure must be public or internal.');
  }
  const playerHistory = 'playerHistory' in value ? value.playerHistory : false;
  const playerRoster = 'playerRoster' in value ? value.playerRoster : false;
  const achievements = 'achievements' in value ? value.achievements : false;
  const quests = 'quests' in value ? value.quests : false;
  const ponder = 'ponder' in value ? value.ponder : false;
  const onlinePlayersTransport = 'onlinePlayersTransport' in value ? value.onlinePlayersTransport : undefined;
  if (onlinePlayersTransport !== undefined && onlinePlayersTransport !== 'http' && onlinePlayersTransport !== 'websocket') {
    throw new Error('onlinePlayersTransport must be http or websocket.');
  }
  if (typeof playerHistory !== 'boolean' || typeof playerRoster !== 'boolean'
    || typeof achievements !== 'boolean' || typeof quests !== 'boolean' || typeof ponder !== 'boolean') {
    throw new Error('Player history, player roster, achievements, quests and Ponder settings must be boolean.');
  }
  if (!tokenEnv && (info === 'internal' || status === 'internal' || playerHistory || playerRoster || achievements || quests || onlinePlayersTransport)) {
    throw new Error('Internal feeds require tokenEnv.');
  }
  const directoryTransport = 'directoryTransport' in value ? value.directoryTransport : 'http';
  if (directoryTransport !== 'http' && directoryTransport !== 'websocket') {
    throw new Error('directoryTransport must be http or websocket.');
  }
  const tabs = 'tabs' in value ? value.tabs : defaultTabs;
  if (!Array.isArray(tabs) || !tabs.every(isServerPage) || new Set(tabs).size !== tabs.length
    || (tabs.includes('achievements') && !achievements) || (tabs.includes('quests') && !quests)
    || (tabs.includes('ponder') && !ponder)) {
    throw new Error('tabs must list enabled items, players, achievements, quests or Ponder at most once each.');
  }
  return {
    ...storage, tabs,
    webcraft: { origin: url.origin, tokenEnv, accountLinks, info, status, directoryTransport, onlinePlayersTransport,
      playerHistory, playerRoster, achievements, quests, ponder },
  };
}

/** WEBCRAFT_TOKEN format: 43 to 128 URL-safe characters. */
export const webcraftTokenPattern = /^[A-Za-z0-9_-]{43,128}$/;

/**
 * Startup check of every instance's token, by variable name only (values are never logged).
 * Returns the problems so callers and tests can inspect them.
 */
export function checkWebcraftTokens(instances: ReadonlyMap<string, Instance>, env: NodeJS.ProcessEnv = process.env) {
  const problems: string[] = [];
  const owners = new Map<string, string>();
  for (const { alias, webcraft } of instances.values()) {
    if (!webcraft?.tokenEnv) continue;
    const value = env[webcraft.tokenEnv];
    if (!value) problems.push(`${alias}: ${webcraft.tokenEnv} is not set.`);
    else if (!webcraftTokenPattern.test(value)) problems.push(`${alias}: ${webcraft.tokenEnv} must be 43 to 128 URL-safe characters (A-Z, a-z, 0-9, - and _).`);
    else if (owners.has(value)) problems.push(`${alias}: ${webcraft.tokenEnv} has the same value as ${owners.get(value)}; give each instance its own token.`);
    else owners.set(value, alias);
  }
  for (const problem of problems) console.warn(`WebCraft token: ${problem}`);
  return problems;
}

export function webcraftToken(variable: string | undefined) {
  const token = variable && process.env[variable];
  if (!token || !webcraftTokenPattern.test(token)) return undefined;
  return token;
}
