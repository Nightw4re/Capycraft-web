import { useMemo, useState } from 'react';
import { isServerAlias } from '../minecraftServers.mjs';
import { NugwaPortrait } from '../portrait/NugwaPortrait';
import { usePreferences } from '../PreferencesProvider';
import { useServerDirectory } from '../ServerDirectoryProvider';
import { InfoPanel } from './InfoPanel';
import { useSupporters } from './YuzuBadge';
import { YuzuParticipationSteps } from './ContributionDialog';
import { SiteDialog } from './SiteDialog';
import { siteUpdates } from '../locales/siteUpdates';
import { minecraftUsernamePattern } from '../auth/account.mts';
import { showcaseFormationIndex, showcaseSceneCount } from '../portrait/showcaseScenes';
import { isShowcaseHost, showcaseHost } from '../portrait/showcaseHost';

export function YuzuClubPanel({ activeServer }: { activeServer?: string }) {
  const { text, language } = usePreferences();
  const [helpOpen, setHelpOpen] = useState(false);
  const [scene, setScene] = useState(0);
  const labels = siteUpdates(language);
  const { servers } = useServerDirectory();
  const { players, showcase } = useSupporters();
  const namesByServer = useMemo(() => new Map(Object.entries(players).filter(([server]) => isServerAlias(server))), [players]);
  const liveHost = showcase?.some(isShowcaseHost);
  const showcaseKey = [showcaseHost.name, ...(showcase ?? [])
    .filter(name => minecraftUsernamePattern.test(name) && !isShowcaseHost(name))].join(',');
  const showcasePlayers = useMemo(() => showcaseKey.split(','), [showcaseKey]);
  const wideFormation = scene % showcaseSceneCount === showcaseFormationIndex && showcasePlayers.length > 3;
  const playerServers = servers.filter(server => server.tabs.includes('players'));
  const preferred = playerServers.find(server => server.alias === activeServer);

  function profileServerForPlayer(name: string) {
    const player = name.toLowerCase();
    const hasPlayer = (alias: string) => namesByServer.get(alias)?.some(name => name.toLowerCase() === player);
    if (preferred && hasPlayer(preferred.alias)) return preferred.alias;
    return playerServers.find(server => hasPlayer(server.alias))?.alias;
  }

  return <InfoPanel title={text.yuzuClub}>
    <div className="player-dashboard-preview" data-wide-formation={wideFormation || undefined}>
      <button className="yuzu-showcase-help" type="button" aria-label={labels.help} title={labels.help}
        aria-haspopup="dialog" onClick={() => setHelpOpen(true)}>?</button>
      <NugwaPortrait key={showcaseKey} showcasePlayers={showcasePlayers}
        bundledShowcase={liveHost ? undefined : showcaseHost}
        onShowcaseSceneChange={setScene} profileServerForPlayer={profileServerForPlayer} />
    </div>
    {helpOpen && <SiteDialog title={labels.help} onClose={() => setHelpOpen(false)}><YuzuParticipationSteps /></SiteDialog>}
  </InfoPanel>;
}
