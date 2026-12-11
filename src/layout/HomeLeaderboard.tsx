import { useEffect, useId, useState } from 'react';
import diamond from '../../assets/leaderboard-diamond.webp';
import goldIngot from '../../assets/leaderboard-gold-ingot.webp';
import ironIngot from '../../assets/leaderboard-iron-ingot.webp';
import { leaderboardCategories, leaderboardPath, readLeaderboardScores,
  type LeaderboardCategory, type LeaderboardScore } from '../leaderboard.mts';
import { followPageLink, playerProfilePath } from '../navigation';
import { PlayerHead } from '../players/PlayerList';
import { fetchPlayerProgress } from '../players/PlayerProgressPage';
import { usePreferences } from '../PreferencesProvider';
import { PlayerYuzuBadge } from './YuzuBadge';
import './home-leaderboard.css';

const rankIcons = [diamond, goldIngot, ironIngot];
const pendingBoards = new Map<string, ReturnType<typeof fetchPlayerProgress<LeaderboardScore[]>>>();

function requestBoard(server: string, category: LeaderboardCategory) {
  const query = new URLSearchParams({ server, category });
  const url = `${leaderboardPath}?${query}`;
  let pending = pendingBoards.get(url);
  if (!pending) {
    pending = fetchPlayerProgress(url, AbortSignal.timeout(30_000), readLeaderboardScores)
      .finally(() => pendingBoards.delete(url));
    pendingBoards.set(url, pending);
  }
  return pending;
}

function LeaderboardScores({ server, category, available }: { server: string; category: LeaderboardCategory; available: boolean }) {
  const { text, displayLanguage } = usePreferences();
  const headingId = useId();
  const [scores, setScores] = useState<LeaderboardScore[]>([]);

  useEffect(() => {
    if (!available) return;
    const request = new AbortController();
    void requestBoard(server, category).then(result => {
      if (!request.signal.aborted && result.status === 'ready') setScores(result.data);
    });
    return () => request.abort();
  }, [server, category, available]);

  const format = new Intl.NumberFormat(displayLanguage);

  return <section className="server-card-stats-panel" aria-labelledby={headingId}
    aria-description={category === 'quests' ? text.quest.completed : undefined}>
    <header className="server-card-stats-heading">
      <h4 id={headingId}>{text[category]}</h4>
    </header>
    <ol className="server-card-stats-rows home-leaderboard-scores" role="list">
      {rankIcons.map((icon, index) => {
        const score = scores[index];
        return <li key={icon}>
          <span className="home-leaderboard-place">{format.format(index + 1)}.</span>
          <img className="home-leaderboard-rank" src={icon} width={20} height={20} alt="" />
          {score ? <>
            <a href={playerProfilePath(server, score.player, category)} onClick={followPageLink} title={score.player}>
              <PlayerHead name={score.player} />
              <span className="home-leaderboard-player">{score.player}</span>
              <PlayerYuzuBadge server={server} name={score.player} />
            </a>
            <span className="home-leaderboard-score">{format.format(score.completed)}</span>
          </> : <span className="home-leaderboard-vacant">
            <span aria-hidden="true">—</span>
            <span className="online-player-sr">{text.leaderboardVacant}</span>
          </span>}
        </li>;
      })}
    </ol>
  </section>;
}

export function HomeLeaderboards({ server, tabs }: { server: string; tabs: readonly string[] }) {
  const { text } = usePreferences();
  return <div className="home-leaderboards" role="region" aria-label={text.leaderboard}>
    {leaderboardCategories.map(category => {
      const available = tabs.includes(category);
      return <LeaderboardScores key={`${server}/${category}/${available}`} server={server} category={category}
        available={available} />;
    })}
  </div>;
}
