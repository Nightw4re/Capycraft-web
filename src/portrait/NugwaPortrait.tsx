import { useEffect, useRef, useState } from 'react';
import animated from '../../assets/nugwa-animated.png?no-inline';
import still from '../../assets/nugwa-seated.png?no-inline';
import { usePreferences } from '../PreferencesProvider';
import { distinctPlayerNames, type PortraitArrival } from './portraitAnimation';
import { portraitCast } from './portraitCast.mts';
import { stageHeight, stageWidth, type PortraitNameplate, type PortraitPlayer } from './portraitScene';
import { loadVisitorNames, playPortrait } from './playPortrait';
import { showcaseFormationIndex, showcaseSceneCount } from './showcaseScenes';
import './player-portrait.css';
import { followPageLink, playerProfilePath } from '../navigation';
import { PlayerHead } from '../players/PlayerList';

const bundledNames = portraitCast.map(({ name }) => name);

export function NugwaPortrait({ players, server, arrival, profileServer, profileServerForPlayer, showcasePlayers,
  onShowcaseSceneChange, bundledShowcase }: {
  players?: readonly string[];
  profileServer?: string;
  profileServerForPlayer?: (name: string) => string | undefined;
  server?: string;
  arrival?: PortraitArrival;
  showcasePlayers?: readonly string[];
  bundledShowcase?: PortraitPlayer;
  onShowcaseSceneChange?: (index: number) => void;
}) {
  const { text } = usePreferences();
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const webGLCanvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<'still' | 'canvas' | 'image'>('still');
  const [actor, setActor] = useState<{ name: string; fallback: boolean }>({
    name: bundledNames[0], fallback: false,
  });
  const [nameplates, setNameplates] = useState<PortraitNameplate[]>();
  const showcaseFallback = mode === 'image' && !!showcasePlayers;
  const shown = mode === 'canvas' ? actor : { name: showcasePlayers?.[0] ?? bundledNames[0], fallback: showcaseFallback };
  const formation = mode === 'canvas' ? nameplates : undefined;
  const label = mode === 'image' && !showcasePlayers ? text.portraitPlayers(bundledNames.join(', '))
    : formation?.length ? text.portraitPlayers([...new Set(formation.map(({ player }) => player))].join(', '))
      : shown.fallback ? text.portraitFallback(shown.name) : text.portraitCharacter(shown.name);

  function playerLink(name: string) {
    const alias = profileServerForPlayer?.(name) ?? profileServer;
    return alias ? <a href={playerProfilePath(alias, name)} onClick={followPageLink}>{name}</a> : name;
  }

  useEffect(() => {
    const container = stage.current;
    const element = canvas.current;
    const webGL = webGLCanvas.current;
    if (!container || !element || !webGL) return;

    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    let playback: AbortController | undefined;

    const showcase = showcasePlayers ? distinctPlayerNames(showcasePlayers) : undefined;
    let activeShowcaseIndex = 0;
    const syncMotion = () => {
      playback?.abort();
      setMode('still');
      const still = !motion.matches;
      if (still && !showcase) return;

      const controller = new AbortController();
      playback = controller;
      function showImage() {
        if (controller.signal.aborted) return;
        controller.abort();
        setMode(still && !showcase ? 'still' : 'image');
      }

      const start = async () => {
        const names = showcase ?? players ?? await loadVisitorNames(server, controller.signal);
        if (controller.signal.aborted) return;
        const sceneIndex = still && showcase && showcase.length > 1
          ? activeShowcaseIndex - activeShowcaseIndex % showcaseSceneCount + showcaseFormationIndex
          : activeShowcaseIndex;
        const loaded = await playPortrait(container, element, webGL, names, arrival, controller.signal, showImage,
          (name, fallback) => {
            if (controller.signal.aborted) return;
            setActor({ name, fallback });
          },
          { rotateRoster: players === undefined, showcaseIndex: showcase ? sceneIndex : undefined, still, bundledShowcase,
            onShowcaseFrame: (index, plates) => {
              if (controller.signal.aborted) return;
              activeShowcaseIndex = index;
              setNameplates(plates);
              onShowcaseSceneChange?.(index);
            } });
        if (!loaded || controller.signal.aborted) return;
        setMode('canvas');
      };
      void start().catch(showImage);
    };

    syncMotion();
    motion.addEventListener('change', syncMotion);
    return () => {
      playback?.abort();
      motion.removeEventListener('change', syncMotion);
    };
  }, [players, server, arrival, showcasePlayers, onShowcaseSceneChange, bundledShowcase]);

  return (
    <div className="player-portrait" ref={stage}>
      <div hidden={mode !== 'canvas'} role="img" aria-label={label}>
        <canvas ref={webGLCanvas} width={stageWidth} height={stageHeight} />
        <canvas ref={canvas} width={stageWidth} height={stageHeight} />
      </div>
      {showcaseFallback && <div className="player-portrait-placeholder" role="img" aria-label={label}>
        <PlayerHead key={shown.name} name={shown.name} skinSrc={bundledShowcase?.skin.href} />
      </div>}
      {mode !== 'canvas' && !showcasePlayers && (
        <picture>
          {mode === 'image' && <source media="(prefers-reduced-motion: no-preference)" srcSet={animated} />}
          <img src={still} width={stageWidth} height={stageHeight} alt={label} onError={() => {
            if (mode === 'image') setMode('still');
          }} />
        </picture>
      )}
      {formation ? <div className="player-portrait-labels">
        {formation.map(({ player, x, y }) => <span className="player-portrait-label" key={x} title={player}
          style={{ left: `${100 * x / stageWidth}%`, top: `${100 * y / stageHeight}%` }}>
          {playerLink(player)}
        </span>)}
      </div> : (showcasePlayers ? mode !== 'still' : mode !== 'image') && <span className="player-portrait-name">
        {playerLink(shown.name)}
        {shown.fallback && <small>{text.portraitSkinUnavailable}</small>}
      </span>}
    </div>
  );
}
