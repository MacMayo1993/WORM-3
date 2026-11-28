import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flipNextEvent, checkLabel, TURNED_MS, CHECK_COUNT_UNDER } from '../game/flipHud.js';
import { newFlipRun, stepCubeTurns, ROLL_MS } from '../game/flipRelapse.js';
import { flipFreeplayBest, recordFlipFreeplaySolve } from '../levels/flipFreeplayBest.js';
import { flipFreeplayRecords } from '../components/screens/flipClearRecords.js';
import { useGameStore } from '../hooks/useGameStore.js';
import { useCubeState } from '../hooks/useCubeState.js';
import { useGameSession } from '../hooks/useGameSession.js';
import { useUndo } from '../hooks/useUndo.js';
import { useAnimation } from '../hooks/useAnimation.js';
import { clearRefractory } from '../game/refractoryMap.js';
import { makeCubies } from '../game/cubeState.js';

const level = { cubeTurns: { every: 20, warn: 3 } };

describe('the HUD’s one clock', () => {
  it('shows whichever comes first, and names the other for a screen reader', () => {
    const run = { ...newFlipRun(1), elapsed: 2000, nextCubeTurn: 25000 };
    const relapse = flipNextEvent(run, level, { relapse: true });
    expect(relapse).toMatchObject({ kind: 'relapse', label: '8s', also: 'turn' });
    expect(relapse.aria).toBe('Next relapse roll in 8 seconds; the cube turns a layer in 23 seconds');
    const turn = flipNextEvent({ ...run, nextCubeTurn: 6000 }, level, { relapse: true });
    expect(turn).toMatchObject({ kind: 'turn', label: 'Turn 4s', also: 'relapse' });
    expect(flipNextEvent(run, null, { relapse: false })).toBeNull();
  });
  it('says the cube is turning, then ticks once it has turned, then counts down again', () => {
    const run = { ...newFlipRun(1) };
    stepCubeTurns(run, level, 3);
    run.elapsed = run.nextCubeTurn - 2000;
    stepCubeTurns(run, level, 3);
    expect(flipNextEvent(run, level).kind).toBe('turning');
    run.elapsed += 2000;
    expect(stepCubeTurns(run, level, 3)).not.toBeNull();
    expect(run.lastCubeTurnAt).toBeUndefined();
    expect(flipNextEvent(run, level, { turning: true }).label).toBe('Turning!');
    run.lastCubeTurnAt = run.elapsed; // the slice animation commits
    expect(flipNextEvent(run, level)).toMatchObject({ kind: 'turned', label: 'Turned' });
    run.elapsed += TURNED_MS;
    expect(flipNextEvent(run, level)).toMatchObject({ kind: 'turn', label: 'Turn 18s' });
  });
});

describe('Check', () => {
  it('names the count only once it is short enough to act on', () => {
    expect(checkLabel(30)).toBe('Check');
    expect(checkLabel(CHECK_COUNT_UNDER)).toBe('Check');
    expect(checkLabel(CHECK_COUNT_UNDER - 1)).toBe(`${CHECK_COUNT_UNDER - 1} off`);
    expect(checkLabel(0)).toBe('All right');
  });
});

describe('Flip Cube free play: fewest flips', () => {
  afterEach(() => localStorage.clear());
  it('keeps the best per size and says when it falls', () => {
    expect(flipFreeplayBest(3)).toBeNull();
    expect(recordFlipFreeplaySolve(3, 4)).toMatchObject({ previous: null, best: 4, newBest: true });
    expect(recordFlipFreeplaySolve(3, 6)).toMatchObject({ previous: 4, best: 4, newBest: false });
    expect(recordFlipFreeplaySolve(3, 2)).toMatchObject({ previous: 4, best: 2, newBest: true });
    expect(flipFreeplayBest(3)).toBe(2);
    expect(flipFreeplayBest(4)).toBeNull();
    expect(flipFreeplayRecords({ flips: 2, previous: null, newBest: true, size: 3 })[0].label).toBe('First 3×3 solve · 2 flips');
    expect(flipFreeplayRecords({ flips: 1, previous: 2, newBest: true, size: 3 })[0].label).toBe('New best · was 2 flips');
    expect(flipFreeplayRecords({ flips: 3, previous: 2, newBest: false, size: 3 })[0].label).toBe('Best 2 flips on 3×3');
  });

  it.each(['42', '"old"', '[]', '{"3":-1}', '{'])('recovers a free-play record from a malformed save (%s)', raw => {
    localStorage.setItem('worm3_flip_free_best', raw);
    expect(flipFreeplayBest(3)).toBeNull();
    expect(recordFlipFreeplaySolve(3, 0)).toMatchObject({ previous: null, best: 0 });
    expect(flipFreeplayBest(3)).toBe(0);
  });

  let root, input, before;
  function Session() {
    const animation = useAnimation();
    const cube = useCubeState();
    const { undo } = useUndo(animation.startAnimation);
    useGameSession();
    React.useLayoutEffect(() => { input = { flip: cube.flipSticker, undo }; });
    return null;
  }
  afterEach(() => {
    if (!root) return;
    act(() => root.unmount());
    root = null;
    useGameStore.setState(before, true);
    vi.useRealTimers();
  });
  it('counts the player’s flips, gives an undone one back, and records the solve', () => {
    vi.useFakeTimers();
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    before = useGameStore.getState();
    clearRefractory?.();
    useGameStore.setState({ flipFreeplay: true, currentLevelData: null, currentLevel: null, size: 3, cubies: makeCubies(3),
      hasShuffled: false, victory: null, achievedWins: {}, hasFlippedOnce: true, showMainMenu: false, showWelcome: false,
      demoMode: false, wormHealerMode: false, chaosLevel: 0, randomMode: false, teachModeActive: false,
      moveHistory: [], moves: 0, flipRun: newFlipRun(1), settings: { ...before.settings, flipRelapse: false } });
    root = createRoot(document.createElement('div'));
    act(() => root.render(<Session />));
    act(() => useGameStore.setState({ hasShuffled: true }));
    const pos = { x: 0, y: 2, z: 2 };
    act(() => input.flip(pos, 'PZ'));
    expect(useGameStore.getState().flipRun.flips).toBe(1);
    act(() => input.undo());
    expect(useGameStore.getState().flipRun.flips).toBe(0);
    expect(useGameStore.getState().victory).toBeTruthy();
    // Undoing back to a solved board is a 0-flip solve; flip, start a new
    // session, wait out the refractory beat and flip back for a 2-flip one.
    expect(useGameStore.getState().flipRun.completion.freeplay).toMatchObject({ flips: 0, newBest: true, size: 3 });
    act(() => vi.advanceTimersByTime(ROLL_MS));
    act(() => input.flip(pos, 'PZ'));
    act(() => useGameStore.setState({ victory: null, achievedWins: {}, flipRun: { ...newFlipRun(2), flips: 1 } }));
    act(() => vi.advanceTimersByTime(ROLL_MS));
    act(() => input.flip(pos, 'PZ'));
    expect(useGameStore.getState().flipRun.completion.freeplay).toMatchObject({ flips: 2, previous: 0, newBest: false });
  });
});
