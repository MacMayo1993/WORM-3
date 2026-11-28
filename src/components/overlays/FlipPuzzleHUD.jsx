// src/components/overlays/FlipPuzzleHUD.jsx
// Flip Cube's play bar, for its levels and its free play: the flip score against
// the level's target (or the best on this size in free play), one clock for the
// next timed event (a relapse roll or the cube's own turn, flipHud.js), and icon
// keys for Hint and Check. It is the same ivory plastic as WORM's top dock, with
// 44 px keys, so it no longer wraps text links over the cube on a phone.
import React, { useEffect, useMemo, useState } from 'react';
import { useGameStore, selectEffectiveFlipCap } from '../../hooks/useGameStore.js';
import { scarredPairs, relapseEnabled, showingRelapseLesson } from '../../game/flipRelapse.js';
import { flipNextEvent, checkLabel } from '../../game/flipHud.js';
import { flipHint, hintLine } from '../../levels/flipHint.js';
import { flipCheckTiles } from '../../game/flipCheck.js';
import { flipFreeplayBest } from '../../levels/flipFreeplayBest.js';
import './flipPuzzleHUD.css';

const BulbIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z" /></svg>;
const CheckIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.6 2.6L16 9.6" /></svg>;
const NetIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z" /></svg>;

function EventClock({ event }) {
  if (!event) return null;
  const done = event.kind === 'turned';
  return <span className={`flip-hud-clock flip-hud-clock--${event.kind}`} role="timer" aria-label={event.aria}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      {done ? <path d="m7.5 12.5 3 3 6-6.5" /> : <circle className="flip-hud-clock-fill" cx="12" cy="12" r="9" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - event.fraction} />}
    </svg>
    {event.kind === 'relapse' && <small>Relapse</small>}
    <span>{event.label}</span>
  </span>;
}

export default function FlipPuzzleHUD({ level }) {
  const [hint, setHint] = useState(false);
  const run = useGameStore(s => s.flipRun);
  const lesson = useGameStore(showingRelapseLesson);
  const turning = useGameStore(s => !!s.pendingMove?.isCubeTurn);
  const relapseLive = useGameStore(s => relapseEnabled(s) && scarredPairs(s.cubies, s.size, selectEffectiveFlipCap(s))
    .some(p => !(s.flipRun.cooldowns[p.id] > s.flipRun.elapsed || s.flipRun.cooldowns[p.twinId] > s.flipRun.elapsed)));
  const cubies = useGameStore(s => s.cubies);
  const size = useGameStore(s => s.size);
  const cap = useGameStore(selectEffectiveFlipCap);
  const check = useGameStore(s => s.flipCheck);
  const shuffled = useGameStore(s => s.hasShuffled);
  // The next step of the level's own solution, from the board as it stands. It
  // follows every turn and flip while the hint is open (levels/flipHint.js).
  const step = useMemo(() => (hint && level ? flipHint(level, cubies, size, cap) : null), [hint, level, cubies, size, cap]);
  const wrong = useMemo(() => (check ? flipCheckTiles(cubies, size).length : 0), [check, cubies, size]);
  // Free play's number to beat: the fewest flips a solve has taken on this size.
  const best = useMemo(() => (level ? null : flipFreeplayBest(size)), [level, size]);
  useEffect(() => { useGameStore.setState({ flipHint: step }); }, [step]);
  useEffect(() => () => useGameStore.setState({ flipHint: null, flipCheck: false }), []);
  const event = flipNextEvent(run, level, { relapse: relapseLive || lesson, lesson, turning });
  const last = run.event && run.elapsed - run.event.at < 4000 ? run.event : null;
  const par = level?.flipPar;
  const over = par != null && run.flips > par;
  const goal = level ? (par != null ? `Target ${par}` : 'Try for zero flips') : best != null ? `Best ${best}` : 'Fewest flips wins';
  if (!level && !shuffled) return null;
  return <aside className="flip-hud" data-camera-avoid aria-label="Flip puzzle">
    <div className="flip-hud-bar">
      <div className={`flip-hud-score${over ? ' is-over' : ''}`}>
        <strong>Flips {run.flips}</strong>
        <small>{goal}</small>
      </div>
      <EventClock event={event} />
      <div className="flip-hud-keys">
        {level && <button type="button" className="flip-hud-key" aria-expanded={hint} aria-label={hint ? 'Hide hint' : 'Hint'}
          onClick={() => setHint(v => !v)}><BulbIcon /><span aria-hidden="true">Hint</span></button>}
        <button type="button" className="flip-hud-key" aria-pressed={check} aria-label={check ? `Check: ${checkLabel(wrong)}` : 'Check'}
          onClick={() => useGameStore.setState({ flipCheck: !check })}><CheckIcon />
          <span aria-hidden="true">{check ? checkLabel(wrong) : 'Check'}</span></button>
      </div>
    </div>
    {hint && <div className="flip-hud-panel">
      <p className="flip-hud-step">{hintLine(step)}</p>
      <p>{level.tutorial.tip}</p>
      <button type="button" className="flip-hud-key flip-hud-key--wide" aria-label="Open cube net"
        onClick={() => useGameStore.getState().setShowNetPanel(true)}><NetIcon /><span aria-hidden="true">Cube net</span></button>
    </div>}
    {lesson && <p className="flip-hud-note">Watch the cracked edge.</p>}
    <div role="status">{last && <p className="flip-hud-note">{last.hits.length === 1 ? 'Scarred pair flipped' : last.hits.length + ' scarred pairs flipped'} · {last.hits.map(hit => hit.from + ' ↔ ' + hit.to).join(', ')}</p>}</div>
  </aside>;
}
