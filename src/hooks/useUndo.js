/**
 * useUndo Hook
 *
 * Manages undo functionality for moves.
 */

import { useCallback } from 'react';
import { useGameStore } from './useGameStore.js';
import { buildManifoldGridMap, unflipStickerPair, canUnflipStickerPair } from '../game/manifoldLogic.js';
import { applyTileMove, inverseTileMove } from '../game/tileOrientation.js';
import { clearHomeAlignments } from '../3d/tileHomeAlignment.js';
import { flipFreeplayActive, restoreFlipCheckpoint } from '../game/flipRelapse.js';

/**
 * Hook for undo functionality.
 *
 * @param {Function} startAnimation - startAnimation from useAnimation.
 *   Required so that rotation undos go through the proper animation path,
 *   which sets pendingMoveRef.current in useAnimation.js — the ref that
 *   handleAnimComplete reads to know what move was committed.
 */
export function useUndo(startAnimation) {
  const setCubies = useGameStore((state) => state.setCubies);
  const setMoves = useGameStore((state) => state.setMoves);
  const animState = useGameStore((state) => state.animState);
  const moveHistory = useGameStore((state) => state.moveHistory);
  const popFromHistory = useGameStore((state) => state.popFromHistory);

  // Undo last move (rotation or flip)
  const undo = useCallback(() => {
    if (moveHistory.length === 0) return;
    if (animState) return; // Don't allow undo during animation

    const lastMove = moveHistory[moveHistory.length - 1];

    if (lastMove.beforeFlipInput) {
      clearHomeAlignments();
      useGameStore.setState(state => ({
        ...restoreFlipCheckpoint(state, lastMove.beforeFlipInput), rotationEpoch: state.rotationEpoch + 1, lastRotation: null,
        moveHistory: state.moveHistory.slice(0, -1), firstFlipHighlightPair: null,
        cubiePops: {}, tunnelBirths: {}, tunnelPulses: {}, tunnelDeaths: {}, flipWaveOrigins: [], flipPulse: null,
      }));
      return;
    }

    if (lastMove.type === 'rotation') {
      const { axis, dir, sliceIndex } = lastMove;
      const turns = lastMove.numTurns ?? 1;
      const inverse = inverseTileMove(lastMove);
      clearHomeAlignments();

      if (turns === 1) {
        // Single-turn: use the animation path so the visual snaps back smoothly.
        // isUndo:true tells handleAnimComplete to skip moves/history tracking.
        startAnimation(axis, -dir, sliceIndex, true, inverse.sliceIndices, inverse.sliceDirs, inverse.orientationResets);
        // Remove from history and decrement move counter now — handleAnimComplete
        // handles the cubie update later when the animation finishes.
        popFromHistory();
        setMoves((m) => Math.max(0, m - 1));
      } else {
        // Multi-turn (180° / 270° drag): apply all N reverse rotations atomically.
        // No animation pass — the visual snaps immediately, matching how the
        // forward move was applied in onMove's numTurns > 1 branch.
        useGameStore.setState((state) => {
          const c = applyTileMove(state.cubies, state.size, inverse).cubies;
          return {
            cubies: c,
            rotationEpoch: state.rotationEpoch + 1,
            lastRotation: inverse,
            moves: Math.max(0, state.moves - turns),
            moveHistory: state.moveHistory.slice(0, -1),
          };
        });
      }
    } else if (lastMove.type === 'flip') {
      // A flip is its own inverse in COLOUR only. Re-running flipStickerPair
      // restores the colour but spends another flip from both members of the
      // pair, so flip-then-undo used to cost the tile two flips of its life
      // instead of none — and on a capped tile it did nothing at all while this
      // function still dropped the history entry and decremented the counter.
      // unflipStickerPair hands the life back; canUnflipStickerPair tells us
      // whether there is a flip to give back before we touch the counter.
      const { pos, dirKey } = lastMove;
      const cubies = useGameStore.getState().cubies;
      const manifoldMap = buildManifoldGridMap(cubies, cubies.length);
      if (!canUnflipStickerPair(cubies, cubies.length, pos.x, pos.y, pos.z, dirKey, manifoldMap)) {
        // Nothing to reverse (the pair was already unflipped, or a chaos tick
        // healed it out from under us). Drop the stale entry but leave the move
        // counter alone — no move is being taken back.
        popFromHistory();
        return;
      }
      setCubies(unflipStickerPair(cubies, cubies.length, pos.x, pos.y, pos.z, dirKey, manifoldMap));
      // Free play scores its flips (no checkpoint there): an undone flip is not spent.
      const live = useGameStore.getState();
      if (flipFreeplayActive(live) && live.flipRun.flips > 0) useGameStore.setState({ flipRun: { ...live.flipRun, flips: live.flipRun.flips - 1 } });
      // Remove from history and decrement move counter.
      popFromHistory();
      setMoves((m) => Math.max(0, m - 1));
    }
  }, [moveHistory, animState, startAnimation, setCubies, setMoves, popFromHistory]);

  // Check if undo is available
  const canUndo = moveHistory.length > 0 && !animState;

  return {
    // State
    moveHistory,
    canUndo,

    // Actions
    undo,
  };
}
