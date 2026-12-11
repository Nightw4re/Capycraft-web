import { portraitCast } from './portraitCast.mts';
import type { PortraitPlayer } from './portraitScene';

const bundled = portraitCast.find(({ name }) => name.toLowerCase() === 'nugwa');

export const showcaseHost: PortraitPlayer = {
  name: 'Nugwa',
  model: bundled?.model ?? 'slim',
  skin: bundled?.skin ?? new URL('../../assets/nugwa-a7cd3a2452c6.png', import.meta.url),
};

export function isShowcaseHost(name: string) {
  return name.trim().toLowerCase() === showcaseHost.name.toLowerCase();
}
