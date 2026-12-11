import { minecraftUsernamePattern } from '../auth/account.mts';
import { isDyeColor, type DyeColor } from '../dyeColors.mts';
import { armorySlots, type ArmorDesign } from './armory.mts';

export type ArmorySlot = typeof armorySlots[number];
export type ArmorSelection = { piece: string; material: string; pattern: string; dye?: DyeColor };
export type ArmorSelections = Partial<Record<ArmorySlot, ArmorSelection>>;
export type ArmorAngles = { turn: number; tilt: number };
export const defaultArmorSelection: ArmorSelection = { piece: '', material: '', pattern: '' };
export const defaultArmorAngles: ArmorAngles = { turn: 20, tilt: 5 };
export const steveSkin = 'default:steve';

const selectionFields = ['piece', 'material', 'pattern', 'dye'] as const;

export function clampTilt(tilt: number) {
  return Math.max(-35, Math.min(35, tilt));
}

export function readArmoryLook(params: URLSearchParams, design: ArmorDesign) {
  const selected: ArmorSelections = {};
  for (const slot of armorySlots) {
    const piece = params.get(`${slot}.piece`) ?? '';
    const material = params.get(`${slot}.material`) ?? '';
    const pattern = params.get(`${slot}.pattern`) ?? '';
    const dye = params.get(`${slot}.dye`) ?? '';
    selected[slot] = {
      piece: design.pieces.some(item => item.slot === slot && item.id === piece) ? piece : '',
      material: design.materials.some(item => item.id === material) ? material : '',
      pattern: design.patterns.some(item => item.id === pattern) ? pattern : '',
      ...(isDyeColor(dye) && { dye }),
    };
  }
  const skin = params.get('skin') ?? '';
  const angle = (name: keyof ArmorAngles, min: number, max: number) => {
    const value = params.get(name);
    if (!value || !/^-?\d{1,3}$/.test(value)) return defaultArmorAngles[name];
    return Math.max(min, Math.min(max, Number(value)));
  };
  return {
    selected,
    skin: skin === steveSkin || minecraftUsernamePattern.test(skin) ? skin : undefined,
    angles: { turn: angle('turn', -180, 180), tilt: angle('tilt', -35, 35) },
  };
}

export function armoryShareUrl(address: URL, selected: ArmorSelections, angles: ArmorAngles, skin: string) {
  const url = new URL(address);
  for (const slot of armorySlots) {
    for (const field of selectionFields) {
      const key = `${slot}.${field}`;
      const value = selected[slot]?.[field];
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
  }
  url.searchParams.set('skin', skin);
  url.searchParams.set('turn', String(angles.turn));
  url.searchParams.set('tilt', String(angles.tilt));
  return url.href;
}
