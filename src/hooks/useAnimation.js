/**
 * useAnimation Hook
 *
 * Manages animation state and completion callbacks.
 * Includes support for Antipodal Mode (Mirror Quotient).
 */

import { flipCheckpoint, flipTurnsLocked } from '../game/flipRelapse.js';
import { useCallback, useRef } from 'react';
import { useGameStore } from './useGameStore.js';
import { useShallow } from 'zustand/react/shallow';
import { applyTileMove } from '../game/tileOrientation.js';
import { recordHomeAlignments, clearHomeAlignments } from '../3d/tileHomeAlignment.js';
import { feel } from '../utils/feel.js';
import { cancelLiveRotation } from '../worm/liveRotation.js';

/**
 * Commit a whole shuffle at once, with no animation: a retry's quick start
 * (worm/healerWorm/runStart.js). Each move is its own store write, exactly as the
 * animated shuffle commits them, so everything that follows a committed turn (the
 * worm sim's rotation transaction subscribes to rotationEpoch) follows every move;
 * React batches the writes into one render.
 */
export function commitShuffleNow(moves, size) {
  clearHomeAlignments();
  for (const move of moves ?? []) {
    const { axis, dir, sliceIndex, sliceIndices, sliceDirs } = move;
    useGameStore.setState((state) => ({
      cubies: recordHomeAlignments(applyTileMove(state.cubies, size, move)).cubies,
      rotationEpoch: state.rotationEpoch + 1,
      lastRotation: { axis, sliceIndex, sliceIndices, sliceDirs, dir, numTurns: move.numTurns ?? 1 },
    }));
  }
}

/**
 * Hook for animation management
 */
export function useAnimation() {
  const {
    size,
    animState,
    pendingMove,
    setAnimState,
    setPendingMove,
    clearAnimation,
  } = useGameStore(
    useShallow(s => ({
      size: s.size,
      animState: s.animState,
      pendingMove: s.pendingMove,
      setAnimState: s.setAnimState,
      setPendingMove: s.setPendingMove,
      clearAnimation: s.clearAnimation,
    }))
  );

  const pendingMoveRef = useRef(null);

  // Shuffle animation queue
  const shuffleQueueRef = useRef([]);
  const shuffleDoneRef = useRef(null);
  const isShufflingRef = useRef(false);
  // Monotonically-increasing ID: bump it to invalidate any in-flight shuffle
  // setTimeout callbacks from a previous (cancelled) shuffle session.
  const shuffleIdRef = useRef(0);

  // Start a new animation (atomic: animState and pendingMove set in one render)
  const startAnimation = useCallback((axis, dir, sliceIndex, isUndo = false, sliceIndices = null, sliceDirs = null, orientationResets = null) => {
    clearHomeAlignments();
    const state = useGameStore.getState();
    if (flipTurnsLocked(state)) return;
    const move = { axis, dir, sliceIndex, isUndo, sliceIndices, sliceDirs, orientationResets };
    pendingMoveRef.current = move;
    useGameStore.setState({
      animState: { axis, dir, sliceIndex, sliceIndices, sliceDirs, t: 0 },
      pendingMove: move,
    });
  }, []);

  // Start an animated shuffle: plays moves sequentially with fast per-move animations.
  // Each move is committed silently (no moves counter, no history).
  // onDone is called after all moves complete.
  const startAnimatedShuffle = useCallback((moves, onDone) => {
    if (!moves || !moves.length) { onDone?.(); return; }
    clearHomeAlignments();
    // Bump the shuffle ID to cancel any pending setTimeout from a prior shuffle.
    const sid = ++shuffleIdRef.current;
    shuffleQueueRef.current = moves.slice(1);
    shuffleDoneRef.current = onDone || null;
    isShufflingRef.current = true;
    const first = { ...moves[0], isShuffle: true, shuffleId: sid };
    pendingMoveRef.current = first;
    useGameStore.setState({ animState: first, pendingMove: first });
  }, []);

  // Cancel any in-flight animated shuffle or turn. Safe to call at any time.
  const cancelShuffle = useCallback(() => {
    clearHomeAlignments();
    shuffleIdRef.current += 1; // Invalidate pending setTimeout callbacks
    isShufflingRef.current = false;
    shuffleQueueRef.current = [];
    shuffleDoneRef.current = null;
    pendingMoveRef.current = null;
    useGameStore.getState().clearAnimation();
    // The turn is abandoned, so the bridge the worm and orbs read must not keep it live.
    cancelLiveRotation();
  }, []);

  // Handle animation completion
  const handleAnimComplete = useCallback(() => {
    // pendingMoveRef is set by startAnimation. Undo bypasses startAnimation and
    // writes directly to the store, so fall back to the store's pendingMove when
    // the ref is null — this is safe because getState() is always fresh.
    const pm = pendingMoveRef.current ?? useGameStore.getState().pendingMove;
    if (pm) {
      const { axis, dir, sliceIndex, sliceIndices, sliceDirs, isShuffle, isUndo } = pm;

      if (isUndo) {
        // Undo rotation: apply the inverse move to cubies, clear animation.
        // Do NOT increment moves or add to history — useUndo already handled both.
        feel('cubeTurn', { combo: sliceIndex });
        useGameStore.setState((state) => ({
          cubies: applyTileMove(state.cubies, size, pm).cubies,
          rotationEpoch: state.rotationEpoch + 1,
          lastRotation: { ...pm },
          animState: null,
          pendingMove: null,
        }));
        pendingMoveRef.current = null;
        return;
      }

      if (isShuffle) {
        // Discard moves belonging to a cancelled shuffle session.
        const sid = pm.shuffleId;
        if (sid !== undefined && sid !== shuffleIdRef.current) {
          pendingMoveRef.current = null;
          return;
        }
        // Shuffle move: commit silently — no moves counter, no undo history.
        // Sound only; see cubeShuffleTurn on why a scramble must not buzz. The
        // vibrate(12) that used to sit here also bypassed the haptics setting.
        feel('cubeShuffleTurn', { combo: sliceIndex });
        useGameStore.setState((state) => ({
          cubies: recordHomeAlignments(applyTileMove(state.cubies, size, pm)).cubies,
          rotationEpoch: state.rotationEpoch + 1,
          lastRotation: { axis, sliceIndex, sliceIndices, sliceDirs, dir, numTurns: pm.numTurns ?? 1 },
          animState: null,
          pendingMove: null,
          // A Flip level's own turn is the cube's move, not the player's: Undo
          // cannot take it back, and no earlier checkpoint may restore past it.
          ...(pm.isCubeTurn && { moveHistory: [], flipRun: { ...state.flipRun, lastCubeTurnAt: state.flipRun.elapsed } }),
        }));
        pendingMoveRef.current = null;

        if (shuffleQueueRef.current.length > 0) {
          const next = { ...shuffleQueueRef.current.shift(), isShuffle: true, shuffleId: sid };
          setTimeout(() => {
            // Re-check: the shuffle may have been cancelled during the delay.
            if (shuffleIdRef.current !== sid) return;
            pendingMoveRef.current = next;
            useGameStore.setState({ animState: next, pendingMove: next });
          }, 20);
        } else {
          isShufflingRef.current = false;
          const done = shuffleDoneRef.current;
          shuffleDoneRef.current = null;
          done?.();
        }
        return;
      }

      // Batch all store updates into a single atomic setState (1 re-render instead of 3-4).
      // Crucially, animState and pendingMove are cleared in the SAME setState so that the
      // cubies update and the animation-end signal are atomic: no React render can fire
      // between them, preventing a frame where new sticker colours appear at old (rotated)
      // mesh positions (the "colour glitch after rotations").
      const numTurns = pm.numTurns ?? 1;
      feel('cubeTurn', { combo: sliceIndex });
      useGameStore.setState((state) => {
        const result = recordHomeAlignments(applyTileMove(state.cubies, size, pm));
        return {
          cubies: result.cubies,
          rotationEpoch: state.rotationEpoch + 1,
          lastRotation: { axis, sliceIndex, sliceIndices, sliceDirs, dir, numTurns },
          moves: state.moves + numTurns,
          moveHistory: [...state.moveHistory, { ...flipCheckpoint(state), type: 'rotation', axis, dir, sliceIndex, sliceIndices, sliceDirs, numTurns, orientationResets: result.orientationResets, timestamp: Date.now() }].slice(-10),
          animState: null,
          pendingMove: null,
        };
      });
      if (pm.lessonXpKey) useGameStore.getState().recordLessonXp('teach', pm.lessonXpKey);
    } else {
      // No pending move — clear animation state as a safety net.
      clearAnimation();
    }
    pendingMoveRef.current = null;
  }, [
    size,
    clearAnimation,
  ]);

  // Handle move initiation (from UI interactions).
  // numTurns > 1 is used by live-drag commits so multiple quarter-turns are
  // applied in one atomic setState — cubies, rotationEpoch, moves, and history
  // all land in the same render, preventing any intermediate state from
  // triggering win detection or a stale animation frame.
  const onMove = useCallback((axis, dir, sel, numTurns = 1) => {
    // Only the WORM scheduler may turn layers; startAnimation remains its port.
    const state = useGameStore.getState();
    if (state.wormHealerMode || flipTurnsLocked(state)) return;
    const sliceIndex = axis === 'col' ? sel.x : axis === 'row' ? sel.y : sel.z;
    if (numTurns <= 1) {
      startAnimation(axis, dir, sliceIndex);
    } else {
      // Apply all quarter-turns in a single atomic setState so no intermediate
      // render can fire between cubies, moves, and history updates.
      feel('cubeTurn', { combo: sliceIndex });
      useGameStore.setState((state) => {
        const result = recordHomeAlignments(applyTileMove(state.cubies, state.size, { axis, sliceIndex, dir, numTurns }));
        return {
          cubies: result.cubies,
          rotationEpoch: state.rotationEpoch + 1,
          lastRotation: { axis, sliceIndex, dir, numTurns },
          moves: state.moves + numTurns,
          moveHistory: [...state.moveHistory, { ...flipCheckpoint(state), type: 'rotation', axis, dir, sliceIndex, numTurns, orientationResets: result.orientationResets, timestamp: Date.now() }].slice(-10),
        };
      });
    }
  }, [startAnimation]);

  return {
    // State
    animState,
    pendingMove,

    // Refs
    pendingMoveRef,

    // Actions
    startAnimation,
    startAnimatedShuffle,
    cancelShuffle,
    handleAnimComplete,
    onMove,
    setAnimState,
    setPendingMove,
    clearAnimation,
  };
}
