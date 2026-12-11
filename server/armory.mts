import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { armorGeometryLimit, armorManifestLimit, armorTextureHash, armorTextureLimit, armorTextures, readArmorDesign } from '../src/equipment/armory.mts';
import { isServerAlias } from '../src/minecraftServers.mjs';
import { type Instance, webcraftToken } from './instances.mts';

const modulePath = '/api/v1/modules/webcraft_designs/armor/';
const revisionId = /^[a-f0-9]{64}$/;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
type ReadAsset = (view: 'data' | 'geometry' | 'texture', hash?: string) => Promise<Buffer | undefined>;
const limits = { data: armorManifestLimit, geometry: armorGeometryLimit, texture: armorTextureLimit };

function diskReader(root: string | URL): ReadAsset {
  return async (view, hash) => {
    const name = view === 'data' ? 'armor.json' : view === 'geometry' ? 'armor_geometry.json' : `textures/${hash}.png`;
    const file = typeof root === 'string' ? resolve(root, name) : new URL(name, root);
    const maxBytes = limits[view];
    if ((await stat(file)).size > maxBytes) return;
    const bytes = await readFile(file);
    if (bytes.length <= maxBytes) return bytes;
  };
}

function remoteReader(origin: string, token: string | undefined, fetchAsset: typeof fetch): ReadAsset {
  return async (view, hash) => {
    const maxBytes = limits[view];
    const url = new URL(modulePath + view, origin);
    if (hash) url.searchParams.set('hash', hash);
    // WebCraft 1.0 treats WEBCRAFT_TOKEN as a connection token, so a token-protected instance also needs it here.
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    const result = await fetchAsset(url, { headers, signal: AbortSignal.timeout(3500), redirect: 'error' });
    if (!result.ok || !result.body || Number(result.headers.get('content-length')) > maxBytes) {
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
        if (length > maxBytes) return;
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  };
}

async function publishedDesign(directory: string) {
  try {
    const { state, revision } = JSON.parse(await readFile(resolve(directory, 'catalog.json'), 'utf8'));
    if (state === 'ready' && typeof revision === 'string' && revisionId.test(revision)) {
      return diskReader(resolve(directory, 'revisions', revision, 'armory'));
    }
  } catch {
    // Older and live-only instances can lack an active catalog.
  }
}

export function createArmory(instances: ReadonlyMap<string, Instance>, catalogs: ReadonlyMap<string, string>,
  localEquipmentOrigin?: string, fetchAsset = fetch) {
  let localOrigin: string | undefined;
  if (localEquipmentOrigin && URL.canParse(localEquipmentOrigin)) {
    const url = new URL(localEquipmentOrigin);
    if (url.hostname === '127.0.0.1' || url.hostname === '[::1]') localOrigin = url.origin;
  }
  async function load(instance: Instance) {
    const origin = instance.webcraft?.origin;
    const catalogDirectory = catalogs.get(instance.alias);
    const published = catalogDirectory && await publishedDesign(catalogDirectory);
    const sources = [
      ...(published ? [published] : []),
      ...(origin ? [remoteReader(origin, webcraftToken(instance.webcraft?.tokenEnv), fetchAsset)] : []),
      ...(origin && origin === localOrigin ? [diskReader(new URL('../data/armor-preview/', import.meta.url))] : []),
    ];
    for (const read of sources) {
      try {
        const bytes = await read('data');
        const data = bytes && readArmorDesign(JSON.parse(bytes.toString('utf8')));
        if (data) return { data, textures: armorTextures(data), read };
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
