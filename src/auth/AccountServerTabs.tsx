import { useId } from 'react';
import { usePreferences } from '../PreferencesProvider';
import type { ServerSummary } from '../serverDirectoryTypes';
import { useScrollTabs } from '../layout/useScrollTabs';
import { PlayIcon } from '../layout/PlayIcon';
import { siteUpdates } from '../locales/siteUpdates';
import { ServerIcon } from '../layout/ServerIcon';

export function AccountServerTabs({ servers, value, onChange, label, panelId }: {
  servers: readonly Pick<ServerSummary, 'alias' | 'name' | 'logo'>[];
  value: string; onChange: (value: string) => void; label: string; panelId: string;
}) {
  const { language } = usePreferences();
  const copy = siteUpdates(language);
  const id = useId();
  const selected = servers.findIndex(server => server.alias === value);
  const { tabStrip, tabScroll, updateTabScroll, scrollTabs } = useScrollTabs(servers, selected);
  const arrow = (direction: 'previous' | 'next') => tabScroll.overflow && <button
      className="minecraft-account-action item-recipe-tab-arrow" type="button" aria-controls={id}
      data-previous={direction === 'previous' || undefined}
      aria-label={direction === 'previous' ? copy.previousServerTabs : copy.nextServerTabs}
      disabled={!tabScroll[direction]} onClick={() => scrollTabs(direction)}>
      <PlayIcon />
    </button>;
  return <div className="item-recipe-tab-bar">
    {arrow('previous')}
    <div className="item-recipe-tabs" role="tablist" aria-label={label} id={id} ref={tabStrip} onScroll={updateTabScroll}>
      {servers.map(({ alias, logo, name }, index) => <button key={alias} type="button" role="tab"
        className="minecraft-account-action" aria-selected={value === alias} aria-controls={panelId} title={name ?? alias}
        tabIndex={value === alias ? 0 : -1} onClick={() => onChange(alias)}
        onKeyDown={event => {
          const last = servers.length - 1;
          const positions: Record<string, number> = { ArrowLeft: index ? index - 1 : last,
            ArrowRight: index < last ? index + 1 : 0, Home: 0, End: last };
          const next = positions[event.key];
          if (typeof next !== 'number') return;
          event.preventDefault();
          tabStrip.current?.querySelectorAll('button')[next]?.focus();
          onChange(servers[next].alias);
        }}>
        <ServerIcon src={logo} />
        <span className="item-recipe-tab-label">{name ?? alias}</span>
      </button>)}
    </div>
    {arrow('next')}
  </div>;
}
