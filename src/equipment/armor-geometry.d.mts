import type { Slot } from './armory.mts';
import type { PlayerVisibility } from './playerVisibility.mjs';

export type EquippedLayer = readonly [slot: Slot, atlas: HTMLCanvasElement, mesh?: string, hideSkin?: readonly Slot[], itemId?: string];

type ArmorScene = {
  equip(layers: readonly EquippedLayer[], visibility?: PlayerVisibility): void;
  setSkin(skin: { image: HTMLCanvasElement; slim: boolean }): void;
  draw(angle: number, elevation: number): void;
  dispose(): void;
};

export function createArmorScene(canvas: HTMLCanvasElement, geometry: unknown): ArmorScene | null;
