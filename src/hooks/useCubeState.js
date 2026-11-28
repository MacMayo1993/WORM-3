import { flipCheckpoint, flipFreeplayActive, flipSession, notePlayerFlip, showingRelapseLesson } from '../game/flipRelapse.js';
import { currentExplosion } from '../worm/wormExpansion.js';
/**
 * useCubeState Hook
 *
 * Manages cube state, rotations, flips, and related operations.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useGameStore, selectEffectiveFlipCap, MAX_UNDO_HISTORY } from './useGameStore.js';
import { makeCubies } from '../game/cubeState.js';
import { applyTileMove, rotateAlignedSlice } from '../game/tileOrientation.js';
import { recordHomeAlignments } from '../3d/tileHomeAlignment.js';
import { flipStickerPair, canFlipStickerPair, findAntipodalStickerByGrid } from '../game/manifoldLogic.js';
import { getManifoldMap } from '../game/manifoldMapStore.js';
import { healSticker as healStickerState } from '../game/cubeState.js';
import { getStickerWorldPos, getManifoldGridId } from '../game/coordinates.js';
import { feel } from '../utils/feel.js';
import { ANTIPODAL_COLOR } from '../utils/constants.js';
import { resolveColors } from '../utils/colorSchemes.js';
import { isInRefractory, markFlipped, clearRefractory } from '../game/refractoryMap.js';
import { pruneExpiredFx } from '../utils/transientFx.js';

/**
 * Should this flip be held back to show the antipodal pair highlight first?
 *
 * Pulled out as a pure function because the invariant is easy to break and the
 * breakage is silent: the interception hands off to a timer that calls
 * flipSticker again, and `hasFlippedOnce` is only set true by the setState at
 * the very end of that second call. So the re-entrant call still observes
 * `hasFlippedOnce === false`. Without `alreadyIntercepted`, it re-intercepts,
 * re-arms the timer, and the first flip of a fresh profile never lands at all.
 *
 * @param {boolean} hasFlippedOnce     player has completed a flip before
 * @param {boolean} alreadyIntercepted the highlight beat has already been shown
 * @param {boolean} hasPair            the sticker resolved to an antipodal partner
 */
export function shouldInterceptFirstFlip(hasFlippedOnce, alreadyIntercepted, hasPair) {
  return !hasFlippedOnce && !alreadyIntercepted && hasPair;
}

/**
 * Hook for cube state management
 */
export function useCubeState() {
  const size = useGameStore((state) => state.size);
  const cubies = useGameStore((state) => state.cubies);
  const rotationEpoch = useGameStore((state) => state.rotationEpoch);
  const setCubies = useGameStore((state) => state.setCubies);
  const setRotatedCubies = useGameStore((state) => state.setRotatedCubies);
  const setSize = useGameStore((state) => state.setSize);
  const settings = useGameStore((state) => state.settings);
  const explosionT = useGameStore((state) => state.explosionT);

  const setHasShuffled = useGameStore((state) => state.setHasShuffled);
  const resetGame = useGameStore((state) => state.resetGame);
  const clearHistory = useGameStore((state) => state.clearHistory);

  const hasFlippedOnce = useGameStore((state) => state.hasFlippedOnce);
  const setShowFirstFlipTutorial = useGameStore((state) => state.setShowFirstFlipTutorial);

  // Refs for accessing current state in callbacks
  const cubiesRef = useRef(cubies);
  cubiesRef.current = cubies;
  const explosionTRef = useRef(explosionT);
  explosionTRef.current = explosionT;

  const resolvedColors = useMemo(() => resolveColors(settings, settings.biomeMode?.faceAssignment), [settings]);
  const resolvedColorsRef = useRef(resolvedColors);
  resolvedColorsRef.current = resolvedColors;

  // Manifold map comes from the single shared owner (manifoldMapStore), keyed on
  // (size, rotationEpoch). It only rebuilds when cube geometry changes (rotations/size),
  // never on sticker flips, and returns a fresh Map reference whenever the epoch advances
  // so memoized prop consumers re-render — while staying reference-stable across flips.
  const manifoldMap = useMemo(() => {
    if (!cubies || cubies.length !== size) return new Map();
    return getManifoldMap(cubies, size, rotationEpoch);
  }, [cubies, size, rotationEpoch]);

  // Calculate metrics. Only surface cubies carry stickers, so skip the fully-interior
  // cubies entirely instead of walking the whole n³ lattice — this memo recomputes on
  // every cubies change, including the high-frequency chaos/worm flip stream.
  const metrics = useMemo(() => {
    let flips = 0,
      wormholes = 0,
      off = 0,
      total = 0;
    const last = size - 1;
    for (let x = 0; x < size; x++) {
      const onXFace = x === 0 || x === last;
      for (let y = 0; y < size; y++) {
        const onYFace = y === 0 || y === last;
        for (let z = 0; z < size; z++) {
          if (!onXFace && !onYFace && z !== 0 && z !== last) continue; // interior: no stickers
          const stickers = cubies[x][y][z].stickers;
          for (const k in stickers) {
            const s = stickers[k];
            flips += s.flips || 0;
            total++;
            if (s.curr !== s.orig) off++;
            if (s.flips > 0 && s.curr !== s.orig) wormholes++;
          }
        }
      }
    }
    return { flips, wormholes, entropy: total ? Math.round((off / total) * 100) : 0 };
  }, [cubies, size]);

  // Get rotation direction for sticker
  const getRotationForDir = useCallback((dir) => {
    switch (dir) {
      case 'PX': return [0, Math.PI / 2, 0];
      case 'NX': return [0, -Math.PI / 2, 0];
      case 'PY': return [-Math.PI / 2, 0, 0];
      case 'NY': return [Math.PI / 2, 0, 0];
      case 'PZ': return [0, 0, 0];
      case 'NZ': return [0, Math.PI, 0];
      default: return [0, 0, 0];
    }
  }, []);

  // Apply rotation to cubies — single atomic setState (1 re-render instead of 3)
  const rotateSlice = useCallback((axis, sliceIndex, dir) => {
    feel('cubeTurn', { combo: sliceIndex });
    useGameStore.setState((state) => {
      const result = recordHomeAlignments(applyTileMove(state.cubies, size, { axis, sliceIndex, dir }));
      return {
        cubies: result.cubies,
        rotationEpoch: state.rotationEpoch + 1,
        lastRotation: { axis, sliceIndex, dir },
        moves: state.moves + 1,
        moveHistory: [...state.moveHistory, { ...flipCheckpoint(state), type: 'rotation', axis, dir, sliceIndex, orientationResets: result.orientationResets, timestamp: Date.now() }].slice(-MAX_UNDO_HISTORY),
      };
    });
  }, [size]);

  // Pending first-flip highlight timer — when the player's very first flip is
  // intercepted, the highlight rings + tether are shown for 800ms before the
  // actual flip executes, so they see both linked tiles light up first.
  const firstFlipTimerRef = useRef(null);
  // Set once the pair-highlight beat has been shown, so the re-entrant call that
  // actually performs the flip skips the interception instead of re-arming it.
  const firstFlipInterceptedRef = useRef(false);
  useEffect(() => () => { if (firstFlipTimerRef.current) clearTimeout(firstFlipTimerRef.current); }, []);

  // Flip sticker pair
  const flipSticker = useCallback((pos, dirKey) => {
    // Block taps while the first-flip highlight is showing
    const live = useGameStore.getState();
    if (firstFlipTimerRef.current || showingRelapseLesson(live) || (flipSession(live) && (live.animState || live.victory || !live.hasShuffled))) return;

    // Refractory period — tile can't flip again within 7 seconds
    if (!flipSession(live) && isInRefractory(pos.x, pos.y, pos.z, dirKey)) return;

    const currentCubies = live.cubies;
    const currentSize = currentCubies.length;
    const currentExplosionT = currentExplosion(useGameStore.getState());
    // Re-use the manifold map already computed by useMemo — sticker flips don't
    // change cube geometry so the cached map is always valid here.
    const currentManifoldMap = getManifoldMap(currentCubies, currentSize, live.rotationEpoch);
    const sticker = currentCubies[pos.x]?.[pos.y]?.[pos.z]?.stickers?.[dirKey];

    if (!sticker || (flipSession(live) && live.flipRun.cooldowns[getManifoldGridId(sticker, currentSize)] > live.flipRun.elapsed)) return;

    // ── Burnt-out pair guard ──────────────────────────────────────────────
    // The cap in force, not the standard-play constant: a Disparity session
    // grants 3/8/13/20 flips of life, and the health bar the player is reading
    // is drawn against that same number.
    //
    // Everything below this line is unconditional — it charges a move, pushes an
    // undo entry and fires the full flip feedback (pop, glow, haptic, audio). So
    // a dead pair has to bail HERE; letting it through told the player "that
    // worked" while the board never moved, and left an un-undoable entry in the
    // history. The refusal gets its own beat so the tile still answers the tap.
    const flipCap = selectEffectiveFlipCap(useGameStore.getState());
    if (sticker && !canFlipStickerPair(currentCubies, currentSize, pos.x, pos.y, pos.z, dirKey, currentManifoldMap, flipCap)) {
      feel('tunnelSnap');
      return;
    }

    // ── First-flip interception ───────────────────────────────────────────
    // Before the very first flip, show the antipodal pair highlight for 800ms
    // so the player sees both linked tiles light up before the flip fires.
    // See shouldInterceptFirstFlip for why the one-shot ref is load-bearing.
    const firstLessonTap = live.currentLevel === 601 && live.flipRun.flips === 0;
    if (shouldInterceptFirstFlip(hasFlippedOnce && !firstLessonTap, firstFlipInterceptedRef.current, !!sticker)) {
      const antipodalLoc = findAntipodalStickerByGrid(currentManifoldMap, sticker, currentSize);
      if (antipodalLoc) {
        const antSticker = currentCubies[antipodalLoc.x]?.[antipodalLoc.y]?.[antipodalLoc.z]?.stickers?.[antipodalLoc.dirKey];
        useGameStore.getState().setFirstFlipHighlightPair({
          source: { x: pos.x, y: pos.y, z: pos.z, dir: dirKey, faceId: sticker.curr },
          antipodal: {
            x: antipodalLoc.x, y: antipodalLoc.y, z: antipodalLoc.z,
            dir: antipodalLoc.dirKey,
            faceId: antSticker?.curr,
          },
        });
        feel('cubeTurn');
        firstFlipInterceptedRef.current = true;
        firstFlipTimerRef.current = setTimeout(() => {
          firstFlipTimerRef.current = null;
          const current = useGameStore.getState();
          if (current.firstFlipHighlightPair && current.cubies === currentCubies && !current.showMainMenu && !current.showLevelSelect) flipSticker(pos, dirKey);
          current.setFirstFlipHighlightPair(null);
          firstFlipInterceptedRef.current = false;
        }, 800);
        return;
      }
    }

    const origins = [];

    // Animation state vars — populated inside the if(sticker) block below
    const now = performance.now();
    const srcKey = `${pos.x},${pos.y},${pos.z}`;
    let antKey = null;
    let isFirstFlipOnPair = false;
    let pairId = null;
    // Flip count on the tapped tile AFTER this flip — drives the audio pitch ladder.
    let flipsAfter = 0;
    // Populated only when this flip pushes the pair to the cap and severs it.
    let pairDeath = null;

    if (sticker) {
      const antipodalLoc = findAntipodalStickerByGrid(currentManifoldMap, sticker, currentSize);
      const antipodalColor = resolvedColorsRef.current[ANTIPODAL_COLOR[sticker.curr]];

      origins.push({
        position: getStickerWorldPos(pos.x, pos.y, pos.z, dirKey, currentSize, currentExplosionT),
        rotation: getRotationForDir(dirKey),
        color: antipodalColor,
        id: Date.now()
      });

      if (antipodalLoc) {
        const antipodalSticker = currentCubies[antipodalLoc.x]?.[antipodalLoc.y]?.[antipodalLoc.z]?.stickers?.[antipodalLoc.dirKey];
        const pairAntipodalColor = resolvedColorsRef.current[ANTIPODAL_COLOR[antipodalSticker?.curr || 1]];
        origins.push({
          position: getStickerWorldPos(antipodalLoc.x, antipodalLoc.y, antipodalLoc.z, antipodalLoc.dirKey, currentSize, currentExplosionT),
          rotation: getRotationForDir(antipodalLoc.dirKey),
          color: pairAntipodalColor,
          id: Date.now() + 1
        });
      }

      // Mark both tiles in the pair as in refractory period
      markFlipped(pos.x, pos.y, pos.z, dirKey);
      if (antipodalLoc) {
        markFlipped(antipodalLoc.x, antipodalLoc.y, antipodalLoc.z, antipodalLoc.dirKey);
      }

      // Compute animation keys
      antKey = antipodalLoc ? `${antipodalLoc.x},${antipodalLoc.y},${antipodalLoc.z}` : null;
      isFirstFlipOnPair = sticker.flips === 0;
      flipsAfter = Math.min(flipCap, (sticker.flips || 0) + 1);
      if (antipodalLoc) {
        const antipodalSticker = currentCubies[antipodalLoc.x]?.[antipodalLoc.y]?.[antipodalLoc.z]?.stickers?.[antipodalLoc.dirKey];
        if (antipodalSticker) {
          const srcGridId = getManifoldGridId(sticker, currentSize);
          const antGridId = getManifoldGridId(antipodalSticker, currentSize);
          pairId = [srcGridId, antGridId].sort().join('|');

          // A pair is severed the moment EITHER side reaches the cap in force —
          // that is the condition WormholeNetwork uses to drop it from the network.
          // Detect the transition here (both sides live before, at least one capped
          // after) so the tunnel can die visibly instead of just vanishing on the
          // next render.
          const s1Before = sticker.flips || 0;
          const s2Before = antipodalSticker.flips || 0;
          const s1After = Math.min(flipCap, s1Before + 1);
          const s2After = Math.min(flipCap, s2Before + 1);
          if (s1Before < flipCap && s2Before < flipCap && (s1After >= flipCap || s2After >= flipCap)) {
            const meshIdx = (x, y, z) => ((x * currentSize) + y) * currentSize + z;
            pairDeath = {
              startMs: now,
              durationMs: 900,
              meshIdx1: meshIdx(pos.x, pos.y, pos.z),
              meshIdx2: meshIdx(antipodalLoc.x, antipodalLoc.y, antipodalLoc.z),
              dirKey1: dirKey,
              dirKey2: antipodalLoc.dirKey,
              color1: antipodalColor,
              color2: resolvedColorsRef.current[ANTIPODAL_COLOR[antipodalSticker.curr]],
            };
          }
        }
      }
    }

    // Batch all flip state changes into a single atomic setState (1 re-render instead of 5-6)
    const ts = Date.now();
    const isFirstFlip = !hasFlippedOnce;
    const popDuration = isFirstFlip ? 1200 : 600;
    const tunnelBirthDuration = isFirstFlip ? 1400 : 700;
    useGameStore.setState((state) => ({
      cubies: flipStickerPair(state.cubies, state.cubies.length, pos.x, pos.y, pos.z, dirKey, currentManifoldMap, flipCap),
      moves: state.moves + 1,
      ...(flipSession(state) ? { flipRun: notePlayerFlip(state.flipRun, sticker,
        findAntipodalStickerByGrid(currentManifoldMap, sticker, currentSize)?.sticker, currentSize) }
        // Free play without relapse still scores its flips: fewest flips is its goal.
        : flipFreeplayActive(state) && state.hasShuffled && { flipRun: { ...state.flipRun, flips: state.flipRun.flips + 1 } }),
      moveHistory: [...state.moveHistory, { ...flipCheckpoint(state), type: 'flip', pos: { ...pos }, dirKey, timestamp: ts }].slice(-MAX_UNDO_HISTORY),
      flipWaveOrigins: origins,
      blackHolePulse: ts,
      // Screen-space echo of the flip, consumed by FlipScreenGlow outside the
      // canvas. `danger` rides the tile's distance to its cap so a tile about to
      // die rings the screen harder — the same scaling the camera kick and the
      // haptic already use.
      flipPulse: {
        at: ts,
        color: origins[0]?.color ?? null,
        danger: flipCap > 0 ? Math.min(1, (sticker?.flips ?? 0) / flipCap) : 0,
      },
      cubiePops: {
        ...pruneExpiredFx(state.cubiePops, now),
        [srcKey]: { startMs: now, durationMs: popDuration },
        ...(antKey ? { [antKey]: { startMs: now, durationMs: popDuration } } : {}),
      },
      tunnelBirths: (isFirstFlipOnPair && pairId) ? {
        ...pruneExpiredFx(state.tunnelBirths, now),
        [pairId]: { startMs: now, durationMs: tunnelBirthDuration },
      } : pruneExpiredFx(state.tunnelBirths, now),
      tunnelPulses: (!isFirstFlipOnPair && pairId) ? {
        ...pruneExpiredFx(state.tunnelPulses, now),
        [pairId]: { startMs: now, durationMs: 400 },
      } : pruneExpiredFx(state.tunnelPulses, now),
      tunnelDeaths: (pairDeath && pairId && !flipSession(state)) ? {
        ...pruneExpiredFx(state.tunnelDeaths, now),
        [pairId]: pairDeath,
      } : pruneExpiredFx(state.tunnelDeaths, now),
      ...(isFirstFlip ? { hasFlippedOnce: true, firstFlipHighlightPair: null } : {}),
    }));

    // Audio/haptic beat for the identification event. Ordered by significance:
    // a severed pair overrides its own pulse, since the snap is the thing that
    // just happened. `combo` carries the flip count — the escalation level for
    // this event — so working one pair toward its cap climbs in pitch.
    if (pairId) {
      if (pairDeath && flipSession(live)) feel('scarSealed');
      else if (pairDeath) feel('tunnelSnap');
      else if (isFirstFlipOnPair) feel('tunnelBirth');
      else feel('tunnelPulse', { combo: flipsAfter });
    }

    // The guided demo narrates flips itself — don't stack the first-flip
    // caption/tutorial on top of it (it lingers beneath the demo overlays).
    if (isFirstFlip && !useGameStore.getState().demoMode && live.currentLevelData?.scoring !== 'flips') {
      setTimeout(() => useGameStore.getState().setShowFirstFlipCaption(true), 400);
      setTimeout(() => {
        if (!useGameStore.getState().demoMode) setShowFirstFlipTutorial(true);
      }, 3000);
    }
  }, [getRotationForDir, hasFlippedOnce, setShowFirstFlipTutorial]);

  // Heal sticker (reset flips and colors)
  const healSticker = useCallback((pos, dirKey) => {
    useGameStore.setState((state) => ({
      cubies: healStickerState(state.cubies, state.cubies.length, pos.x, pos.y, pos.z, dirKey),
    }));
  }, []);

  // Shuffle the cube
  const shuffle = useCallback(() => {
    let state = makeCubies(size);
    for (let i = 0; i < 25; i++) {
      const ax = ['row', 'col', 'depth'][Math.floor(Math.random() * 3)];
      const slice = Math.floor(Math.random() * size);
      const dir = Math.random() > 0.5 ? 1 : -1;
      state = rotateAlignedSlice(state, size, ax, slice, dir);
    }
    setRotatedCubies(state);
    resetGame();
    clearHistory();
    clearRefractory();
    setHasShuffled(true, 25);
  }, [size, setRotatedCubies, resetGame, clearHistory, setHasShuffled]);

  // Reset to solved state
  const reset = useCallback(() => {
    // Deferred launches (e.g. Mobi's Chaos intro) can retain this callback from
    // before setup changes the size. Rebuild the live board, never that old size:
    // mismatched size/cubies crash the next render before the scramble starts.
    setRotatedCubies(makeCubies(useGameStore.getState().size));
    resetGame();
    clearHistory();
    clearRefractory();
    feel('cubeReset');
  }, [setRotatedCubies, resetGame, clearHistory]);

  // Change cube size
  const changeSize = useCallback((newSize) => {
    setSize(newSize);
    resetGame();
    clearHistory();
    clearRefractory();
  }, [setSize, resetGame, clearHistory]);

  return {
    // State
    size,
    cubies,
    manifoldMap,
    metrics,
    resolvedColors,

    // Refs
    cubiesRef,
    explosionTRef,
    resolvedColorsRef,

    // Actions
    setCubies,
    setRotatedCubies,
    changeSize,
    rotateSlice,
    flipSticker,
    healSticker,
    shuffle,
    reset,
    getRotationForDir,
  };
}
