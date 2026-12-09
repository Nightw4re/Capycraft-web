import { useMemo } from 'react';
import { isServerAlias } from '../minecraftServers.mjs';
import { NugwaPortrait } from '../portrait/NugwaPortrait';
import { usePreferences } from '../PreferencesProvider';
import { useServerDirectory } from '../ServerDirectoryProvider';
import { InfoPanel } from './InfoPanel';
import { useSupporters } from './YuzuBadge';

export function YuzuClubPanel({ activeServer }: { activeServer?: string }) {
  const { text } = usePreferences();
  const { servers } = useServerDirectory();
  const { players } = useSupporters();
  const namesByServer = useMemo(() => new Map(Object.entries(players).filter(([server]) => isServerAlias(server))), [players]);
  const showcasePlayers = useMemo(() => [...namesByServer.values()].flat()
    .filter(name => /^[a-z0-9_]{1,16}$/i.test(name)), [namesByServer]);
  const playerServers = servers.filter(server => server.tabs.includes('players'));
  const preferred = playerServers.find(server => server.alias === activeServer);

  function profileServerForPlayer(name: string) {
    const player = name.toLowerCase();
    const hasPlayer = (alias: string) => namesByServer.get(alias)?.some(name => name.toLowerCase() === player);
    if (preferred && hasPlayer(preferred.alias)) return preferred.alias;
    return playerServers.find(server => hasPlayer(server.alias))?.alias
      ?? (player === 'nugwa' ? preferred?.alias ?? playerServers[0]?.alias : undefined);
  }

  return <InfoPanel title={text.yuzuClub}>
    <div className="player-dashboard-preview">
      <NugwaPortrait showcasePlayers={showcasePlayers} profileServerForPlayer={profileServerForPlayer} />
    </div>
  </InfoPanel>;
}
