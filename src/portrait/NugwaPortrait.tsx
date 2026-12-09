import { useEffect, useRef, useState } from 'react';
import animated from '../../assets/nugwa-animated.png?no-inline';
import still from '../../assets/nugwa-seated.png?no-inline';
import { usePreferences } from '../PreferencesProvider';
import { distinctPlayerNames, type PortraitArrival } from './portraitAnimation';
import { portraitCast } from './portraitCast';
import { stageHeight, stageWidth } from './portraitScene';
import { loadVisitorNames, playPortrait } from './playPortrait';
import './player-portrait.css';
import { followPageLink, playerProfilePath } from '../navigation';

const bundledNames = portraitCast.map(({ name }) => name);

export function NugwaPortrait({ players, server, arrival, profileServer, profileServerForPlayer, showcasePlayers }: {
  players?: readonly string[];
  profileServer?: string;
  profileServerForPlayer?: (name: string) => string | undefined;
  server?: string;
  arrival?: PortraitArrival;
  showcasePlayers?: readonly string[];
}) {
  const { text } = usePreferences();
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const webGLCanvas = useRef<HTMLCanvasElement>(null);
  const outgoingCanvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<'still' | 'canvas' | 'image'>('still');
  const [actor, setActor] = useState<{ name: string; fallback: boolean; previous?: string }>({
    name: bundledNames[0], fallback: false,
  });
  const shown = mode === 'canvas' ? actor : { name: bundledNames[0], fallback: false };
  const shownServer = profileServerForPlayer?.(shown.name) ?? profileServer;
  const label = mode === 'image' ? text.portraitPlayers(bundledNames.join(', '))
    : shown.fallback ? text.portraitFallback(shown.name) : text.portraitCharacter(shown.name);

  useEffect(() => {
    const container = stage.current;
    const element = canvas.current;
    const webGL = webGLCanvas.current;
    if (!container || !element || !webGL) return;

    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    let playback: AbortController | undefined;

    const showcase = showcasePlayers ? distinctPlayerNames(['nugwa', ...showcasePlayers]) : undefined;
    if (showcase) {
      for (let index = showcase.length - 1; index > 0; index--) {
        const other = Math.floor(Math.random() * (index + 1));
        [showcase[index], showcase[other]] = [showcase[other], showcase[index]];
      }
    }

    const syncMotion = () => {
      playback?.abort();
      setMode('still');
      const still = !motion.matches;
      if (still && !showcase) return;

      const controller = new AbortController();
      playback = controller;
      let lastName: string | undefined;
      function showImage() {
        if (controller.signal.aborted) return;
        controller.abort();
        setMode(still ? 'still' : 'image');
      }

      const start = async () => {
        const names = showcase ?? players ?? await loadVisitorNames(server, controller.signal);
        if (controller.signal.aborted) return;
        const loaded = await playPortrait(container, element, webGL, names, arrival, controller.signal, showImage,
          (name, fallback) => {
            if (controller.signal.aborted) return;
            setActor({ name, fallback, previous: showcase && !still ? lastName : undefined });
            lastName = name;
          },
          { rotateRoster: players === undefined, showcase: !!showcase, still,
            outgoingCanvas: outgoingCanvas.current ?? undefined });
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
  }, [players, server, arrival, showcasePlayers]);

  return (
    <div className="player-portrait" ref={stage}>
      <div hidden={mode !== 'canvas'} role="img" aria-label={label}>
        <canvas ref={webGLCanvas} width={stageWidth} height={stageHeight} />
        <canvas ref={canvas} width={stageWidth} height={stageHeight} />
      </div>
      {showcasePlayers && <canvas ref={outgoingCanvas} className="player-portrait-outgoing" aria-hidden="true"
        hidden={mode !== 'canvas'} width={stageWidth} height={stageHeight} />}
      {mode !== 'canvas' && (
        <picture>
          {mode === 'image' && <source media="(prefers-reduced-motion: no-preference)" srcSet={animated} />}
          <img src={still} width={stageWidth} height={stageHeight} alt={label} onError={() => {
            if (mode === 'image') setMode('still');
          }} />
        </picture>
      )}
      {mode === 'canvas' && actor.previous && <span key={`out-${actor.previous}`} className="player-portrait-name"
        data-leaving aria-hidden="true">{actor.previous}</span>}
      {mode !== 'image' && <span key={shown.name} className="player-portrait-name"
        data-entering={mode === 'canvas' && !!actor.previous || undefined}>
        {shownServer ? <a href={playerProfilePath(shownServer, shown.name)} onClick={followPageLink}>{shown.name}</a> : shown.name}
        {shown.fallback && <small>{text.portraitSkinUnavailable}</small>}
      </span>}
    </div>
  );
}
