import type { PrivacyField } from './playerPrivacy.mts';

export const accountPath = '/api/account';

export type MinecraftLink = { server: string; uuid: string; name: string; hidden?: PrivacyField[] };
export type ProfileIdentity = 'clerk' | 'minecraft';
export type GlobalPrivacy = { enabled: boolean; hidden: PrivacyField[] };
export type MinecraftIdentity = {
  uuid: string; name: string; displayEligible: boolean; globalPrivacy: GlobalPrivacy;
  instances: { server: string; recognized: boolean; hidden: PrivacyField[] }[];
};
export type Account = { servers: string[]; links: MinecraftLink[]; yuzu?: boolean; showInThanks?: boolean;
  profile: ProfileIdentity; minecraftName?: string; globalPrivacy: GlobalPrivacy;
  instances?: string[]; instanceNames?: Record<string, string>; identities?: MinecraftIdentity[]; profileUuid?: string; showcaseUuid?: string };
export const linkCodePattern = /^[A-Za-z0-9_-]{16}$/;
export const minecraftUsernamePattern = /^[A-Za-z0-9_]{1,16}$/;

export function minecraftProfileName(links: readonly Pick<MinecraftLink, 'name'>[]) {
  return links.find(link => minecraftUsernamePattern.test(link.name))?.name;
}

export function clerkProfileName(name: string | null | undefined): string {
  return (name ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

export async function accountRequest(getToken: () => Promise<string | null>, signal?: AbortSignal,
  method = 'GET', body?: object) {
  const token = await getToken();
  if (!token) return new Response(null, { status: 401 });
  return fetch(accountPath, {
    method, signal, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
}
