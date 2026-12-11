import { useState } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { useServerDirectory } from '../ServerDirectoryProvider';
import { InfoPanel } from './InfoPanel';
import { ServerCard, type MinecraftServer } from './ServerCard';
import { followPageLink, serverPath } from '../navigation';
import { CompactPlayerRoster, PlayerRoster } from '../players/PlayerList';
import { leaderboardCategories } from '../leaderboard.mts';
import { HomeLeaderboards } from './HomeLeaderboard';
import './server-card.css';

const expansionKey = 'capycraft.serverOverview.expansion';

function readExpansion() {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(expansionKey) ?? '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return new Map(Object.entries(saved).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
    }
  } catch {
    // The cards still work when storage is unavailable.
  }
  return new Map<string, boolean>();
}

export function ServerOverview({ servers, activeServer, compact = false }: {
  servers?: readonly MinecraftServer[]; activeServer?: string; compact?: boolean;
}) {
  const { text } = usePreferences();
  const directory = useServerDirectory();
  const [expansion, setExpansion] = useState(readExpansion);
  const entries = servers || compact ? [] : directory.servers;
  const eligible = entries.filter(server => server.tabs.includes('players')
    || leaderboardCategories.some(category => server.tabs.includes(category)));
  const defaultExpanded = eligible.find(server => server.status === 'ready' && server.alias === activeServer)
    ?? eligible.find(server => server.status === 'ready') ?? eligible[0];
  const detailsByAlias = new Map(entries.map(server => [server.alias, server.tabs]));
  const emptyMessage = directory.unavailable ? text.serverOverviewUnavailable
    : servers || directory.loaded ? text.serverOverviewEmpty : text.serverOverviewLoading;
  const cards = servers ?? directory.servers.map((server): MinecraftServer => ({
    alias: server.alias,
    name: server.name ?? server.alias,
    logo: server.logo,
    motd: server.motd,
    address: server.address,
    status: server.status,
    lastSeenAt: server.lastSeenAt,
    players: { current: server.playersOnline, lastKnown: server.lastKnownPlayersOnline, max: server.maxPlayers },
    uptimeUnavailable: server.source === 'ping',
    uptimeMinutes: server.uptimeSeconds === undefined ? undefined : Math.floor(server.uptimeSeconds / 60),
    totalUptimeMinutes: server.totalUptimeSeconds === undefined ? undefined : Math.floor(server.totalUptimeSeconds / 60),
    worldGameTimeTicks: server.worldGameTimeTicks,
    performance: server.performance,
    modpack: [server.modpack?.name, server.modpack?.version].filter(Boolean).join(' '),
  }));
  const loading = !servers && !directory.loaded && !directory.unavailable;

  if (compact) {
    const featured = cards.find(server => server.alias === activeServer)
      ?? cards.find(server => server.status === 'ready') ?? cards[0];
    if (!featured && !loading) return null;
    return <div className="home-server-summary">
      {featured ? <ServerCard server={featured} compact titleHref={featured.alias ? serverPath(featured.alias) : undefined} />
        : <ServerCardSkeleton label={text.serverOverviewLoading} compact />}
    </div>;
  }

  function toggleDetails(alias: string, expanded: boolean) {
    const updated = new Map(expansion).set(alias, !expanded);
    setExpansion(updated);
    try {
      window.localStorage.setItem(expansionKey, JSON.stringify(Object.fromEntries(updated)));
    } catch {
      // The choice remains available for this visit.
    }
  }

  return (
    <InfoPanel title={text.serverOverview} accentHeading>
      {cards.length > 0 ? (
        <ul className="server-overview-list" role="list">
          {cards.map(server => {
            const alias = server.alias;
            const tabs = alias ? detailsByAlias.get(alias) : undefined;
            const showPlayers = tabs?.includes('players');
            const expanded = !!alias && (expansion.get(alias) ?? alias === defaultExpanded?.alias);
            const details = alias && tabs ? {
              label: `${server.name} · ${text.players} · ${text.leaderboard}`,
              expanded,
              onToggle: () => toggleDetails(alias, expanded),
              content: <div className="server-card-roster">
                <div className="server-card-player-stats">
                  <div className="server-card-stats-panel">
                    <header className="server-card-stats-heading">
                      <h4>{showPlayers ? <a href={serverPath(alias, 'players')} onClick={followPageLink}>{text.players}</a>
                        : text.players}</h4>
                    </header>
                    {showPlayers ? <PlayerRoster server={alias} compact visible={expanded} /> : <CompactPlayerRoster server={alias} />}
                  </div>
                  <HomeLeaderboards server={alias} tabs={tabs} />
                </div>
              </div>,
            } : undefined;

            return <li key={alias ?? server.address ?? server.name}>
              <ServerCard server={server} titleHref={!servers && alias ? serverPath(alias) : undefined}
                active={!!activeServer && alias === activeServer} details={details} />
            </li>;
          })}
        </ul>
      ) : loading ? (
        <ServerCardSkeleton label={emptyMessage} />
      ) : (
        <p>{emptyMessage}</p>
      )}
    </InfoPanel>
  );
}

function ServerCardSkeleton({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div className="server-card server-card-skeleton" data-compact={compact || undefined} role="status" aria-label={label}>
    <div className="server-card-header" aria-hidden="true">
      <span className="server-card-logo" />
      <i className="server-card-skeleton-title" />
    </div>
  </div>;
}
