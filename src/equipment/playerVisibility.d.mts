import type { Slot } from './armory.mts';

export const playerParts: readonly ['head', 'hat', 'body', 'jacket', 'rightArm', 'rightSleeve',
  'leftArm', 'leftSleeve', 'rightLeg', 'rightPants', 'leftLeg', 'leftPants'];
export type PlayerPart = typeof playerParts[number];
export type PlayerPartState = 'visible' | 'hidden' | 'partial' | 'unknown';
type Equipment = Partial<Record<Slot, string>>;
type PartStates = Partial<Record<PlayerPart, PlayerPartState>>;
export type PlayerVisibility = {
  version: 1;
  loadouts: { equipment: Equipment; classic: PartStates; slim: PartStates }[];
};
export function readPlayerVisibility(value: unknown, validId: (value: unknown) => boolean): PlayerVisibility | undefined;
export function playerVisibilityMasks(visibility: PlayerVisibility | undefined, equipment: Equipment): [number, number];
