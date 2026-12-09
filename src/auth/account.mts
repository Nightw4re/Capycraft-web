import type { PrivacyField } from './playerPrivacy.mts';

export const accountPath = '/api/account';

export type MinecraftLink = { server: string; uuid: string; name: string; hidden?: PrivacyField[] };
export type Account = { servers: string[]; links: MinecraftLink[]; yuzu?: boolean; showInThanks?: boolean };
export const linkCodePattern = /^[A-Za-z0-9_-]{16}$/;
