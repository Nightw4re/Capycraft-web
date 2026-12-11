import { useEffect, useState } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { isSupportersFeed, supportersPath, type SupportersFeed } from '../supporters.mts';
import './yuzu-badge.css';

const empty: SupportersFeed = { thanks: [], players: {} };
let cache: { at: number; feed: SupportersFeed } | undefined;
let pending: Promise<SupportersFeed> | undefined;
const listeners = new Set<(feed: SupportersFeed) => void>();

function loadSupporters(force = false): Promise<SupportersFeed> {
  if (!force && cache && Date.now() - cache.at < 60_000) return Promise.resolve(cache.feed);
  pending ??= fetch(supportersPath, force ? { cache: 'reload' } : undefined)
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      const feed = isSupportersFeed(data) ? data : cache?.feed ?? empty;
      cache = { at: Date.now(), feed };
      for (const listener of listeners) listener(feed);
      return feed;
    })
    .catch(() => cache?.feed ?? empty)
    .finally(() => { pending = undefined; });
  return pending;
}

/** Re-read the feed after this browser changed something (e.g. the thank-you list preference). */
export function refreshSupporters() {
  if (pending) void pending.then(() => loadSupporters(true));
  else void loadSupporters(true);
}

export function useSupporters(): SupportersFeed {
  const [feed, setFeed] = useState<SupportersFeed>(cache?.feed ?? empty);
  useEffect(() => {
    listeners.add(setFeed);
    void loadSupporters().then(setFeed);
    return () => { listeners.delete(setFeed); };
  }, []);
  return feed;
}

export function useIsYuzuPlayer(server: string | undefined, name: string | undefined): boolean {
  const { players } = useSupporters();
  return !!server && !!name && !!players[server]?.includes(name.toLowerCase());
}

export function YuzuIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path d="M8.5 3.2c.6-1.5 2-2.3 3.6-2.1-.3 1.5-1.6 2.6-3.1 2.6" fill="#5c9e31" stroke="#2f5d17" strokeWidth=".6" />
    <path d="M8 2.6v1.6" stroke="#5b3a1a" strokeWidth="1" strokeLinecap="round" />
    <circle cx="8" cy="9.5" r="5.6" fill="#ffc928" stroke="#a86b00" strokeWidth=".8" />
    <circle cx="6" cy="7.6" r="1.4" fill="#ffe58a" />
    <g fill="#e0a100"><circle cx="9.6" cy="8.4" r=".45" /><circle cx="10.6" cy="10.7" r=".45" /><circle cx="7.4" cy="11.8" r=".45" /><circle cx="5.4" cy="10.4" r=".45" /></g>
  </svg>;
}

/** Small inline yuzu shown after a Yuzu Club member's name. */
export function YuzuBadge() {
  const { text } = usePreferences();
  return <span className="yuzu-badge" role="img" aria-label={text.yuzuClub} title={text.yuzuClub}>
    <YuzuIcon />
  </span>;
}

export function PlayerYuzuBadge({ server, name }: { server: string | undefined; name: string | undefined }) {
  return useIsYuzuPlayer(server, name) ? <YuzuBadge /> : null;
}
