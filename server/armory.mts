import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { armorGeometryLimit, armorTextureHash, armorTextureLimit, armorTextures, readArmorDesign } from '../src/equipment/armory.mts';
import { isServerAlias } from '../src/minecraftServers.mjs';
import {
  type ArmoryManifestLimit, armoryManifestLimitVariable, formatManifestSize, readArmoryManifestLimit,
} from './armoryManifestLimit.mts';
import { type Instance, webcraftToken } from './instances.mts';

const modulePath = '/api/v1/modules/webcraft_designs/armor/';
const revisionId = /^[a-f0-9]{64}$/;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
type ReadAsset = (view: 'data' | 'geometry' | 'texture', hash?: string) => Promise<Buffer | undefined>;
type Limits = Record<'data' | 'geometry' | 'texture', number>;
/** Called when an armor manifest is larger than the limit; size is undefined when only a lower bound is known */
type OversizedManifest = (size: number | undefined) => void;

function diskReader(root: string | URL, limits: Limits, oversized: OversizedManifest): ReadAsset {
  return async (view, hash) => {
    const name = view === 'data' ? 'armor.json' : view === 'geometry' ? 'armor_geometry.json' : `textures/${hash}.png`;
    const file = typeof root === 'string' ? resolve(root, name) : new URL(name, root);
    const maxBytes = limits[view];
    const { size } = await stat(file);
    if (size > maxBytes) {
      if (view === 'data') oversized(size);
      return;
    }
    const bytes = await readFile(file);
    if (bytes.length <= maxBytes) return bytes;
  };
}

function remoteReader(origin: string, token: string | undefined, fetchAsset: typeof fetch, limits: Limits,
  oversized: OversizedManifest): ReadAsset {
  return async (view, hash) => {
    const maxBytes = limits[view];
    const url = new URL(modulePath + view, origin);
    if (hash) url.searchParams.set('hash', hash);
    // WebCraft 1.0 treats WEBCRAFT_TOKEN as a connection token, so a token-protected instance also needs it here.
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    const result = await fetchAsset(url, { headers, signal: AbortSignal.timeout(3500), redirect: 'error' });
    const declared = Number(result.headers.get('content-length'));
    if (!result.ok || !result.body || declared > maxBytes) {
      if (result.ok && declared > maxBytes && view === 'data') oversized(declared);
      await result.body?.cancel();
      return;
    }
    const reader = result.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks, length);
        length += value.length;
        if (length > maxBytes) {
          if (view === 'data') oversized(undefined);
          return;
        }
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  };
}

async function publishedDesign(directory: string, limits: Limits, oversized: OversizedManifest) {
  try {
    const { state, revision } = JSON.parse(await readFile(resolve(directory, 'catalog.json'), 'utf8'));
    if (state === 'ready' && typeof revision === 'string' && revisionId.test(revision)) {
      return diskReader(resolve(directory, 'revisions', revision, 'armory'), limits, oversized);
    }
  } catch {
    // Older and live-only instances can lack an active catalog.
  }
}

export type ArmoryOptions = {
  manifestLimit?: ArmoryManifestLimit;
  log?: Pick<Console, 'info' | 'warn'>;
};

export function createArmory(instances: ReadonlyMap<string, Instance>, catalogs: ReadonlyMap<string, string>,
  localEquipmentOrigin?: string, fetchAsset = fetch, { manifestLimit = readArmoryManifestLimit(), log = console }: ArmoryOptions = {}) {
  const limits: Limits = { data: manifestLimit.bytes, geometry: armorGeometryLimit, texture: armorTextureLimit };
  const limitText = `${manifestLimit.mib} MiB`;
  // Repeated requests reload the same design; log a size or rejection only when it changes.
  const logged = new Map<string, string>();
  const logOnce = (key: string, message: string, level: 'info' | 'warn') => {
    if (logged.get(key) === message) return;
    logged.set(key, message);
    log[level](message);
  };
  let localOrigin: string | undefined;
  if (localEquipmentOrigin && URL.canParse(localEquipmentOrigin)) {
    const url = new URL(localEquipmentOrigin);
    if (url.hostname === '127.0.0.1' || url.hostname === '[::1]') localOrigin = url.origin;
  }
  async function load(instance: Instance) {
    const { alias } = instance;
    const origin = instance.webcraft?.origin;
    const oversized = (source: string): OversizedManifest => size => logOnce(`${alias}:${source}:rejected`,
      `Armory ${alias}: ${source} armor manifest is ${size === undefined ? 'larger than the limit' : formatManifestSize(size)}`
        + `, over the configured limit of ${limitText}; set ${armoryManifestLimitVariable} to accept it.`, 'warn');
    const catalogDirectory = catalogs.get(alias);
    const published = catalogDirectory && await publishedDesign(catalogDirectory, limits, oversized('published catalog'));
    const sources: [string, ReadAsset][] = [
      ...(published ? [['published catalog', published] as [string, ReadAsset]] : []),
      ...(origin ? [['WebCraft Designs module', remoteReader(origin, webcraftToken(instance.webcraft?.tokenEnv), fetchAsset,
        limits, oversized('WebCraft Designs module'))] as [string, ReadAsset]] : []),
      ...(origin && origin === localOrigin ? [['local armor preview', diskReader(new URL('../data/armor-preview/', import.meta.url),
        limits, oversized('local armor preview'))] as [string, ReadAsset]] : []),
    ];
    for (const [source, read] of sources) {
      try {
        const bytes = await read('data');
        const data = bytes && readArmorDesign(JSON.parse(bytes.toString('utf8')));
        if (data) {
          for (const key of logged.keys()) if (key.startsWith(`${alias}:`) && key.endsWith(':rejected')) logged.delete(key);
          logOnce(`${alias}:loaded`, `Armory ${alias}: loaded ${formatManifestSize(bytes.length)} armor manifest from ${source}`
            + ` (limit ${limitText}).`, 'info');
          return { data, textures: armorTextures(data), read };
        }
      } catch {
        // The next source can still serve a published design during a game outage.
      }
    }
  }
  const cached = new Map<string, { expires: number; pending: ReturnType<typeof load> }>();
  function catalog(instance: Instance) {
    const current = cached.get(instance.alias);
    if (current && current.expires > Date.now()) return current.pending;
    const entry = { expires: Infinity, pending: load(instance).then(result => {
      entry.expires = Date.now() + (result ? 15_000 : 5_000);
      return result;
    }) };
    cached.set(instance.alias, entry);
    return entry.pending;
  }
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== 'GET') return void response.writeHead(405, { Allow: 'GET' }).end();
    const { searchParams } = new URL(request.url ?? '/', 'http://localhost');
    const alias = searchParams.get('server');
    const view = searchParams.get('view') ?? 'data';
    const hash = searchParams.get('hash') ?? '';
    const instance = isServerAlias(alias) ? instances.get(alias) : undefined;
    if (!instance || (view !== 'data' && view !== 'geometry' && view !== 'texture')
      || (view === 'texture' && !armorTextureHash.test(hash))) return void response.writeHead(404).end();
    try {
      const current = await catalog(instance);
      if (current && (view !== 'texture' || current.textures.has(hash))) {
        const bytes = view === 'data' ? Buffer.from(JSON.stringify(current.data)) : await current.read(view, hash);
        if (bytes && (view !== 'texture' || bytes.subarray(0, pngSignature.length).equals(pngSignature))) {
          response.writeHead(200, {
            'Content-Type': view === 'texture' ? 'image/png' : 'application/json; charset=utf-8',
            'Cache-Control': view === 'texture' ? 'public, max-age=86400' : 'no-cache',
            'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
          }).end(bytes);
          return;
        }
      }
    } catch {
      // Disappearing assets and upstream outages are reported as unavailable.
    }
    response.writeHead(404, { 'Cache-Control': 'no-store' }).end();
  };
}
