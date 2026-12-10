import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { useSceneContentReady } from '../scene/SceneEntrance';
import { homeHighlightFactCopy, homeHighlightFacts } from './homeHighlightFacts';
import { PauseIcon, PlayIcon, StepIcon } from './PlayIcon';
import { siteUpdates } from '../locales/siteUpdates';
import { factScrollControls } from './factScrolling.mts';
import './info-panel.css';
import './home-highlight.css';

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

type FactPosition = {
  current: number;
  previous: number;
  step: -1 | 1;
};

function advanceFact({ current }: FactPosition, step: FactPosition['step']): FactPosition {
  const count = homeHighlightFacts.length;
  return { current: (current + step + count) % count, previous: current, step };
}

export function HomeHighlight() {
  const { language, text } = usePreferences();
  const sceneContentReady = useSceneContentReady();
  const [position, setPosition] = useState<FactPosition>({ current: 0, previous: -1, step: 1 });
  const [rotationEnabled, setRotationEnabled] = useState(() => !window.matchMedia(reducedMotionQuery).matches);
  const activeText = useRef<HTMLParagraphElement>(null);
  const [scroll, setScroll] = useState({ up: false, down: false });
  const copy = siteUpdates(language);
  const rotationLabel = rotationEnabled ? text.homeHighlightPause : text.homeHighlightPlay;

  useLayoutEffect(() => {
    const body = activeText.current;
    if (!body) return;
    body.scrollTop = 0;
    const update = () => setScroll(current => {
      const next = factScrollControls(body);
      return next.up === current.up && next.down === current.down ? current : next;
    });
    update();
    const resize = new ResizeObserver(update);
    resize.observe(body);
    if (body.firstElementChild) resize.observe(body.firstElementChild);
    body.addEventListener('scroll', update, { passive: true });
    return () => { resize.disconnect(); body.removeEventListener('scroll', update); };
  }, [position.current, language]);

  useEffect(() => {
    const motion = window.matchMedia(reducedMotionQuery);
    function respectReducedMotion() {
      if (motion.matches) setRotationEnabled(false);
    }
    motion.addEventListener('change', respectReducedMotion);
    return () => motion.removeEventListener('change', respectReducedMotion);
  }, []);

  function moveFact(step: FactPosition['step']) {
    setRotationEnabled(false);
    setPosition(current => advanceFact(current, step));
  }

  function scrollFact(direction: -1 | 1) {
    const body = activeText.current;
    if (!body) return;
    setRotationEnabled(false);
    body.scrollBy({ top: direction * Math.max(32, body.clientHeight * 0.6),
      behavior: matchMedia(reducedMotionQuery).matches ? 'instant' : 'smooth' });
  }

  function slideState(index: number) {
    if (index === position.current) return position.previous < 0 ? 'initial' : 'current';
    return index === position.previous ? 'previous' : 'hidden';
  }

  return (
    <section
      className="home-highlight"
      aria-labelledby="home-highlight-title"
      data-direction={position.step === 1 ? 'next' : 'previous'}
      onFocus={event => {
        if (event.target.matches(':focus-visible')) setRotationEnabled(false);
      }}
    >
      <header className="home-highlight-header">
        <div className="home-highlight-art" aria-hidden="true">
          {homeHighlightFacts.map(({ id, image }, index) => (
            <div key={id} className="home-highlight-slide" data-state={slideState(index)}>
              <img src={image.src} className={image.className} alt="" />
            </div>
          ))}
        </div>
        <div>
          <h1 id="home-highlight-title" className="panel-accent-heading">{text.homeHighlightTitle}</h1>
          <div className="home-highlight-controls">
            <button type="button" aria-label={text.homeHighlightPrevious} title={text.homeHighlightPrevious} onClick={() => moveFact(-1)}>
              <StepIcon direction="previous" />
            </button>
            <button type="button" aria-label={text.homeHighlightNext} title={text.homeHighlightNext} onClick={() => moveFact(1)}>
              <StepIcon direction="next" />
            </button>
            <button className="home-highlight-rotation" type="button" aria-label={rotationLabel} title={rotationLabel}
              data-rotating={rotationEnabled && sceneContentReady}
              onClick={() => setRotationEnabled(enabled => !enabled)}>
              <svg className="home-highlight-progress" viewBox="0 0 44 44" aria-hidden="true">
                <path className="home-highlight-progress-track" d="M22 4H40V40H4V4Z" />
                <path key={position.current} className="home-highlight-progress-fill" d="M22 4H40V40H4V4Z" pathLength="100"
                  onAnimationEnd={() => setPosition(current => advanceFact(current, 1))} />
              </svg>
              {rotationEnabled ? <PauseIcon /> : <PlayIcon />}
            </button>
          </div>
        </div>
      </header>
      <div className="home-highlight-fact-area">
        <div className="home-highlight-facts" aria-live={rotationEnabled ? 'off' : 'polite'} aria-atomic="true">
        {homeHighlightFacts.map((fact, index) => {
          const { title, body } = homeHighlightFactCopy(fact, language);
          return <div key={fact.id} className="home-highlight-slide" data-state={slideState(index)}
            aria-hidden={index !== position.current}>
            <h2>{title}</h2>
            <p ref={index === position.current ? activeText : undefined}
              tabIndex={index === position.current ? 0 : undefined}><span>{body}</span></p>
          </div>;
        })}
        </div>
        {(scroll.up || scroll.down) && <div className="home-highlight-controls home-highlight-scroll">
          {([-1, 1] as const).map(direction => <button key={direction} type="button" disabled={direction === -1 ? !scroll.up : !scroll.down}
            aria-label={direction === -1 ? copy.scrollUp : copy.scrollDown} onClick={() => scrollFact(direction)}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d={direction === -1 ? 'm5 12 5-5 5 5' : 'm5 8 5 5 5-5'} />
            </svg>
          </button>)}
        </div>}
      </div>
    </section>
  );
}
