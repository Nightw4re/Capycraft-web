import { Fragment, useId, useState, type ReactNode } from 'react';
import copyIcon from '../../assets/pixel-copy-papers.png';
import { useNotifications } from '../notifications/Notifications';
import { usePreferences } from '../PreferencesProvider';
import type { StandardLanguage } from '../preferences';
import type { ServerPerformance, ServerStatus } from '../serverDirectoryTypes';
import { formatWorldAge } from './worldAge.mts';
import { siteUpdates } from '../locales/siteUpdates';
import { parseMinecraftMotd } from './minecraftMotd';
import { followPageLink } from '../navigation';
import { ServerIcon } from './ServerIcon';
import { ServerHint, StatusDot } from './StatusDot';
import './server-card.css';

export type MinecraftServer = {
  name: string;
  alias?: string;
  logo?: string;
  motd?: string;
  address?: string;
  players?: { current?: number; lastKnown?: number; max?: number };
  /** Omits the uptime statistic for a source that never reports it. */
  uptimeUnavailable?: boolean;
  uptimeMinutes?: number;
  totalUptimeMinutes?: number;
  worldGameTimeTicks?: number;
  performance?: ServerPerformance;
  status?: ServerStatus;
  lastSeenAt?: number;
  modpack?: string;
};

const unavailableStat = '—';

const tickPerformanceHelp = {
  lv: 'MSPT ir vidējais viena spēles takts apstrādes laiks. Vērtība p95 rāda, ka 95 % mērīto taktu ilga ne vairāk par šo laiku. Pie 20 TPS serverim ir 50 ms vienas takts apstrādei.',
  cs: 'MSPT je průměrný čas zpracování jednoho ticku. Hodnota p95 říká, že 95 % měřených ticků trvalo nejvýš tolik. Pro běžných 20 TPS má server 50 ms na každý tick.',
  en: 'MSPT is the average processing time per tick. The p95 is the time that 95% of sampled ticks took at most. At the standard 20 TPS, the server has 50 ms per tick.',
  de: 'MSPT ist die durchschnittliche Verarbeitungszeit pro Tick. 95 % der gemessenen Ticks dauerten höchstens so lange wie der p95-Wert. Bei 20 TPS stehen pro Tick 50 ms zur Verfügung.',
  es: 'MSPT es el tiempo medio de procesamiento por tick. El 95 % de los ticks medidos tardó como máximo el valor p95. A 20 TPS hay 50 ms disponibles por tick.',
  fr: 'Le MSPT mesure le temps de traitement moyen par tick. 95 % des ticks mesurés ont duré au plus la valeur p95. À 20 TPS, le serveur dispose de 50 ms par tick.',
  ja: 'MSPT は 1 ティックあたりの平均処理時間です。測定したティックの 95% は p95 の値以下でした。通常の 20 TPS では、1 ティックに使える時間は 50 ms です。',
  uk: 'MSPT — середній час обробки одного тіку. Тривалість 95 % виміряних тіків не перевищувала значення p95. За стандартних 20 TPS на один тік припадає 50 мс.',
} satisfies Record<StandardLanguage, string>;

function formatDuration(value: number, language: StandardLanguage) {
  const format = (amount: number, unit: 'day' | 'hour' | 'minute') =>
    new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'narrow' }).format(amount);
  return value < 1440
    ? `${format(Math.floor(value / 60), 'hour')} ${format(value % 60, 'minute')}`
    : `${format(Math.floor(value / 1440), 'day')} ${format(Math.floor(value / 60) % 24, 'hour')}`;
}

export function ServerCard({ server, titleHref, active, children, details, compact = false }: {
  server: MinecraftServer; titleHref?: string; active?: boolean; children?: ReactNode; compact?: boolean;
  details?: { label: string; expanded: boolean; onToggle: () => void; content: ReactNode };
}) {
  const { displayLanguage: language, language: siteLanguage, text } = usePreferences();
  const [opened, setOpened] = useState(false);
  const [informationExpanded, setInformationExpanded] = useState(false);
  if (details?.expanded && !opened) setOpened(true);
  const { address, motd, name, players, uptimeMinutes, totalUptimeMinutes, worldGameTimeTicks,
    performance, status, lastSeenAt, modpack } = server;
  const nameId = useId();
  const notify = useNotifications();
  const formatNumber = new Intl.NumberFormat(language);
  const formatMetric = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const copyLabel = text.copyServerAddress(name);
  const motdParts = motd ? parseMinecraftMotd(motd) : [];
  const showDescription = !compact && motdParts.some(part => part.text.trim());
  const showModpack = !compact && !!modpack;
  const expanded = details?.expanded ?? informationExpanded;
  const logo = <ServerIcon className="server-card-logo-art" src={server.logo} size={44} />;
  const lastSeen = lastSeenAt !== undefined && (status === 'offline' || status === 'unavailable') ? new Date(lastSeenAt) : undefined;
  const displayedUptime = totalUptimeMinutes ?? uptimeMinutes;
  const displayedPlayers = players?.current ?? (compact ? undefined : players?.lastKnown);
  const Heading = compact ? 'h2' : 'h3';
  const worldAge = worldGameTimeTicks === undefined ? undefined : formatWorldAge(worldGameTimeTicks, language);
  const { worldAge: worldAgeLabel, totalOnline } = siteUpdates(siteLanguage);
  const uptimeLabel = totalUptimeMinutes === undefined ? text.serverUptime : totalOnline;
  const metrics = status === 'ready' ? performance : undefined;
  const metric = (value: number | undefined, unit = '') =>
    value === undefined ? unavailableStat : formatMetric.format(value) + unit;

  async function copyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      notify(text.addressCopied(address), 'success');
    } catch {
      notify(text.addressCopyFailed, 'error');
    }
  }

  return (
    <article className="server-card" data-compact={compact || undefined} aria-labelledby={nameId}>
      <div className="server-card-header">
        {address ? (
          <button className="server-card-logo" type="button" aria-label={copyLabel} title={copyLabel} onClick={copyAddress}>
            {logo}
            <span className="server-card-logo-copy" aria-hidden="true">
              <img src={copyIcon} width={24} height={24} alt="" loading="lazy" />
            </span>
          </button>
        ) : <span className="server-card-logo">{logo}</span>}
        <div className="server-card-heading">
          <div className="server-card-title">
            {status && <StatusDot status={status} label={text.serverStatusLabel} statusText={text.serverStatus[status]}
              details={lastSeen && <>{text.serverLastSeen}{' '}
                <time dateTime={lastSeen.toISOString()}>{new Intl.DateTimeFormat(language, {
                  dateStyle: 'short', timeStyle: 'short',
                }).format(lastSeen)}</time>
              </>} />}
            <Heading id={nameId}>{titleHref
              ? <a href={titleHref} onClick={followPageLink} aria-current={active ? 'true' : undefined}>{name}</a>
              : name}</Heading>
            <button className="server-card-disclosure" type="button"
              aria-label={details?.label ?? `${name} · ${text.information}`}
              title={text.information} aria-expanded={expanded} aria-controls={nameId + '-details'}
              onClick={details?.onToggle ?? (() => setInformationExpanded(current => !current))} />
          </div>
          {showDescription && <p className="server-card-motd">
            {motdParts.map(part => <span key={part.start} style={part.style}>{part.text}</span>)}
          </p>}
          {showModpack && <p className="server-card-modpack"><span>{text.serverModpack}</span> {modpack}</p>}
        </div>
      </div>

      {address && <div className="server-card-connection" role="group" aria-labelledby={nameId + '-address'}>
        <span className="server-card-address-label" id={nameId + '-address'}>{text.serverAddress}</span>
        <div className="server-card-address">
          <code dir="ltr">
            <span>{address.split(/(?<=[.:])/).map((part, index) => (
              <Fragment key={index}>{index > 0 && <wbr />}{part}</Fragment>
            ))}</span>
          </code>
          <button className="server-card-copy" type="button" aria-label={copyLabel} title={copyLabel} onClick={copyAddress}>
            <img src={copyIcon} width={24} height={24} alt="" loading="lazy" />
          </button>
        </div>
      </div>}
      {children}
      <div className="server-card-details" id={nameId + '-details'} hidden={!expanded}>
        {expanded && (
          <dl className="server-card-stats" data-grid={!compact || undefined}>
            <div>
              <dt title={compact ? undefined : text.serverPlayers}>{text.serverPlayers}</dt>
              <dd>{displayedPlayers === undefined ? unavailableStat : formatNumber.format(displayedPlayers)}
                {players?.max !== undefined && ` / ${formatNumber.format(players.max)}`}</dd>
            </div>
            {!compact && !server.uptimeUnavailable && <div>
              <dt title={uptimeLabel}>{uptimeLabel}</dt>
              <dd>{displayedUptime === undefined ? unavailableStat : formatDuration(displayedUptime, language)}</dd>
            </div>}
            {!compact && !server.uptimeUnavailable && <>
              <div>
                <dt title={worldAgeLabel}>{worldAgeLabel}</dt>
                <dd data-world-ticks={worldGameTimeTicks}>{worldAge ? <ServerHint className="server-card-world-age"
                  label={worldAge.compact} description={worldAge.precise}>{worldAge.compact}</ServerHint> : unavailableStat}</dd>
              </div>
              <div><dt>TPS</dt><dd>{metric(metrics?.tps)}</dd></div>
              <div><dt>MSPT</dt><dd>{metric(metrics?.mspt, ' ms')}</dd></div>
              <div className="server-card-p95">
                <dt>MSPT p95</dt><dd>{metric(metrics?.msptP95, ' ms')}</dd>
                <dd><details className="server-card-performance-help">
                  <summary aria-label={`${text.information} · MSPT p95`}>?</summary>
                  <p>{tickPerformanceHelp[language]}</p>
                </details></dd>
              </div>
            </>}
          </dl>
        )}
        {details && (opened || expanded) && details.content}
      </div>
    </article>
  );
}
