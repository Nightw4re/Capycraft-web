import type { EquipmentLoadout } from './contract.mts';
import { createArmorScene, type EquippedLayer } from './armor-geometry.mjs';
import type { PortraitSkin } from '../portrait/skinGeometry';
import { armorTextureHash, readArmorDesign, type ArmorDesign } from './armory.mts';

const armorSlots = ['legs', 'feet', 'chest', 'head'] as const;
const honeyBeeLeggings = new Set(['the_bumblezone:honey_bee_leggings_1', 'the_bumblezone:honey_bee_leggings_2']);
const honeyBeeFallbackDye = 0xd89a35;

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');
  context.imageSmoothingEnabled = false;
  return context;
}

// WebCraft's geometry uses independent left limbs, including for legacy skins.
export function skinAtlas(skin: PortraitSkin) {
  const atlas = surface(64, 64);
  atlas.putImageData(new ImageData(new Uint8ClampedArray(skin.pixels), 64, 64), 0, 0);
  if (skin.model === 'legacy') {
    const source = surface(64, 64);
    source.drawImage(atlas.canvas, 0, 0);
    for (const [x, y, toX, width, height] of [
      [4, 16, 20, 4, 4], [8, 16, 24, 4, 4], [0, 20, 24, 4, 12], [4, 20, 20, 4, 12],
      [8, 20, 16, 4, 12], [12, 20, 28, 4, 12], [44, 16, 36, 4, 4], [48, 16, 40, 4, 4],
      [40, 20, 40, 4, 12], [44, 20, 36, 4, 12], [48, 20, 32, 4, 12], [52, 20, 44, 4, 12],
    ]) {
      atlas.save();
      atlas.translate(toX + width, y + 32);
      atlas.scale(-1, 1);
      atlas.drawImage(source.canvas, x, y, width, height, 0, 0, width, height);
      atlas.restore();
    }
  }
  return atlas.canvas;
}

function armorFrameWidth(image: HTMLImageElement) {
  const width = image.height * 2;
  // The baked mesh uses a 2:1 atlas. Some resource packs place multiple such frames side by side.
  return image.width % width === 0 ? width : image.width;
}

function drawLayer(atlas: CanvasRenderingContext2D, image: HTMLImageElement, tint?: number, frameWidth = armorFrameWidth(image)) {
  const { width, height } = atlas.canvas;
  if (tint === undefined) {
    atlas.drawImage(image, 0, 0, frameWidth, image.height, 0, 0, width, height);
    return;
  }
  const layer = surface(width, height);
  layer.drawImage(image, 0, 0, frameWidth, image.height, 0, 0, width, height);
  const pixels = layer.getImageData(0, 0, width, height);
  const red = (tint >>> 16) / 255;
  const green = ((tint >>> 8) & 255) / 255;
  const blue = (tint & 255) / 255;
  for (let index = 0; index < pixels.data.length; index += 4) {
    pixels.data[index] *= red;
    pixels.data[index + 1] *= green;
    pixels.data[index + 2] *= blue;
  }
  layer.putImageData(pixels, 0, 0);
  atlas.drawImage(layer.canvas, 0, 0);
}

export async function loadArmorPreview(canvas: HTMLCanvasElement, server: string, player: string,
  skin: PortraitSkin, slots: EquipmentLoadout['slots'], signal: AbortSignal) {
  if (!armorSlots.some(slot => slots[slot])) return;

  async function fetchAsset(equipment: string, hash?: string) {
    const query = new URLSearchParams({ server, player, equipment });
    if (hash) query.set('hash', hash);
    const response = await fetch(`/api/players?${query}`, { signal });
    if (!response.ok) throw new Error('Armor asset unavailable');
    return response;
  }

  const [design, geometry] = await Promise.all([
    fetchAsset('armor-data').then(async response => readArmorDesign(await response.json())),
    fetchAsset('armor-geometry').then(response => response.json() as Promise<unknown>),
  ]);
  if (!design) return;

  const equipped = await loadArmorAtlases(design, slots, armorTextureLoader(hash => fetchAsset('armor-texture', hash)));
  if (signal.aborted || equipped.length === 0) return;
  const atlas = skinAtlas(skin);
  const scene = createArmorScene(canvas, geometry);
  if (!scene) return;
  try {
    scene.setSkin({ image: atlas, slim: skin.model === 'slim' });
    scene.equip(equipped, design.playerVisibility);
    return scene;
  } catch (error) {
    scene.dispose();
    throw error;
  }
}

export function armorTextureLoader(fetchTexture: (hash: string) => Promise<Response>) {
  const textures = new Map<string, Promise<HTMLImageElement>>();
  return (hash: string) => {
    if (!armorTextureHash.test(hash)) throw new Error('Invalid armor texture');
    let pending = textures.get(hash);
    if (!pending) {
      pending = fetchTexture(hash).then(async response => {
        if (!response.ok) throw new Error('Armor texture unavailable');
        const url = URL.createObjectURL(await response.blob());
        try {
          const image = new Image();
          image.src = url;
          await image.decode();
          if (image.width > 1024 || image.height > 1024) throw new Error('Invalid armor texture size');
          return image;
        } finally {
          URL.revokeObjectURL(url);
        }
      }).catch(error => {
        textures.delete(hash);
        throw error;
      });
      textures.set(hash, pending);
    }
    return pending;
  };
}

export async function loadArmorAtlases(design: ArmorDesign, slots: EquipmentLoadout['slots'],
  texture: (hash: string) => Promise<HTMLImageElement>, requireComplete = false) {
  const layers = await Promise.all(armorSlots.map(async slot => {
    const item = slots[slot];
    if (!item) return;
    const exact = design.pieces.find(piece => piece.id === item.id && piece.slot === slot);
    const useHoneyBeeFallback = !exact && slot === 'legs' && honeyBeeLeggings.has(item.id);
    const piece = useHoneyBeeFallback
      ? design.pieces.find(piece => piece.id === 'minecraft:leather_leggings' && piece.slot === slot)
      : exact;
    if (!piece?.layers.length) return;
    try {
      const visibleLayers = piece.layers.filter(layer => !layer.requiresDye || item.dye !== undefined);
      if (!visibleLayers.length) return;
      if (piece.layers[0].mesh) {
        return await Promise.all(visibleLayers.map(async (layer): Promise<EquippedLayer> => {
          const image = await texture(layer.texture);
          const atlas = surface(image.width, image.height);
          drawLayer(atlas, image, layer.tint === undefined ? undefined : item.dye ?? layer.tint, image.width);
          return [slot, atlas.canvas, layer.mesh, piece.hideSkin, item.id];
        }));
      }
      const trim = item.trim && design.profiles[piece.profile]?.find(entry =>
        entry.material === item.trim?.material && entry.pattern === item.trim?.pattern);
      const [base, decoration] = await Promise.all([
        Promise.all(visibleLayers.map(layer => texture(layer.texture))),
        trim && (requireComplete ? texture(trim.texture) : texture(trim.texture).catch(() => undefined)),
      ]);
      const frameWidth = piece.mesh ? (image: HTMLImageElement) => image.width : armorFrameWidth;
      const atlas = surface(Math.max(...base.map(frameWidth), decoration ? armorFrameWidth(decoration) : 0),
        Math.max(...base.map(image => image.height), decoration?.height ?? 0));
      base.forEach((image, index) => {
        const tint = visibleLayers[index].tint;
        drawLayer(atlas, image, tint === undefined ? undefined : item.dye ?? (useHoneyBeeFallback ? honeyBeeFallbackDye : tint),
          frameWidth(image));
      });
      if (decoration) {
        atlas.globalCompositeOperation = trim?.decal ? 'source-atop' : 'source-over';
        drawLayer(atlas, decoration);
      }
      return [[slot, atlas.canvas, piece.mesh, piece.hideSkin, item.id] satisfies EquippedLayer];
    } catch (error) {
      if (requireComplete) throw error;
      return undefined;
    }
  }));
  return layers.flatMap(layer => layer ?? []);
}

export function drawArmorFront(canvas: HTMLCanvasElement, projection: NonNullable<ArmorDesign['projection']>,
  layers: Awaited<ReturnType<typeof loadArmorAtlases>>, skin: PortraitSkin) {
  const scale = 8;
  canvas.width = projection.width * scale;
  canvas.height = projection.height * scale;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.imageSmoothingEnabled = false;
  const player = skinAtlas(skin);
  const covered = new Set(layers.flatMap(([, , custom, hideSkin]) => !custom && hideSkin ? hideSkin : []));
  const faces = [[8, 8, 40, 8], [20, 20, 20, 36], [44, 20, 44, 36],
    [36, 52, 52, 52], [4, 20, 4, 36], [20, 52, 4, 52]];
  projection.mannequin.forEach(([, , width, height, x, y], index) => {
    const face = faces[index];
    if (!face) return;
    const slot = index === 0 ? 'head' : index < 4 ? 'chest' : 'legs';
    if (covered.has(slot)) return;
    const faceHeight = slot === 'legs' && covered.has('feet') ? height / 2 : height;
    const [u, v, outerU, outerV] = face;
    const slimArm = skin.model === 'slim' && (index === 2 || index === 3);
    const faceWidth = slimArm ? width - 1 : width;
    const left = (x + (slimArm && index === 2 ? 1 : 0)) * scale;
    context.drawImage(player, u, v, faceWidth, faceHeight, left, y * scale, faceWidth * scale, faceHeight * scale);
    context.drawImage(player, outerU, outerV, faceWidth, faceHeight, left, y * scale, faceWidth * scale, faceHeight * scale);
  });
  for (const [slot, atlas, custom] of layers) {
    if (custom) continue;
    for (const [u, v, width, height, x, y, mirror] of projection.slots[slot]) {
      context.save();
      context.translate((x + (mirror ? width : 0)) * scale, y * scale);
      if (mirror) context.scale(-1, 1);
      context.drawImage(atlas, u * atlas.width / 64, v * atlas.height / 32,
        width * atlas.width / 64, height * atlas.height / 32, 0, 0, width * scale, height * scale);
      context.restore();
    }
  }
}
