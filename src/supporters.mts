export const supportersPath = '/api/supporters';

/** Public Yuzu Club feed: opted-in names for the thank-you list, and linked Minecraft names (lowercase) per server. */
export type SupportersFeed = { thanks: string[]; players: Record<string, string[]> };

export function isSupportersFeed(value: unknown): value is SupportersFeed {
  const v = value as Partial<SupportersFeed> | null;
  return !!v && Array.isArray(v.thanks) && v.thanks.every(n => typeof n === 'string')
    && !!v.players && typeof v.players === 'object'
    && Object.values(v.players).every(list => Array.isArray(list) && list.every(n => typeof n === 'string'));
}
