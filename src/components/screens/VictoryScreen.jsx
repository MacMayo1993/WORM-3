import { useGameStore } from '../../hooks/useGameStore.js';
import ModeArtwork from '../ui/ModeArtwork.jsx';
import { XpRunSummary } from '../../progression/ProgressWidgets.jsx';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import '../ui/arcadeTheme.css';
import { VICTORY } from '../../utils/constants.js';
import {
  UI_FONT, DISPLAY_FONT, UI_GOLD, UI_MOSS, UI_MOSS_LIGHT,
 TEXT_XS, Z,
  ARCADE_INK, ARCADE_MUTED, ARCADE_CARD, ARCADE_LINE, ARCADE_LINE_SOFT, ARCADE_CARD_SHADOW } from '../../utils/uiTheme.js';
import { arcadeModeVars } from '../../utils/arcadeTheme.js';
import { computeStars, getLevelPar, nextFlipStar } from '../../levels/scoring.js';
import { flipClearRecords, flipFreeplayRecords, nextStarLine } from './flipClearRecords.js';
import { SCENE_NAMES } from './flipLevelMapLayout.js';
import './flipClearCard.css';
import { prefersReducedMotion } from '../../utils/device.js';

// ─── Reward beat timings ──────────────────────────────────────────────────────
// The stars are the payoff for the run, so they arrive one at a time rather than
// all at once: panel settles, then star, beat, star, beat, star, then the
// verdict. Every genre-standard results screen sequences this reveal; landing
// all three in the same frame throws the reward away.
const STAR_DELAY_BASE = 0.35; // s — after the panel has finished rising
const STAR_DELAY_STEP = 0.26; // s — between consecutive stars
const COUNT_UP_MS = 420;

/**
 * Counts `target` up from zero once on mount, so Moves/Time read as earned
 * rather than printed. Returns the final value immediately under reduced
 * motion, and for anything non-numeric.
 */
function useCountUp(target, durationMs = COUNT_UP_MS) {
  const numeric = typeof target === 'number' && Number.isFinite(target);
  const [value, setValue] = useState(() => (numeric && !prefersReducedMotion() ? 0 : target));
  const rafRef = useRef(0);

  useEffect(() => {
    if (!numeric || prefersReducedMotion()) {
      setValue(target);
      return undefined;
    }
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / durationMs);
      // Ease-out so the number decelerates into its final value.
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, durationMs, numeric]);

  return value;
}

/** One stat tile's value, counted up and then formatted for display. */
const CountUpValue = ({ value, format }) => {
  const shown = useCountUp(value);
  return <>{format ? format(shown) : shown}</>;
};

/**
 * VictoryScreen — themed to match the demo "STEP COMPLETE" beat: a warm dark
 * backdrop (no black, no neon), a cream Bungee title with a soft drop shadow, a
 * gold all-caps subtitle, and green pill actions. Per-win accents are warm, not
 * neon. The standalone Sudokube victory was removed.
 */

// ─── STEP COMPLETE palette ─────────────────────────────────────────────────────
// This treatment is now the shared NIGHT family in uiTheme.js; these aliases
// keep the local names readable while there is a single source of truth.
// The celebration wears the mode carousel's arcade look: translucent graph
// paper over the solved cube, an ivory card, and dark ink. Gold and green are
// deepened so they still read as text on cream.
const BG_RADIAL = 'radial-gradient(ellipse at 50% 45%, rgba(255,253,245,0.85), transparent 72%) 0 0 / 100% 100%, '
  + 'linear-gradient(rgba(207,205,191,0.40) 1px, transparent 1px) 0 0 / 30px 30px, '
  + 'linear-gradient(90deg, rgba(207,205,191,0.40) 1px, transparent 1px) 0 0 / 30px 30px, rgba(248,244,232,0.84)';
const INK_CREAM = ARCADE_INK;
const GOLD = '#a87400';
const CREAM_SOFT = ARCADE_MUTED;
const GREEN_LIGHT = '#2f6e2c';
const TITLE_SHADOW = 'none';
const WARM_PANEL = '#f7f2e3';
const WARM_BORDER = ARCADE_LINE_SOFT;

const VictoryScreen = ({
  winType,
  moves,
  time,
  onContinue,
  onNewGame,
  currentLevel = null,
  levelData = null,
  onNextLevel = null,
  hasNextLevel = false,
  onMainMenu = null
}) => {
  const [showConfetti] = useState(true);

  // Warm celebratory confetti — no neon cyan / magenta.
  // The celebration palette is the shared theme plus three warm accents that
  // exist only here; the tokens carry the ones that are the theme.
  const CONFETTI_COLORS = [UI_GOLD, UI_MOSS_LIGHT, UI_MOSS, '#e0b25c', '#d98a3d', '#2774ad', '#c94f3d'];
  const confettiParticles = useMemo(() => {
    const count = 35;
    return Array.from({ length: count }).map((_, i) => {
      const phi = i * 137.508; // golden-angle spread avoids clumping
      return {
        id: i,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        left: `${((phi % 360) / 360) * 100}%`,
        width: 6 + (i % 4) * 3,
        height: i % 5 === 0 ? 14 : i % 3 === 0 ? 8 : 10,
        radius: i % 3 === 0 ? '50%' : i % 4 === 0 ? '2px' : '0',
        duration: 2.2 + (i % 9) * 0.35,
        delay: (i * 0.08) % 2.5,
      };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winType]);

  const wormParticles = useMemo(() => (
    Array.from({ length: 32 }).map((_, i) => ({
      id: i,
      left: `${((i * 137.508) % 360 / 360) * 100}%`,
      duration: 2.2 + (i % 7) * 0.4,
      delay: (i * 0.09) % 2,
    }))
  ), []);

  const formatTime = (s) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const levelWinMessage = levelData?.winMessage;
  const isCampaignFinale = Boolean(currentLevel && !hasNextLevel);

  // Golf-style scoring for authored chapters. Stars are computed the same way
  // ProgressManager records them, so the reward shown here matches what's saved.
  const isLevelWin = Boolean(currentLevel && levelData);
  const par = getLevelPar(levelData);
  const flipScored = levelData?.scoring === 'flips';
  const flips = useGameStore(s => s.flipRun?.flips ?? 0);
  const relapses = useGameStore(s => s.flipRun?.count ?? 0);
  const score = flipScored ? flips : moves;
  const previous = useGameStore(s => s.flipRun?.completion?.previous);
  const newBest = flipScored && (previous?.bestFlips == null || flips < previous.bestFlips ||
    (flips === previous.bestFlips && time < previous.bestFlipTime));
  const stars = isLevelWin ? computeStars(levelData, { moves, time, flips }) : 0;
  const underPar = par != null && typeof score === 'number' && score <= par;
  const starVerdict = flipScored && underPar ? (score < par ? 'Beat the target!' : 'Target met!') : stars >= 3 ? 'Under par!' : stars === 2 ? 'Nicely done' : 'Cleared';

  // Per-win theming — all share the warm STEP COMPLETE look; only the confetti
  // mascot glyph color shifts. Only classic and worm victories remain.
  const winConfig = {
    rubiks: {
      title: 'Cube solved',
      subtitle: 'Classic Victory',
      description: 'The Flip Cube is whole again.',
    },
    worm: {
      title: 'Wormhole solve',
      subtitle: 'Secret Achievement',
      description: 'Every face solved through wormholes.',
    },
  };

  // Flip Cube free play: the fewest flips on this size is its goal (flipFreeplayBest.js).
  const freeplay = useGameStore(s => (currentLevel ? null : s.flipRun?.completion?.freeplay ?? null));
  const flipCard = flipScored || !!freeplay;

  const config = flipScored
    // A Flip level's card names the level and its scene, like WORM Story's card,
    // instead of a generic "Cube solved" with a "Level N Complete" pill under it.
    ? { eyebrow: `Level ${currentLevel - 600}${SCENE_NAMES[levelData.background] ? ` · ${SCENE_NAMES[levelData.background]}` : ''}`,
      title: levelData.name, subtitle: 'Level complete', description: null }
    : freeplay ? { eyebrow: `Free play · ${freeplay.size}×${freeplay.size}`, title: 'Cube solved', description: null }
    : isCampaignFinale
    ? {
      title: 'Campaign Complete',
      subtitle: 'All Levels Cleared',
      description: 'Replay levels to improve your stars.',
    }
    : (winConfig[winType] || winConfig.rubiks);
  const description = flipCard ? config.description : (levelWinMessage || config.description);


  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      height: '100dvh',
      background: BG_RADIAL,
      backdropFilter: 'blur(6px)',
      WebkitBackdropFilter: 'blur(6px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: Z.CELEBRATION,
      ...arcadeModeVars('cube'),
      animation: 'vsFadeIn 0.45s ease-out',
      padding: 'max(16px, env(safe-area-inset-top, 0px)) 16px max(16px, env(safe-area-inset-bottom, 0px))',
      boxSizing: 'border-box'
    }}>
      {/* Confetti — non-worm wins */}
      {winType !== VICTORY.WORM && showConfetti && (
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
          {confettiParticles.map(p => (
            <div key={p.id} style={{
              position: 'absolute',
              width: `${p.width}px`,
              height: `${p.height}px`,
              background: p.color,
              left: p.left,
              top: '-20px',
              borderRadius: p.radius,
              animation: `vsConfettiFall ${p.duration}s linear infinite`,
              animationDelay: `${p.delay}s`,
            }} />
          ))}
        </div>
      )}

      {/* Worm particles for worm victory */}
      {winType === VICTORY.WORM && showConfetti && (
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
          {wormParticles.map(p => (
            <div key={p.id} style={{
              position: 'absolute',
              fontSize: '24px',
              left: p.left,
              top: '-40px',
              color: GREEN_LIGHT,
              animation: `vsWormWiggle ${p.duration}s linear infinite`,
              animationDelay: `${p.delay}s`,
            }}>◎</div>
          ))}
        </div>
      )}

      <div style={{
        position: 'relative',
        textAlign: 'center',
        maxWidth: '460px',
        width: '92%',
        padding: 'clamp(24px, 5vw, 36px)',
        maxHeight: 'calc(100dvh - 40px)',
        overflowY: 'auto',
        boxSizing: 'border-box',
        color: ARCADE_INK,
        background: ARCADE_CARD,
        border: `2px solid ${ARCADE_LINE}`,
        borderRadius: 24,
        boxShadow: ARCADE_CARD_SHADOW,
        animation: 'vsPanelRise 0.45s cubic-bezier(0.16,1,0.3,1)'
      }}>
        <ModeArtwork mode="success" className="screen-results-art" />

        {config.eyebrow && <small className="vs-eyebrow">{config.eyebrow}</small>}
        {/* Title */}
        <h1 style={{
          fontSize: 'clamp(28px, 7vw, 48px)',
          fontWeight: 400,
          margin: '0 0 14px 0',
          color: INK_CREAM,
          fontFamily: DISPLAY_FONT,
          lineHeight: 1.1,
          letterSpacing: '0.02em',
          textTransform: 'uppercase',
          textShadow: TITLE_SHADOW
        }}>
          {config.title}
        </h1>

        {/* Description */}
        {description && <p style={{
          fontSize: '13px',
          color: CREAM_SOFT,
          margin: '0 0 22px 0',
          lineHeight: 1.6,
          fontFamily: UI_FONT,
          fontWeight: 700,
          letterSpacing: '0.04em',
          textTransform: 'none'
        }}>
          {description}
        </p>}

        {/* Level indicator (a Flip level names itself in the eyebrow) */}
        {currentLevel && !flipScored && (
          <div style={{
            display: 'inline-block',
            marginBottom: '20px',
            padding: '7px 16px',
            background: WARM_PANEL,
            borderRadius: '999px',
            border: `1px solid ${WARM_BORDER}`
          }}>
            <span style={{
              fontSize: '11px',
              fontWeight: 700,
              color: GOLD,
              fontFamily: UI_FONT,
              textTransform: 'none',
              letterSpacing: '0.14em'
            }}>
              Level {currentLevel} Complete
            </span>
          </div>
        )}

        {/* Earned stars — the golf reward. Filled for stars earned this run. */}
        {isLevelWin && (
          <div style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '10px' }} aria-label={`${stars} of 3 stars`}>
              {[0, 1, 2].map((i) => {
                const earned = i < stars;
                return (
                  <span
                    key={i}
                    style={{
                      fontSize: '38px', lineHeight: 1,
                      color: earned ? '#f2b705' : ARCADE_LINE_SOFT,
                      textShadow: earned ? '0 2px 0 #354d3c' : 'none',
                      // Earned stars pop in one at a time; empty sockets are
                      // present from the first frame so the row never reflows.
                      transform: earned ? 'translateY(0)' : 'translateY(2px)',
                      display: 'inline-block',
                      animation: earned ? `vsStarPop 0.5s cubic-bezier(0.22, 1.4, 0.36, 1) ${STAR_DELAY_BASE + i * STAR_DELAY_STEP}s both` : 'none'
                    }}
                  >★</span>
                );
              })}
            </div>
            <div style={{
              marginTop: '7px', fontSize: TEXT_XS, fontWeight: 800, letterSpacing: '0.14em',
              textTransform: 'none', color: underPar ? GREEN_LIGHT : GOLD, fontFamily: UI_FONT,
              // Lands after the last star, so the verdict reads as the summary
              // of the reveal rather than racing it.
              animation: `vsVerdictIn 0.4s ease-out ${STAR_DELAY_BASE + 3 * STAR_DELAY_STEP}s both`
            }}>
              {starVerdict}
            </div>
          </div>
        )}

        {/* What this clear changed, then what the next star asks for. */}
        {flipScored && (
          <div className="flip-clear" style={{ animation: `vsVerdictIn 0.4s ease-out ${STAR_DELAY_BASE + 3 * STAR_DELAY_STEP + 0.15}s both` }}>
            <ul className="flip-clear-records" aria-label="Records">
              {flipClearRecords({ previous, stars, flips, newBest, relapses }).map(record => (
                <li key={record.id} className={`flip-clear-chip flip-clear-chip--${record.tone}`}>{record.label}</li>
              ))}
            </ul>
            <p className="flip-clear-next">{nextStarLine(nextFlipStar(levelData, flips), levelData.flipPar, flips)}</p>
          </div>
        )}
        {freeplay && (
          <div className="flip-clear">
            <ul className="flip-clear-records" aria-label="Records">
              {flipFreeplayRecords(freeplay).map(record => (
                <li key={record.id} className={`flip-clear-chip flip-clear-chip--${record.tone}`}>{record.label}</li>
              ))}
            </ul>
            <p className="flip-clear-next">{freeplay.flips === 0 ? 'Solved without a single flip.' : 'Fewer flips is the goal: try it with turns alone.'}</p>
          </div>
        )}
        {isCampaignFinale && (
          <p style={{
            fontSize: '12px', color: GOLD, margin: '-4px 0 20px', lineHeight: 1.5,
            fontFamily: UI_FONT, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'none',
          }}>
            {flipScored ? 'Every level can be replayed for more stars.' : 'Every chapter is available to replay for more stars.'}
          </p>
        )}

        {/* A flip level keeps its numbers and keys above the fold on a phone; the XP
            summary follows them. */}
        {!flipCard && <XpRunSummary mode="puzzle" />}

        {/* The numbers: one strip, as WORM's cards keep theirs. */}
        <dl className="vs-strip">
          {[
            ...(flipCard ? [{ label: 'Flips', value: freeplay ? freeplay.flips : score, highlight: underPar || !!freeplay?.newBest }]
              : [{ label: 'Moves', value: score, highlight: underPar }]),
            ...(par != null ? [{ label: flipScored ? 'Target' : 'Par', value: par }] : []),
            ...(freeplay?.best != null && !freeplay.newBest ? [{ label: 'Best', value: freeplay.best }] : []),
            // Counted in whole seconds, formatted on the way out, so the clock
            // rolls up rather than appearing already stopped.
            { label: 'Time', value: time, format: formatTime },
          ].map((stat) => (
            <div key={stat.label} data-highlight={stat.highlight || undefined}>
              <dt>{stat.label}</dt>
              <dd><CountUpValue value={stat.value} format={stat.format} /></dd>
            </div>
          ))}
        </dl>

        {/* Keys: one primary in the Cube face colour, then ivory keys. */}
        <div style={{ display: 'grid', gap: '12px', marginTop: '4px' }}>
          {hasNextLevel && onNextLevel ? (
            <button type="button" className="arcade-primary" onClick={onNextLevel} style={{ justifyContent: 'space-between', width: '100%' }}>
              Next level <span aria-hidden="true">→</span>
            </button>
          ) : (
            <button type="button" className="arcade-primary" onClick={onNewGame} style={{ justifyContent: 'space-between', width: '100%' }}>
              {currentLevel ? 'Retry level' : 'New puzzle'} <span aria-hidden="true">→</span>
            </button>
          )}
          <div style={{ display: 'flex', gap: '10px' }}>
            <button type="button" className="arcade-key" onClick={onContinue} style={{ flex: 1 }}>{flipScored ? 'Level map' : 'Keep playing'}</button>
            {hasNextLevel && onNextLevel && (
              <button type="button" className="arcade-key" onClick={onNewGame} style={{ flex: 1 }}>
                {currentLevel ? 'Retry level' : 'New puzzle'}
              </button>
            )}
          </div>
        </div>

        {flipCard && <div style={{ marginTop: '18px' }}><XpRunSummary mode="puzzle" /></div>}

        {/* Main Menu escape hatch */}
        {onMainMenu && (
          <button type="button" className="arcade-key" onClick={onMainMenu}
            style={{ marginTop: '14px', border: 0, boxShadow: 'none', background: 'transparent', textDecoration: 'underline', textDecorationColor: ARCADE_LINE, textUnderlineOffset: 4 }}>
            ← Main menu
          </button>
        )}


      </div>

      <style>{`
        @keyframes vsFadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes vsStarPop {
          0%   { opacity: 0; transform: scale(0.2) translateY(6px); }
          70%  { opacity: 1; transform: scale(1.18) translateY(0); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes vsVerdictIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes vsPanelRise { from { opacity: 0; transform: translateY(14px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
        @keyframes vsConfettiFall {
          0%   { transform: translateY(-20px) rotate(0deg) skewX(0deg); opacity: 1; }
          60%  { opacity: 1; }
          100% { transform: translateY(100vh) rotate(540deg) skewX(12deg); opacity: 0; }
        }
        @keyframes vsWormWiggle {
          0%   { transform: translateY(-40px) rotate(0deg) translateX(0px); opacity: 1; }
          25%  { transform: translateY(25vh) rotate(15deg) translateX(20px); opacity: 1; }
          50%  { transform: translateY(50vh) rotate(-15deg) translateX(-20px); opacity: 1; }
          75%  { transform: translateY(75vh) rotate(10deg) translateX(15px); opacity: 1; }
          100% { transform: translateY(100vh) rotate(0deg) translateX(0px); opacity: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          @keyframes vsConfettiFall { from {} to {} }
          @keyframes vsWormWiggle   { from {} to {} }
          @keyframes vsFadeIn       { from {} to {} }
          @keyframes vsPanelRise    { from {} to {} }
          /* Stars and the verdict still appear — they just appear at once,
             with no scale-up, rather than being sequenced. */
          @keyframes vsStarPop      { from { opacity: 1; } to { opacity: 1; } }
          @keyframes vsVerdictIn    { from { opacity: 1; } to { opacity: 1; } }
        }
      `}</style>
    </div>
  );
};

export default VictoryScreen;
