export const supportersPath = '/api/supporters';
export const supporterAvatarPath = /^\/api\/supporters\?avatar=[a-f0-9]{64}$/;
export type SupporterProfile = { name: string; identity: 'clerk' | 'minecraft'; avatar?: string };

/** Public Yuzu Club feed: opted-in names for the thank-you list, and linked Minecraft names (lowercase) per server. */
export type SupportersFeed = { thanks: string[]; players: Record<string, string[]>;
  profiles?: SupporterProfile[]; showcase?: string[] };

export function isSupportersFeed(value: unknown): value is SupportersFeed {
  const v = value as Partial<SupportersFeed> | null;
  return !!v && Array.isArray(v.thanks) && v.thanks.every(n => typeof n === 'string')
    && (v.profiles === undefined || (Array.isArray(v.profiles) && v.profiles.every(profile => !!profile
      && typeof profile.name === 'string' && (profile.identity === 'clerk' || profile.identity === 'minecraft')
      && (profile.avatar === undefined || (typeof profile.avatar === 'string' && supporterAvatarPath.test(profile.avatar))))))
    && (v.showcase === undefined || (Array.isArray(v.showcase) && v.showcase.every(name => typeof name === 'string')))
    && !!v.players && typeof v.players === 'object'
    && Object.values(v.players).every(list => Array.isArray(list) && list.every(n => typeof n === 'string'));
}
