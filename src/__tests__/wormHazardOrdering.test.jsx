import { queueOrbCascade } from '../worm/healerWorm/orbCascade.js';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { makeWormSim, resetWormSim, killWormSim } from '../worm/healerWorm/wormSim.js';
import { makeCubies } from '../game/cubeState.js';
import { stageWormPractice, readWormPractice } from '../worm/healerWorm/demoPractice.js';
import { WORM_DEMO_LESSONS, newWormDemo } from '../game/wormDemoLessons.js';
import { useGameStore } from '../hooks/useGameStore.js';
import { rotationClock } from '../worm/healerWorm/rotationClockBridge.js';
import { setLiveRotation, resetLiveRotation } from '../worm/liveRotation.js';
import { stageStory } from '../worm/story/runtime.js';
import { WORM_STORY_LEVELS, storyLevel, storyRotationCycle } from '../worm/story/levels.js';
import { recordStoryMechanic } from '../worm/story/mastery.js';
import { wormBuffs } from '../worm/wormBuffs.js';
import { addElementalPatch, postFusionBurst } from '../worm/healerWorm/elementalGameplay.js';
import { feel } from '../utils/feel.js';
import { combatBridge, makeCombat, makeEnemy } from '../worm/combat/portalCombat.js';
import { tickElementalAbilities } from '../worm/healerWorm/elementalAbilities.js';

let frameCb, worm, tree;
const scene = {};
vi.mock('@react-three/fiber', async importOriginal => ({
  ...await importOriginal(), useFrame: cb => { frameCb = cb; }, useThree: () => scene,
}));
vi.mock('../worm/useWormCrawler.js', () => ({ useWormCrawler: () => worm }));
vi.mock('../worm/healerWorm/elementalWarmup.js', () => ({ warmUpElementalSkins: vi.fn() }));
vi.mock('../worm/healerWorm/HealerBombs.jsx', () => ({ HealerBombs: () => null, FLAME_TEX: null }));
vi.mock('../utils/feel.js', async importOriginal => ({ ...await importOriginal(), feel: vi.fn(), setFeelEnabled: vi.fn() }));
vi.mock('../worm/wormHelpers.js', async importOriginal => ({ ...await importOriginal(), resolveSliceHits: vi.fn(() => null) }));
vi.mock('../worm/healerWorm/bombs.js', async importOriginal => ({
  ...await importOriginal(), checkBlastHitWorm: vi.fn(() => ({ type: 'death' })), isBombDisarmed: vi.fn(() => false),
}));

import { HealerWormMode3DWrapper } from '../worm/HealerWormMode.jsx';
import { HealerBombs } from '../worm/healerWorm/HealerBombs.jsx';
import { LightningStrikes } from '../worm/healerWorm/LightningStrikes.jsx';
import { resolveSliceHits } from '../worm/wormHelpers.js';
import { isBombDisarmed, checkBlastHitWorm } from '../worm/healerWorm/bombs.js';

// Run the real scheduler's hooks, retaining its child props without mounting
// WebGL renderers. Only the simulation port and visual effects are substituted.
function Harness(props) { tree = HealerWormMode3DWrapper(props); return null; }
let root, host, rotate, sim;
const tick = (count = 1, delta = 0.1) => act(() => { for (let i = 0; i < count; i++) frameCb({}, delta); });

beforeEach(() => {
  vi.clearAllMocks();
  wormBuffs.elementalT = 0;
  checkBlastHitWorm.mockImplementation(() => ({ type: 'death' }));
  isBombDisarmed.mockImplementation(() => false);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  sim = makeWormSim(3);
  resetWormSim(sim, 3, { orbCount: 0, wormholeInterval: 9999 });
  worm = Object.fromEntries(Object.keys(sim).map(key => [key, {
    get current() { return sim[key]; }, set current(value) { sim[key] = value; },
  }]));
  for (const [alias, key] of Object.entries({
    orbPickupColorsRef: 'orbPickupColors', orbPickupFaceIdsRef: 'orbPickupFaceIds',
    colorEpochRef: 'colorEpoch', timeAliveRef: 'timeAlive',
  })) worm[alias] = worm[key];
  worm.rewardBombDisarm = tile => queueOrbCascade(sim, 'bomb', tile);
  worm.tick = vi.fn(); worm.queueTurn = vi.fn(); worm.feel = vi.fn();
  worm.killWorm = details => killWormSim(sim, {
    feel: worm.feel,
    onDeath: death => useGameStore.setState({ wormAlive: false, wormDeathDetails: death }),
  }, details);
  const cubies = makeCubies(3);
  useGameStore.setState({ cubies, size: 3, wormAlive: true, wormPaused: false, wormJumpRescueActive: false, animState: null,
    demoMode: false, wormStoryLevel: null, wormStoryResult: null, wormCombatMode: false, wormEnemiesEnabled: false, wormPhase: 'crawling' });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  rotate = vi.fn();
  act(() => root.render(<Harness cubies={cubies} size={3} onRotate={rotate} onAnimatedShuffle={(_moves, done) => done()} />));
  tick(68, 0.05); // complete the bounded portal arrival
  expect(useGameStore.getState().wormGamePhase).toBe('active');
});

afterEach(() => {
  combatBridge.current = null;
  wormBuffs.elementalT = 0;
  resetLiveRotation();
  act(() => root.unmount()); host.remove();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

it.each(['story', 'combat'])('resolves Lightning discharge once before the %s hazard-scheduler return', mode => {
  expect(storyLevel(84).rotateEvery).toBeFalsy();
  act(() => useGameStore.setState({ wormStoryLevel: mode === 'story' ? 84 : null,
    wormCombatMode: mode === 'combat', wormStoryStarted: true, wormPaused: false }));
  const combat = makeCombat(3, sim.pos);
  combat.ambient = mode === 'story';
  const enemy = makeEnemy(combat); enemy.emerging = 0;
  const distant = makeEnemy(combat); distant.emerging = 0;
  distant.tile = { x: 0, y: 0, z: 0, dirKey: 'NZ' };
  combat.enemies.push(enemy, distant); combatBridge.current = combat;
  const { bombsRef } = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  const bomb = { id: 87, tile: { ...sim.pos }, fuse: 4, maxFuse: 5 };
  bombsRef.current.push(bomb); worm.recordStoryBomb = vi.fn();
  sim.elementalType = 'lightning'; sim.elementalT = 10;
  // Generate the real sim discharge, then let the mounted mode consume it.
  tickElementalAbilities(sim, 0.01, 3, {}, vi.fn());
  expect(sim.fusionBursts.at(-1).kind).toBe('element-discharge');
  const coins = useGameStore.getState().parityPoints;
  act(() => useGameStore.setState({ wormPaused: true })); tick();
  expect(combat.kills).toBe(0); expect(bombsRef.current).toContain(bomb);
  act(() => useGameStore.setState({ wormPaused: false })); tick();
  expect(combat.enemies).toEqual([distant]); expect(combat.kills).toBe(1);
  expect(bombsRef.current).not.toContain(bomb);
  expect(sim.orbCascades).toHaveLength(1);
  expect(worm.recordStoryBomb).toHaveBeenCalledTimes(mode === 'story' ? 1 : 0);
  expect(useGameStore.getState().parityPoints).toBe(coins + (mode === 'story' ? 0 : 12));
  tick(2);
  expect(combat.kills).toBe(1); expect(sim.orbCascades).toHaveLength(1);
  expect(rotate).not.toHaveBeenCalled();
});

it('opens the authored WORM demo board without a scramble or countdown', () => {
  const shuffle = vi.fn();
  act(() => {
    useGameStore.setState({ demoMode: true, demoStep: 'worm-traversal', demoWormLessonIndex: 0 });
    root.render(<Harness cubies={useGameStore.getState().cubies} size={3} onRotate={rotate} onAnimatedShuffle={shuffle} />);
  });
  expect(shuffle).not.toHaveBeenCalled();
  expect(useGameStore.getState().wormGamePhase).toBe('active');
  expect(useGameStore.getState().wormCountdownStep).toBeNull();
  expect(useGameStore.getState().wormPaused).toBe(true);
  act(() => useGameStore.setState({ wormPaused: false }));
  tick(300);
  expect(rotate).not.toHaveBeenCalled();
  expect(useGameStore.getState().wormGamePhase).toBe('active');
});

it('charges the portal through ready beats and starts Free Play when the reveal finishes', () => {
  act(() => useGameStore.getState().initWormMode());
  tick(1, 0.01);
  expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'spawning', wormCountdownStep: 3, wormPaused: true });
  for (const step of [2, 1, 'go']) {
    tick(17, 0.05);
    expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'spawning', wormCountdownStep: step, wormPaused: true });
  }
  tick(16, 0.05);
  expect(useGameStore.getState().wormPaused).toBe(true);
  tick(1, 0.05);
  expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'active', wormCountdownStep: null, wormPaused: false });
});

it('reveals the worm during the ready beats after Start level and on retry without scrambling or replacing the staged body', () => {
  const shuffle = vi.fn();
  act(() => root.render(<Harness cubies={useGameStore.getState().cubies} size={3} onRotate={rotate} onAnimatedShuffle={shuffle} />));
  shuffle.mockClear();
  for (let attempt = 0; attempt < 2; attempt++) {
    act(() => useGameStore.getState().initWormMode(undefined, undefined, null, null, null, null, false, false, 1));
    const staged = stageStory(sim, 3, storyLevel(1));
    act(() => useGameStore.setState({ cubies: staged.cubies, wormStoryReady: true }));
    const history = sim.stepHistory.buf.map(point => point.pos.clone());
    const head = { ...sim.pos };
    tick(10, 1); // briefing waits indefinitely
    expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'active', wormPaused: true, wormStoryStarted: false });
    vi.mocked(feel).mockClear();
    act(() => useGameStore.getState().startWormStory());
    expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'spawning', wormCountdownStep: null, wormPaused: true });
    tick(1, .01); // phase driver accepts the request
    tick(10, .05);
    expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'spawning', wormPaused: true });
    act(() => useGameStore.setState({ wormPauseMenuOpen: true }));
    tick(1, 3);
    expect(useGameStore.getState().wormGamePhase).toBe('spawning');
    act(() => useGameStore.setState({ wormPauseMenuOpen: false }));
    expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'spawning', wormCountdownStep: 3, wormPaused: true });
    tick(7, .05);
    for (const step of [2, 1, 'go']) {
      if (step !== 2) tick(17, .05);
      expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'spawning', wormCountdownStep: step, wormPaused: true });
      act(() => useGameStore.getState().startWormStory()); // repeated click cannot restart/release
      expect(useGameStore.getState().wormCountdownStep).toBe(step);
    }
    expect(sim.pos).toEqual(head);
    expect(sim.stepHistory.buf.map(point => point.pos)).toEqual(history);
    expect(useGameStore.getState().cubies).toBe(staged.cubies);
    expect(feel.mock.calls.map(([event]) => event)).toEqual(['countdownBeat', 'countdownBeat', 'countdownBeat', 'countdownGo']);
    tick(17, .05);
    expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'active', wormCountdownStep: null, wormPaused: false });
    tick(2);
    expect(useGameStore.getState().wormGamePhase).toBe('active');
  }
  expect(shuffle).not.toHaveBeenCalled();
  expect(rotate).not.toHaveBeenCalled();
});

it('does not evaluate or dequeue a slice while another move awaits commit', () => {
  act(() => useGameStore.setState({ animState: { axis: 'row', sliceIndex: 1, dir: 1 } }));
  tick(150);
  expect(rotate).not.toHaveBeenCalled();
  expect(resolveSliceHits).not.toHaveBeenCalled();
  expect(rotationClock.held).toBe(true);
  act(() => useGameStore.setState({ animState: null }));
  tick(101);
  expect(rotate).toHaveBeenCalledTimes(1);
  expect(resolveSliceHits).toHaveBeenCalledTimes(1);
});

it('stops damage and slice dispatch after a fatal bomb on the rotation frame', () => {
  tick(100); // just before the ten-second hazard fires
  expect(rotate).not.toHaveBeenCalled();
  const bombProps = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  const second = { id: 2, tile: { ...sim.pos }, fuse: 0.001, maxFuse: 5 };
  bombProps.bombsRef.current.push({ ...second, id: 1 }, second);
  tick();
  expect(useGameStore.getState().wormAlive).toBe(false);
  expect(useGameStore.getState().wormDeathDetails).toEqual({ reason: 'bomb', bombId: 1 });
  expect(checkBlastHitWorm).toHaveBeenCalledTimes(1);
  expect(sim.orbCascades).toHaveLength(0);
  expect(bombProps.bombsRef.current).toEqual([second]);
  expect(second.fuse).toBe(0.001);
  expect(rotate).not.toHaveBeenCalled();
  expect(resolveSliceHits).not.toHaveBeenCalled();
  tick(20);
  expect(worm.feel.mock.calls.filter(([event]) => event === 'death')).toHaveLength(1);
});

it('holds bombs and the rotation countdown through a rescue and its release frame', () => {
  tick(95);
  const bombProps = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  const bomb = { id: 3, tile: { ...sim.pos }, fuse: 0.3, maxFuse: 5 };
  bombProps.bombsRef.current.push(bomb);
  act(() => useGameStore.setState({ wormJumpRescueActive: true }));
  tick(10);
  expect(bomb.fuse).toBe(0.3);
  expect(checkBlastHitWorm).not.toHaveBeenCalled();
  expect(rotate).not.toHaveBeenCalled();
  expect(rotationClock.held).toBe(true);
  act(() => useGameStore.setState({ wormJumpRescueActive: false }));
  sim.jumpRescueHeld = true;
  tick();
  expect(bomb.fuse).toBe(0.3);
  sim.jumpRescueHeld = false;
  tick();
  expect(bomb.fuse).toBeCloseTo(0.2);
});

it('severs a fatal slice hit and stops the turn before it can drag the dead body apart', () => {
  resolveSliceHits.mockReturnValueOnce({ type: 'death', sliceIndex: 1,
    cutTrailIdx: 1, cutDistance: 0.2, keepCount: 2, historyIndex: 0, historyT: 0.5,
    cutPosition: sim.headInterpPos.toArray() });
  tick(110);
  expect(useGameStore.getState().wormAlive).toBe(false);
  expect(useGameStore.getState().wormDeathDetails).toMatchObject({ reason: 'slice-rotation', sliceIndex: 1 });
  expect(sim.tailLength).toBe(2);
  expect(sim.stepHistory.count).toBe(1);
  expect(rotate).not.toHaveBeenCalled();
  expect(worm.feel.mock.calls.filter(([event]) => event === 'death')).toHaveLength(1);
});

it.each([1, 2, 3])('keeps story level %i free of ambient bombs, rotations and ordinary solve rewards', id => {
  act(() => {
    useGameStore.setState({ playerProgress: { ...useGameStore.getState().playerProgress, wormStory: { stars: {1:1,2:1,3:1,4:1,5:1}, claimed: {} } } });
    useGameStore.getState().initWormMode(undefined, undefined, 1.4, 1, 30, null, false, false, id);
  });
  expect(useGameStore.getState().wormGamePhase).toBe('active');
  act(() => useGameStore.setState({ wormPaused: false, wormStoryStarted: true }));
  tick(500);
  expect(rotate).not.toHaveBeenCalled();
  expect(useGameStore.getState().wormGamePhase).toBe('active');
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  expect(props.bombsRef.current).toHaveLength(0);
});

it.each([[4,14], [5,14], [6,11]])('repeats the full warned cycle for story level %i at %is intervals and holds it while paused', (id, interval) => {
  act(() => {
    useGameStore.setState({ playerProgress: { ...useGameStore.getState().playerProgress, wormStory: { stars: {1:1,2:1,3:1,4:1,5:1}, claimed: {} } } });
    useGameStore.getState().initWormMode(undefined, undefined, 1.4, 1, 30, null, false, false, id);
  });
  tick(150); expect(rotate).not.toHaveBeenCalled();
  act(() => useGameStore.setState({ wormPaused: false, wormStoryStarted: true }));
  tick(interval * 5); expect(rotate).not.toHaveBeenCalled(); expect(rotationClock.total).toBe(interval);
  act(() => useGameStore.setState({ wormPaused: true }));
  const left = rotationClock.secondsLeft;
  tick(300); expect(rotationClock.secondsLeft).toBe(left); expect(rotate).not.toHaveBeenCalled();
  act(() => useGameStore.setState({ wormPaused: false }));
  tick(interval * 70);
  expect(rotate.mock.calls.length).toBeGreaterThanOrEqual(7);
  expect(useGameStore.getState().wormGamePhase).toBe('active');
  expect(useGameStore.getState().wormStoryResult).toBeNull();
  expect(new Set(rotate.mock.calls.map(call => call[0])).size).toBe(3);
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  expect(props.bombsRef.current).toHaveLength(0);
});

it('spawns a Story bomb, credits only a full live ring, and suppresses ordinary disarm coins', async () => {
  const { isBombDisarmed: actualDisarm, bombDisarmRing } = await vi.importActual('../worm/healerWorm/bombs.js');
  const { ttReset, ttPush } = await import('../worm/circularBuffers.js');
  isBombDisarmed.mockImplementation(actualDisarm);
  sim.pos = { x: 0, y: 0, z: 2, dirKey: 'PZ' };
  worm.storyBombsNeeded = () => true; worm.recordStoryBomb = vi.fn();
  act(() => useGameStore.setState({ wormStoryLevel: 18, wormStoryStarted: true, wormStoryResult: null, wormPaused: false }));
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  for (let i = 0; i < 600 && props.bombsRef.current.length === 0; i++) tick();
  expect(props.bombsRef.current).toHaveLength(1);
  const bomb = props.bombsRef.current[0]; expect(bomb.maxFuse).toBe(25);
  const ring = [...bombDisarmRing(bomb, 3)]; sim.tailLength = 120;
  ttReset(sim.tileTrail, ring[0]); for (const key of ring.slice(1, -1)) ttPush(sim.tileTrail, key);
  tick(); expect(worm.recordStoryBomb).not.toHaveBeenCalled();
  const coins = useGameStore.getState().parityPoints;
  ttPush(sim.tileTrail, ring.at(-1)); tick();
  expect(worm.recordStoryBomb).toHaveBeenCalledExactlyOnceWith(bomb.id);
  expect(sim.orbCascades).toEqual([{ kind: 'bomb', origin: bomb.tile, remaining: 12 }]);
  tick();
  expect(sim.orbCascades).toHaveLength(1);
  expect(props.bombsRef.current).toHaveLength(0);
  expect(useGameStore.getState().parityPoints).toBe(coins);
});

it.each(WORM_STORY_LEVELS.filter(level => level.mechanics?.bombs))(
  'supplies the entire bomb objective for level $id during an encounter with zero kills', level => {
    const size = level.cubeSize;
    resetWormSim(sim, size, { orbCount: 0, wormholeInterval: 9999 });
    const practice = stageStory(sim, size, level), cubies = practice.cubies;
    worm.storyBombsNeeded = () => (practice.mechanics.bombs ?? 0) < level.mechanics.bombs;
    worm.recordStoryBomb = id => recordStoryMechanic(practice, 'bombs', id);
    act(() => useGameStore.setState({ size, cubies, wormStoryLevel: level.id, wormStoryStarted: true,
      wormStoryResult: null, wormPauseMenuOpen: false }));
    act(() => root.render(<Harness cubies={cubies} size={size} onRotate={rotate} onAnimatedShuffle={vi.fn()} />));
    const combat = makeCombat(size, sim.pos);
    combat.ambient = true; combat.encounter = true;
    combat.enemies.push(makeEnemy(combat)); combatBridge.current = combat;
    const { bombsRef } = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
    tick(100); // briefing/pause cannot spend the opening delay
    expect(bombsRef.current).toHaveLength(0);
    act(() => useGameStore.setState({ wormPaused: false }));
    sim.elementalType = 'water'; sim.elementalT = wormBuffs.elementalT = 10;
    tick(31);
    expect(bombsRef.current).toHaveLength(1);
    const first = bombsRef.current[0];
    tick(10);
    expect(first.fuse).toBeCloseTo(23.8);
    // A missed bomb must be replaced, without awarding disarm progress.
    checkBlastHitWorm.mockReturnValue(null);
    first.fuse = 0.01; tick();
    expect(practice.mechanics.bombs ?? 0).toBe(0);
    tick(51);
    expect(bombsRef.current).toHaveLength(1);
    for (let n = 0; n < level.mechanics.bombs; n++) {
      expect(bombsRef.current).toHaveLength(1);
      isBombDisarmed.mockReturnValueOnce(true); tick();
      expect(practice.mechanics.bombs).toBe(n + 1);
      expect(bombsRef.current).toHaveLength(0);
      tick(51);
    }
    expect(bombsRef.current).toHaveLength(0);
    expect(combat.kills).toBe(0);
    expect(combat.enemies).toHaveLength(1);
    expect(rotate).not.toHaveBeenCalled();
  }
);

it('runs quest bombs without a rotation schedule and freezes them on a result screen', () => {
  const level = storyLevel(86), rotateEvery = level.rotateEvery;
  try {
    level.rotateEvery = 0;
    worm.storyBombsNeeded = () => true;
    act(() => useGameStore.setState({ wormStoryLevel: 86, wormStoryStarted: true, wormPaused: false }));
    const { bombsRef } = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
    tick(201);
    expect(bombsRef.current).toHaveLength(1);
    const bomb = bombsRef.current[0], fuse = bomb.fuse;
    act(() => useGameStore.setState({ wormStoryResult: { won: true } }));
    tick(100);
    expect(bomb.fuse).toBe(fuse);
    expect(rotate).not.toHaveBeenCalled();
  } finally {
    level.rotateEvery = rotateEvery;
  }
});

it("Spring's landing defuses the bombs in the 3x3 around it, pays for each, and leaves farther ones ticking", () => {
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  sim.pos = { x: 0, y: 0, z: 2, dirKey: 'PZ' };
  const beside = { id: 21, tile: { x: 1, y: 1, z: 2, dirKey: 'PZ' }, fuse: 4, maxFuse: 5 };     // diagonal: inside the 3x3
  const under = { id: 22, tile: { x: 0, y: 0, z: 2, dirKey: 'PZ' }, fuse: 4, maxFuse: 5 };
  const far = { id: 23, tile: { x: 2, y: 2, z: 2, dirKey: 'PZ' }, fuse: 4, maxFuse: 5 };       // two tiles off
  props.bombsRef.current.push(beside, under, far);
  const coins = useGameStore.getState().parityPoints;
  tick();                                                      // no landing yet
  expect(props.bombsRef.current).toHaveLength(3);
  sim.signature.slam = { seq: 1, tile: { ...sim.pos } }; sim.signature.slamT = 0.5;
  tick();
  expect(props.bombsRef.current).toEqual([far]);
  expect(useGameStore.getState().parityPoints).toBe(coins + 2 * 12);
  expect(worm.feel).toHaveBeenCalledWith('heal');
  sim.signature.slamT = 0;                                     // the window closed: a bomb that spawns now is safe from it
  const late = { id: 24, tile: { x: 1, y: 0, z: 2, dirKey: 'PZ' }, fuse: 4, maxFuse: 5 };
  props.bombsRef.current.push(late); tick();
  expect(props.bombsRef.current).toContain(late);
});

it('Book freezes only the layer countdown and resumes the same pending turn', () => {
  tick(80);
  const remaining = rotationClock.remaining;
  sim.signature.character = 'book'; sim.signature.active = 5;
  tick(60);
  expect(rotationClock.held).toBe(true);
  expect(rotationClock.remaining).toBe(remaining);
  expect(rotate).not.toHaveBeenCalled();
  sim.signature.active = 0;
  tick(21);
  expect(rotate).toHaveBeenCalledTimes(1);
});

it('publishes the impact effect once for a death caused during the live rotation', async () => {
  const { ThunkEffect } = await import('../worm/healerWorm/impactFx.jsx');
  const details = { reason: 'slice-rotation', liveCrossing: true, axis: 'row', sliceIndex: 1, impactPosition: [1,2,3] };
  worm.tick.mockImplementationOnce(() => worm.killWorm(details));
  tick();
  const effect = React.Children.toArray(tree.props.children.props.children).find(child => child.type === ThunkEffect).props.thunkRef;
  expect(effect.current).toMatchObject({ active: true, kind: 'sliced', pos: [1,2,3] });
  effect.current.active = false;
  tick(5);
  expect(effect.current.active).toBe(false);
  expect(rotate).not.toHaveBeenCalled();
});

// The hazard's own tween holds store.animState for its whole length. The early-turn
// watch has to run through it, and must not outlive the commit.
const COORD = { col: 'x', row: 'y', depth: 'z' };
function fireHazardWithHeadOff() {
  tick(95); // armed: the clock publishes the threatened layer
  const { axis, sliceIndex: layer } = rotationClock;
  const coord = COORD[axis], off = (layer + 1) % 3;
  sim.pos = { ...sim.pos, [coord]: off }; sim.prevTile = { ...sim.pos }; sim.interpT = 1;
  tick(15);
  expect(rotate).toHaveBeenCalledTimes(1);
  expect(resolveSliceHits).toHaveBeenCalledTimes(1); // the fire-time decision
  return { axis, layer, coord, off };
}
const stepOnto = ({ coord, off, layer }) => {
  sim.prevTile = { ...sim.pos, [coord]: off }; sim.pos = { ...sim.pos, [coord]: layer }; sim.interpT = 0.6;
};

it('resolves a head that steps onto the turning layer early in the hazard tween', () => {
  const turn = fireHazardWithHeadOff();
  act(() => useGameStore.setState({ animState: { axis: turn.axis, sliceIndex: turn.layer, dir: 1 } }));
  setLiveRotation(turn.axis, [turn.layer], [0.02], turn.layer, 0.02);
  tick();
  expect(resolveSliceHits).toHaveBeenCalledTimes(1);
  resolveSliceHits.mockReturnValueOnce({ type: 'death', sliceIndex: turn.layer, cutTrailIdx: 1,
    cutPosition: sim.headInterpPos.toArray() });
  stepOnto(turn);
  tick();
  expect(resolveSliceHits).toHaveBeenCalledTimes(2);
  // Stepping onto the turning layer is the crossing that kills, not riding it.
  expect(resolveSliceHits.mock.calls[1][4]).toEqual({ entering: true });
  expect(useGameStore.getState().wormAlive).toBe(false);
  expect(useGameStore.getState().wormDeathDetails).toMatchObject({ reason: 'slice-rotation', axis: turn.axis,
    sliceIndex: turn.layer, liveCrossing: true });
});

it('forgets the turn at its commit, so crossing the old layer on an idle cube is not a hit', () => {
  const turn = fireHazardWithHeadOff();
  act(() => useGameStore.setState({ animState: { axis: turn.axis, sliceIndex: turn.layer, dir: 1 } }));
  tick(3); // the tween runs without liveRotation ever being observed
  act(() => useGameStore.setState(state => ({ animState: null, rotationEpoch: state.rotationEpoch + 1 })));
  tick();
  stepOnto(turn);
  tick(5);
  expect(resolveSliceHits).toHaveBeenCalledTimes(1);
  expect(useGameStore.getState().wormAlive).toBe(true);
});

function startHazardLesson(id) {
  const index = WORM_DEMO_LESSONS.findIndex(l => l.id === id), lesson = WORM_DEMO_LESSONS[index];
  const practice = { ...stageWormPractice(sim, 3, lesson), rotationEpoch: 0 };
  act(() => useGameStore.setState({ ...newWormDemo(), demoMode: true, demoStep: 'worm-traversal',
    demoWormLessonIndex: index, demoWormPrepared: true, demoWormTarget: practice.target, cubies: practice.cubies, rotationEpoch: 0 }));
  act(() => useGameStore.setState({ wormPaused: false }));
  return { practice, lesson, result: () => readWormPractice(sim, practice, lesson, useGameStore.getState(), 3, 0.1) };
}

it('requires the live bomb ring to disarm and complete the demo lesson without rewards', async () => {
  const { isBombDisarmed: actualDisarm, bombDisarmRing } = await vi.importActual('../worm/healerWorm/bombs.js');
  const { ttReset, ttPush } = await import('../worm/circularBuffers.js');
  isBombDisarmed.mockImplementation(actualDisarm);
  const { result } = startHazardLesson('bomb');
  tick();
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  expect(props.bombsRef.current).toHaveLength(1);
  const bomb = props.bombsRef.current[0], ring = [...bombDisarmRing(bomb, 3)];
  expect(bomb.maxFuse).toBe(25);
  ttReset(sim.tileTrail, ring[0]); for (const key of ring.slice(1, -1)) ttPush(sim.tileTrail, key);
  const coins = useGameStore.getState().parityPoints;
  tick(); expect(result().done).toBe(false);
  ttPush(sim.tileTrail, ring.at(-1)); tick();
  expect(result().done).toBe(true); expect(props.bombsRef.current).toHaveLength(0);
  expect(useGameStore.getState().parityPoints).toBe(coins);
  expect(rotate).not.toHaveBeenCalled();
});

it('completes the demo rotation only after the warned live layer has committed', () => {
  const { result } = startHazardLesson('rotation');
  tick(50);
  expect(rotationClock.axis).toBe('col'); expect(rotationClock.sliceIndex).toBe(0);
  expect(result().done).toBe(false); expect(rotate).not.toHaveBeenCalled();
  tick(55);
  expect(rotate).toHaveBeenCalledExactlyOnceWith('col', 1, 0, false, undefined, undefined);
  expect(result().done).toBe(false);
  act(() => useGameStore.setState({ rotationEpoch: 1 }));
  expect(result().done).toBe(true);
  tick(200); expect(rotate).toHaveBeenCalledTimes(1);
});


it('renders one harmless Fire expiration even when paused across its delivery', () => {
  const { blastApiRef } = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  const spawn = vi.fn();
  blastApiRef.current = { spawn };
  postFusionBurst(sim, { kind: 'fire-expire', tile: { ...sim.pos } });
  act(() => useGameStore.setState({ wormPaused: true }));
  tick();
  expect(spawn).not.toHaveBeenCalled();
  act(() => useGameStore.setState({ wormPaused: false }));
  tick(2);
  expect(spawn).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ delay: 0, epicenter: true })], 'fire');
  expect(checkBlastHitWorm).not.toHaveBeenCalled();
  expect(useGameStore.getState().wormAlive).toBe(true);
});

it.each(['steam', 'quench'])('%s applies its own bomb rule and pays disarms once', effect => {
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  sim.elementalPair = effect === 'steam' ? 'fire' : 'water';
  sim.elementalType = effect === 'steam' ? 'water' : 'fire';
  sim.elementalT = wormBuffs.elementalT = 10;
  addElementalPatch(sim, sim.pos, 'fire');
  const bomb = { id: 50, tile: { ...sim.pos }, fuse: 4, maxFuse: 5 };
  props.bombsRef.current.push(bomb);
  const coins = useGameStore.getState().parityPoints;
  tick();
  if (effect === 'steam') {
    expect(props.bombsRef.current).toHaveLength(0);
    expect(useGameStore.getState().parityPoints).toBe(coins + 12);
    tick();
    expect(useGameStore.getState().parityPoints).toBe(coins + 12);
  } else {
    expect(props.bombsRef.current).toEqual([bomb]);
    expect(bomb.fuse).toBeCloseTo(3.9); // ordinary 1× fuse, not hot-tile 3×
    expect(useGameStore.getState().parityPoints).toBe(coins);
    checkBlastHitWorm.mockReturnValue(null);
    const spawn = vi.fn();
    props.blastApiRef.current = { spawn };
    bomb.fuse = 0.01;
    tick();
    expect(checkBlastHitWorm).toHaveBeenCalledTimes(1);
    const blast = checkBlastHitWorm.mock.calls[0][1];
    expect(blast.has(`${sim.pos.x},${sim.pos.y},${sim.pos.z},${sim.pos.dirKey}`)).toBe(false);
    expect(blast.size).toBeGreaterThan(0); // neighbouring unprotected tiles still burn
    expect(spawn).toHaveBeenCalledOnce();
    const [points, kind] = spawn.mock.calls[0];
    expect(kind).toBe('bomb');
    expect(points).toHaveLength(blast.size);
    expect(points.every(p => p.delay === 0 && !p.epicenter)).toBe(true);
    expect(new Set(points.map(p => p.pos.join(','))).size).toBe(blast.size);
  }
});

it('Rainwind douses bombs in its landing burst once, while Sea Breeze leaves them ticking', async () => {
  const { airFusionLanding } = await import('../worm/healerWorm/airFusionGameplay.js');
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  const bomb = { id: 77, tile: {...sim.pos}, fuse: 4, maxFuse: 5 };
  props.bombsRef.current.push(bomb);
  sim.elementalPair = 'water'; sim.elementalType = 'air'; sim.elementalT = wormBuffs.elementalT = 10;
  const coins = useGameStore.getState().parityPoints;
  airFusionLanding(sim,3); tick();
  expect(props.bombsRef.current).toHaveLength(1);
  sim.elementalPair = 'air'; sim.elementalType = 'water';
  airFusionLanding(sim,3); tick();
  expect(props.bombsRef.current).toHaveLength(0);
  expect(useGameStore.getState().parityPoints).toBe(coins+12);
  tick(); expect(useGameStore.getState().parityPoints).toBe(coins+12);
});

it.each([['lightning','air',true], ['air','lightning',false]])('%s then %s protects the owner while preserving the ordered storm reaction', (base,catalyst,safe) => {
  sim.elementalPair = base; sim.elementalType = catalyst; sim.elementalT = wormBuffs.elementalT = 10;
  tick(28);
  expect(useGameStore.getState().wormAlive).toBe(true);
  if (safe) {
    expect(checkBlastHitWorm).not.toHaveBeenCalled();
    expect(sim.staticT).toBeGreaterThan(0);
  } else expect(checkBlastHitWorm).toHaveBeenCalled();
});

it.each([
  ['landing', null], ['ignition', null], ['landing', 9], ['ignition', 9],
])('Rainwind %s rewards its defuse once after an old friendly strike (story %s)', async (reaction, level) => {
  const { airFusionLanding } = await import('../worm/healerWorm/airFusionGameplay.js');
  const { igniteFusion } = await import('../worm/healerWorm/fusionIgnition.js');
  worm.recordStoryBomb = vi.fn();
  act(() => useGameStore.setState({ wormStoryLevel: level, wormStoryStarted: true, wormPaused: false }));
  sim.elementalType = 'lightning'; sim.elementalT = wormBuffs.elementalT = 10;
  tick(12); // Lightning has telegraphed a strike, but it has not fired yet.
  const children = React.Children.toArray(tree.props.children.props.children);
  const storm = children.flatMap(child => React.Children.toArray(child.props.children))
    .find(child => child.type === LightningStrikes).props.stormRef.current;
  expect(storm.spots.length).toBeGreaterThan(0);
  storm.spots[0].age = storm.spots[0].delay - 0.05;
  const { bombsRef } = children.find(child => child.type === HealerBombs).props;
  const bomb = { id: 78, tile: { ...sim.pos }, fuse: 4, maxFuse: 5 };
  bombsRef.current.push(bomb);
  sim.elementalPair = 'air'; sim.elementalType = 'water';
  if (reaction === 'landing') airFusionLanding(sim, 3);
  else igniteFusion(sim, 'air-water', 3);
  const coins = useGameStore.getState().parityPoints;
  expect(useGameStore.getState().wormAlive).toBe(true);
  tick(); // The previously marked bolt is still friendly after the fusion changes.
  expect(useGameStore.getState().wormAlive).toBe(true);
  expect(checkBlastHitWorm).toHaveBeenCalledTimes(1);
  expect(bombsRef.current).not.toContain(bomb);
  expect(useGameStore.getState().parityPoints).toBe(coins + (level ? 0 : 12));
  expect(worm.recordStoryBomb).toHaveBeenCalledTimes(level ? 1 : 0);
  expect(sim.orbCascades).toHaveLength(1);
  tick();
  expect(sim.orbCascades).toHaveLength(1);
  expect(useGameStore.getState().parityPoints).toBe(coins + (level ? 0 : 12));
});

it('does not skip the arrival on a delayed frame or run hazards while its pause menu is open', () => {
  act(() => useGameStore.getState().initWormMode());
  tick(1, 90);
  expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'spawning', wormCountdownStep: 3, wormPaused: true });
  act(() => useGameStore.setState({ wormPauseMenuOpen: true }));
  tick(100, 1);
  expect(useGameStore.getState().wormCountdownStep).toBe(3);
  expect(rotate).not.toHaveBeenCalled();
  act(() => useGameStore.setState({ wormPauseMenuOpen: false }));
  tick(67, .05);
  expect(useGameStore.getState()).toMatchObject({ wormGamePhase: 'active', wormPaused: false });
});


it.each([71, 82, 97, 103, 106, 115])('warns and dispatches both story layers in level %i, then repeats the cycle', id => {
  const level = storyLevel(id), size = level.cubeSize;
  resetWormSim(sim, size, { orbCount: 0, wormholeInterval: 9999 });
  const { cubies } = stageStory(sim, size, level);
  act(() => useGameStore.setState({ size, cubies, wormStoryLevel: id, wormStoryStarted: true,
    wormStoryResult: null, wormStoryReady: true, wormPauseMenuOpen: false }));
  act(() => root.render(<Harness cubies={cubies} size={size} onRotate={rotate} onAnimatedShuffle={vi.fn()} />));
  act(() => useGameStore.setState({ wormPaused: false }));
  rotate.mockClear(); resolveSliceHits.mockClear();
  const cycle = storyRotationCycle(size, level);
  for (let index = 0; index < 7; index++) {
    const move = cycle[index % cycle.length], layers = move.sliceIndices ?? [move.sliceIndex];
    tick();
    expect(rotationClock.sliceIndices).toEqual(layers);
    expect(rotationClock.armed).toBe(true);
    for (let frame = 0; frame < level.rotateEvery * 10 + 2 && rotate.mock.calls.length <= index; frame++) tick();
    expect(rotate).toHaveBeenCalledTimes(index + 1);
    const [axis, dir, anchor, undo, indices, directions] = rotate.mock.calls[index];
    expect(axis).toBe(move.axis); expect(undo).toBe(false);
    expect(indices).toEqual(move.sliceIndices); expect(directions).toEqual(move.sliceDirs);
    expect(layers).toContain(anchor);
    expect(dir).toBe(move.sliceDirs?.[layers.indexOf(anchor)] ?? move.dir);
    expect(resolveSliceHits.mock.lastCall.slice(1)).toEqual([move.axis, layers, size]);
  }
});

it('runs Book demo on the real countdown, holds it, and completes only after it resumes', () => {
  const { result } = startHazardLesson('signature-book');
  tick(); result();
  const initial = rotationClock.secondsLeft;
  tick(); expect(rotationClock.secondsLeft).toBeLessThan(initial); result();
  expect(result().done).toBe(false);
  sim.signature.character = 'book'; sim.signature.seq = 1; sim.signature.active = 5;
  const heldAt = rotationClock.secondsLeft;
  for (let i = 0; i < 15; i++) { tick(); expect(result().done).toBe(false); }
  expect(rotationClock.held).toBe(true);
  expect(rotationClock.secondsLeft).toBe(heldAt);
  expect(rotate).not.toHaveBeenCalled();
  sim.signature.active = 0; tick();
  expect(rotationClock.held).toBe(false);
  expect(rotationClock.secondsLeft).toBeLessThan(heldAt);
  expect(result().done).toBe(true);
});

it.each(['bomb', 'rotation'])('clears %s hazards immediately when selecting a fresh paused scene', id => {
  startHazardLesson(id); tick(id === 'rotation' ? 85 : 1);
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  const clear = vi.fn(); props.blastApiRef.current = { clear };
  if (id === 'bomb') expect(props.bombsRef.current).toHaveLength(1);
  else { expect(rotationClock.armed).toBe(true); expect(rotationClock.warning).toBeGreaterThan(0); }
  const index = WORM_DEMO_LESSONS.findIndex(l => l.id === 'rocket');
  act(() => useGameStore.getState().selectWormDemoScene('practice', index));
  // No frame or Try it required: the old renderer data is already gone.
  expect(useGameStore.getState().wormPaused).toBe(true);
  expect(props.bombsRef.current).toHaveLength(0); expect(clear).toHaveBeenCalledOnce();
  expect(rotationClock.armed).toBe(false); expect(rotationClock.warning).toBe(0);
  tick(150);
  expect(props.bombsRef.current).toHaveLength(0); expect(rotate).not.toHaveBeenCalled();
});

it.each(['bomb', 'rotation'])('clears %s on paused Retry and stages only fresh prepared hazards', id => {
  startHazardLesson(id); tick(id === 'rotation' ? 85 : 1);
  const props = React.Children.toArray(tree.props.children.props.children).find(child => child.type === HealerBombs).props;
  act(() => useGameStore.getState().restartWormDemoLesson());
  expect(props.bombsRef.current).toHaveLength(0);
  expect(rotationClock.armed).toBe(false); expect(rotationClock.warning).toBe(0);
  tick(20); expect(props.bombsRef.current).toHaveLength(0);
  expect(rotationClock.armed).toBe(false);
  // The mock crawler does not stage boards: publish its fresh target/ready
  // transaction explicitly, exactly as the real hook does on its first frame.
  const target = { x: 0, y: 1, z: 2, dirKey: 'PZ' };
  act(() => useGameStore.setState({ demoWormPrepared: true, demoWormTarget: target }));
  tick();
  if (id === 'bomb') {
    expect(props.bombsRef.current).toHaveLength(1);
    expect(props.bombsRef.current[0].tile).toEqual(target);
    expect(props.bombsRef.current[0].fuse).toBe(25);
  }
  expect(rotationClock.armed).toBe(false);
  act(() => useGameStore.getState().startWormDemoLesson()); tick();
  if (id === 'rotation') {
    expect(rotationClock.armed).toBe(true);
    expect(rotationClock.secondsLeft).toBeGreaterThan(9);
  }
});
