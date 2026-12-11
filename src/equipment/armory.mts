import { readPlayerVisibility, type PlayerVisibility } from './playerVisibility.mjs';

export const armoryPath = '/api/armory';
export const armorySlots = ['head', 'chest', 'legs', 'feet'] as const;
export const armorTextureHash = /^[a-f0-9]{64}$/;
export const armorGeometryLimit = 2 * 1024 * 1024;
export const armorTextureLimit = 512 * 1024;
const resourceId = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
export type Slot = typeof armorySlots[number];
type Choice = { id: string; name: string; itemId?: string };
type Layer = { texture: string; tint?: number; mesh?: string; requiresDye?: boolean };
type Piece<S extends string = Slot> = Choice & { slot: S; profile: string; layers: Layer[]; mesh?: string; hideSkin?: Slot[] };
type Trim = { material: string; pattern: string; texture: string; decal?: boolean };
type Tile = [number, number, number, number, number, number, boolean];
export type ArmorDesign = {
  version: 1;
  pieces: Piece[];
  profiles: Record<string, Trim[]>;
  materials: Choice[];
  patterns: Choice[];
  playerVisibility?: PlayerVisibility;
  projection?: { width: number; height: number; mannequin: Tile[]; slots: Record<Slot, Tile[]> };
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function id(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && resourceId.test(value);
}
function choice(value: unknown): value is Choice {
  return record(value) && id(value.id) && typeof value.name === 'string' && value.name.length <= 256
    && (value.itemId === undefined || id(value.itemId));
}

const vanillaTrimMaterials = new Map([
  ['amethyst', 'amethyst_shard'], ['copper', 'copper_ingot'], ['gold', 'gold_ingot'], ['iron', 'iron_ingot'],
  ['lapis', 'lapis_lazuli'], ['netherite', 'netherite_ingot'], ['resin', 'resin_brick'],
]);

const legacyModTrimMaterials = new Map([
  ['minecraft:demonite', 'neovitae:demonite_trim_ingot'],
  ['occultism:spirit_gem', 'occultism:spirit_attuned_gem'],
]);

export function armoryItemCandidates(choice: Choice, field: 'piece' | 'material' | 'pattern'): string[] {
  if (choice.itemId) return [choice.itemId];
  if (field === 'piece') return [choice.id];
  if (field === 'pattern') return [`${choice.id}_armor_trim_smithing_template`, choice.id];
  const [namespace, path] = choice.id.split(':');
  const known = legacyModTrimMaterials.get(choice.id) ??
    (namespace === 'minecraft' ? `minecraft:${vanillaTrimMaterials.get(path) ?? path}` : undefined);
  return known ? [known] : [`${choice.id}_ingot`, `${namespace}:ingot_${path}`, choice.id];
}
function texture(value: unknown): value is string {
  return typeof value === 'string' && armorTextureHash.test(value);
}
function layer(value: unknown): value is Layer {
  return record(value) && texture(value.texture)
    && (value.tint === undefined || integer(value.tint, 0, 0xffffff))
    && (value.requiresDye === undefined || typeof value.requiresDye === 'boolean')
    && (value.mesh === undefined || id(value.mesh));
}
function piece<S extends string>(value: unknown, slots: readonly S[]): value is Piece<S> {
  return choice(value) && 'slot' in value && slots.includes(value.slot as S)
    && 'profile' in value && id(value.profile) && 'layers' in value && layers(value.layers)
    && (!('mesh' in value) || (id(value.mesh) && !value.layers[0].mesh))
    && (!('hideSkin' in value) || (Array.isArray(value.hideSkin) && value.hideSkin.length <= armorySlots.length
      && value.hideSkin.every(region => armorySlots.includes(region))));
}
function layers(value: unknown): value is Layer[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 16 && value.every(layer)
    && value.every(entry => !!entry.mesh === !!value[0].mesh);
}
function trim(value: unknown): value is Trim {
  return record(value) && id(value.material) && id(value.pattern) && texture(value.texture)
    && (value.decal === undefined || typeof value.decal === 'boolean');
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}
function tiles(value: unknown): value is Tile[] {
  return Array.isArray(value) && value.length <= 32 && value.every(row => Array.isArray(row) && row.length === 7
    && row.slice(0, 6).every((item, index) => integer(item, index === 2 || index === 3 ? 1 : 0, 128))
    && typeof row[6] === 'boolean');
}

function readDesign(value: unknown, allowedSlots: readonly (Slot | 'body')[]): ArmorDesign | undefined {
  if (!record(value) || value.version !== 1 || !Array.isArray(value.pieces) || !value.pieces.length
    || !value.pieces.every(row => piece(row, allowedSlots)) || !record(value.profiles)
    || !Object.entries(value.profiles).every(([key, rows]) => id(key) && Array.isArray(rows) && rows.every(trim))
    || !Array.isArray(value.materials) || !value.materials.every(choice)
    || !Array.isArray(value.patterns) || !value.patterns.every(choice)) return;
  const pieces = value.pieces.filter((row): row is Piece => row.slot !== 'body');
  if (!pieces.length) return;
  const { projection } = value;
  const playerVisibility = readPlayerVisibility(value.playerVisibility, id);
  const slots = record(projection) && projection.slots;
  const validProjection = record(projection) && integer(projection.width, 1, 128) && integer(projection.height, 1, 128)
    && tiles(projection.mannequin) && record(slots) && armorySlots.every(slot => tiles(slots[slot]));
  return { version: 1, pieces, profiles: value.profiles as ArmorDesign['profiles'],
    materials: value.materials, patterns: value.patterns,
    ...(playerVisibility && { playerVisibility }),
    ...(validProjection && { projection: projection as ArmorDesign['projection'] }) };
}

export function readArmorDesign(value: unknown): ArmorDesign | undefined {
  return readDesign(value, armorySlots);
}

export function readArmorArchiveDesign(value: unknown): ArmorDesign | undefined {
  // Minecraft 1.21.1 WebCraft exports can include horse armor in the body slot.
  return readDesign(value, [...armorySlots, 'body']);
}

export function armorTextures(design: ArmorDesign) {
  return new Set([...design.pieces.flatMap(piece => piece.layers.map(layer => layer.texture)),
    ...Object.values(design.profiles).flatMap(rows => rows.map(row => row.texture))]);
}
