import React, { act, useEffect, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { useGameStore } from '../hooks/useGameStore.js';
import { useWormCrawler } from '../worm/useWormCrawler.js';
import { makeCubies } from '../game/cubeState.js';
import * as storyRuntime from '../worm/story/runtime.js';
import * as wormSimulation from '../worm/healerWorm/wormSim.js';
import { ELEMENTAL_FOCUS_DURATION } from '../worm/healerWorm/constants.js';
import { storyLevel, storyChecklist } from '../worm/story/levels.js';
import { newProgress } from '../progression/model.js';
import { resetLiveRotation } from '../worm/liveRotation.js';
import { isHealReady, orbCreditFace } from '../worm/healerWorm/economy.js';
import { tileKey } from '../worm/healerWorm/wormSim.js';
import { ttAt } from '../worm/circularBuffers.js';
import { getNextSurfacePosition, getActiveTunnels } from '../worm/wormLogic.js';
vi.mock('@react-three/fiber', () => ({ useThree: () => ({ camera: {} }) }));
vi.mock('../utils/feel.js', async original => ({ ...(await original()), feel: vi.fn(), stopFeel: vi.fn(), resumeFeel: vi.fn(), setFeelEnabled: vi.fn() }));
let root, host, worm, layoutStarts;
const state = () => useGameStore.getState();
function Harness() {
  const cubies = useGameStore(s => s.cubies);
  const size = useGameStore(s => s.size);
  const api = useWormCrawler(size, cubies);
  const runId = useGameStore(s => s.wormRunId);
  useLayoutEffect(() => {
    if (state().wormStoryLevel) layoutStarts.push({ runId, ready: state().wormStoryReady,
      pos: { ...api.pos.current }, phase: api.phase.current, head: api.headInterpPos.current.clone() });
  }, [runId, size, api]);
  useEffect(() => { worm = api; }, [api]);
  return null;
}
const frame = (dt = 0.02) => act(() => worm.tick(dt));
function begin(id) {
  const size = storyLevel(id).cubeSize ?? 5;
  if (state().size !== size) act(() => useGameStore.setState({ size, cubies: makeCubies(size) }));
  act(() => state().initWormMode(undefined, undefined, 1.4, 1, 30, null, false, false, id));
  act(() => useGameStore.setState({ wormGamePhase: 'active' }));
  frame();
  expect(state()).toMatchObject({ wormStoryReady: true, wormPaused: true, wormStoryStarted: false });
  act(() => state().startWormStory());
  expect(state()).toMatchObject({ wormGamePhase: 'spawning', wormCountdownStep: null, wormPaused: true });
  const before = { position: { ...worm.pos.current }, time: worm.timeAliveRef.current };
  frame(4);
  expect(worm.pos.current).toEqual(before.position);
  expect(worm.timeAliveRef.current).toBe(before.time);
  // This crawler-only harness skips the renderer's countdown phase driver.
  act(() => useGameStore.setState({ wormGamePhase: 'active', wormCountdownStep: null, wormPaused: false }));
}
function until(predicate, max = 2000) {
  for (let i = 0; i < max && !predicate(); i++) frame();
  expect(predicate()).toBeTruthy();
}
beforeEach(() => {
  layoutStarts = [];
  globalThis.IS_REACT_ACT_ENVIRONMENT = true; resetLiveRotation();
  useGameStore.setState({ cubies: makeCubies(5), size: 5, demoMode: false, wormCharacter: 'glow', wormControlMode: 'oriented', animState: null,
    playerProgress: { ...newProgress(), wormStory: { stars: {1:1,2:1,3:1,4:1,5:1}, claimed: {} } } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  act(() => root.render(<Harness />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); state().clearDisparityGame(); vi.restoreAllMocks(); delete globalThis.IS_REACT_ACT_ENVIRONMENT; });
it.each([false, true])('claims the displayed result before a fatal next tick when Finish is clicked: %s', finish => {
  begin(1);
  const level = storyLevel(1);
  const metrics = { alive: true, elapsed: level.par - 0.01, cuts: 0, peakLength: 10, landed: true,
    ...Object.fromEntries(storyChecklist(level).map(goal => [goal.key, goal.target])) };
  vi.spyOn(storyRuntime, 'storyMetrics').mockReturnValue(metrics);
  frame();
  expect(state().wormStoryResult).toBeNull();
  expect(state().wormStoryChecklist).toMatchObject({ canFinish: true, starGoals: { stars: 2 } });
  // Without a click, this next active simulation tick kills the worm. With a
  // click, the same tick must observe the pause already committed by Finish.
  const step = wormSimulation.stepWormSim;
  const collision = vi.fn((sim, ctx) => wormSimulation.killWormSim(sim, ctx, { reason: 'self-body' }));
  vi.spyOn(wormSimulation, 'stepWormSim').mockImplementation((sim, dt, size, ctx) => {
    if (!ctx.isPaused()) collision(sim, ctx);
    return step(sim, dt, size, ctx);
  });
  // A later time/cut would reduce the offered rating. The copied offer must
  // retain its original inputs even if the simulation's metrics are reused.
  metrics.elapsed = level.par + 0.01; metrics.cuts = 1;
  const before = { pos: { ...worm.pos.current }, time: worm.timeAliveRef.current };
  if (finish) {
    act(() => state().finishWormStory());
    expect(state()).toMatchObject({ wormPaused: true, wormAlive: true, wormGamePhase: 'solved',
      wormStoryResult: { stars: 2, seconds: level.par, starGoals: { fast: true, clean: true } } });
  }
  frame();
  if (finish) {
    expect(collision).not.toHaveBeenCalled();
    expect(worm.pos.current).toEqual(before.pos);
    expect(worm.timeAliveRef.current).toBe(before.time);
    expect(state().wormAlive).toBe(true);
    const result = state().wormStoryResult, points = state().parityPoints, xp = state().playerProgress.xp;
    act(() => state().finishWormStory()); frame();
    expect(state().wormStoryResult).toBe(result);
    expect(state().parityPoints).toBe(points); expect(state().playerProgress.xp).toBe(xp);
  } else {
    expect(collision).toHaveBeenCalledOnce();
    expect(state().wormAlive).toBe(false);
    expect(state().wormStoryResult).toBeNull();
  }
});
it('stages the fresh level before paint when retrying a previous tunnel run', () => {
  begin(2);
  worm.phase.current = 'tunnel';
  worm.headInterpPos.current.set(81, -23, 17);
  worm.pos.current = { x: 0, y: 0, z: 0, dirKey: 'NZ' };
  worm.timeAliveRef.current = 90;
  const oldBoard = state().cubies;
  act(() => state().initWormMode(undefined, undefined, null, null, null, null, false, false, 1));
  // No simulation frame has run. A layout observer already sees the new body,
  // spawn face and board, instead of the prior tunnel/camera anchor.
  const start = layoutStarts.at(-1);
  expect(start).toMatchObject({ runId: state().wormRunId, ready: true, phase: 'crawling',
    pos: { x: Math.floor(state().size / 2), y: Math.floor((state().size - 1) / 2), z: state().size - 1, dirKey: 'PZ' } });
  expect(start.head.toArray()).not.toEqual([81, -23, 17]);
  expect(state().cubies).not.toBe(oldBoard);
  expect(worm.timeAliveRef.current).toBe(0);
  expect(state().wormPaused).toBe(true);
});
it('requires cross-face routing for 18 orbs and all six colors, then resets on retry', () => {
  begin(1);
  for (let i = 0; i < 500; i++) frame();
  expect(state().wormStoryResult).toBeNull(); // cruising straight cannot clear it
  expect(state().wormSessionOrbs).toBeLessThan(18);
  begin(1);
  const initialLength = state().wormBodyTiles; expect(initialLength).toBe(0);
  // The level wants all six colours, so go for a new colour while one is missing.
  const eaten = new Set(), colorOf = orb => state().cubies[orb.x][orb.y][orb.z].stickers[orb.dirKey].orig;
  while (!state().wormStoryResult) {
    const orb = nearestOrb(candidate => !eaten.has(colorOf(candidate))); expect(orb).toBeTruthy();
    const color = colorOf(orb);
    seek(orb, () => !!state().wormStoryResult || !state().wormPowerups.some(p => tileKey(p) === tileKey(orb)));
    eaten.add(color);
  }
  expect(state()).toMatchObject({ wormPaused: true, wormAlive: true });
  expect(state().wormBodyTiles).toBe(initialLength + state().wormSessionOrbs);
  expect(state().wormSessionOrbs).toBeGreaterThanOrEqual(18);
  begin(1); expect(state().wormSessionOrbs).toBe(0); expect(state().wormPowerups).toHaveLength(60);
});
it('opens at most two tunnel pairs and replaces cleared routes until all four are crossed', () => {
  begin(2);
  expect(state().wormBodyTiles).toBe(0);
  const visited = new Set();
  for (let i=0; i<storyLevel(2).target; i++) {
    const tunnels = getActiveTunnels(state().cubies,state().size);
    expect(tunnels.length).toBeLessThanOrEqual(2);
    const tunnel = tunnels.find(t => !visited.has(t.pairId));
    expect(tunnel).toBeTruthy();
    visited.add(tunnel.pairId);
    const before = state().wormTunnelCount;
    seek(tunnel.entry, () => state().wormTunnelCount > before);
    until(() => worm.phase.current === 'crawling');
    travelUntil(() => worm.tunnelPassages.current.length === 0);
    frame();
  }
  travelUntil(() => !!state().wormStoryResult);
  expect(visited.size).toBe(storyLevel(2).target);
  expect(worm.tunnelPassages.current).toHaveLength(0);
});
it('completes the pocket collection route through real movement with all six colors', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(11);
  expect(state().wormPowerups).toHaveLength(12);
  for (let pickups = 0; pickups < 2 * storyLevel(11).target && !state().wormStoryResult; pickups++) {
    const orb = state().wormPowerups[0];
    expect(orb).toBeTruthy();
    // The level can finish a frame after the last pickup, once the worm has landed.
    seek(orb, () => !!state().wormStoryResult || !state().wormPowerups.some(p => tileKey(p) === tileKey(orb)));
  }
  expect(state().wormStoryResult).toMatchObject({ levelId: 11 });
  expect(state().wormAlive).toBe(true);
  expect(state().wormSessionOrbs).toBeGreaterThanOrEqual(storyLevel(11).target);
});
it('crosses all three mini-cube tunnel pairs and clears the tail with the sparser layout', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(12);
  expect(state().wormPowerups).toHaveLength(24);
  for (let i=0; i<storyLevel(12).target; i++) {
    const tunnel = getActiveTunnels(state().cubies,state().size)[0];
    const before = state().wormTunnelCount;
    seek(tunnel.entry, () => state().wormTunnelCount > before);
    until(() => worm.phase.current === 'crawling');
    travelUntil(() => worm.tunnelPassages.current.length === 0); frame();
    // Let the heal's beat (its hitstop) land before choosing the next pair: Story
    // opens its next pair only once it has, and choosing earlier raced that refill.
    until(() => worm.healPauseT.current <= 0); frame();
  }
  travelUntil(() => !!state().wormStoryResult);
  expect(state().wormStoryResult).toMatchObject({ levelId: 12 });
  expect(worm.tunnelPassages.current).toHaveLength(0);
});
it('counts a real body clearance only on landing and requires more than one hop', () => {
  begin(3);
  // Exercise the crossing after growth; the opening itself is now clear.
  worm.tailLength.current = 140;
  until(() => state().wormJumpRescueActive);
  const clock = state().wormStoryProgress; frame(0.2); expect(state().wormStoryProgress).toBe(clock);
  act(() => worm.queueTurn('jump'));
  until(() => worm.isJumping.current);
  expect(state().wormStoryProgress).toContain(`0/${storyLevel(3).target} body jumps`);
  until(() => !worm.isJumping.current);
  expect(state().wormStoryProgress).toContain(`1/${storyLevel(3).target} body jumps`);
  expect(state().wormStoryResult).toBeNull();
  begin(3); worm.tailLength.current = 140; until(() => !state().wormAlive); expect(state().wormStoryResult).toBeNull();
});
it('stages at most two pairs with enough ordinary matching pickups', () => {
  for (const id of [2, 5, 6]) {
    begin(id); const tunnels = getActiveTunnels(state().cubies, state().size);
    expect(tunnels).toHaveLength(Math.min(2,storyLevel(id).target));
    expect(state().wormPowerups.length).toBeGreaterThanOrEqual(id === 6 ? 30 : 24);
    for (const color of [1,2,3,4,5,6]) expect(state().wormPowerups.filter(p => state().cubies[p.x][p.y][p.z].stickers[p.dirKey].curr === color).length).toBeGreaterThanOrEqual(4);
  }
});
it('holds objective time and run state while paused or hidden', () => {
  begin(1); frame(); const before = worm.timeAliveRef.current;
  act(() => useGameStore.setState({ wormPaused: true })); for(let i=0;i<50;i++) frame();
  expect(worm.timeAliveRef.current).toBe(before); expect(state().wormStoryResult).toBeNull();
  act(() => useGameStore.setState({ wormPaused: false })); vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  for(let i=0;i<50;i++) frame(); expect(worm.timeAliveRef.current).toBe(before);
});
it('publishes replenished orbs after the collection quota and holds refills while paused or hidden', () => {
  const metricsSpy = vi.spyOn(storyRuntime, 'storyMetrics');
  begin(6); frame();
  const [sim, practice] = metricsSpy.mock.calls.at(-1);
  sim.powerups = [];
  act(() => useGameStore.setState({ wormPowerups: [], wormSessionOrbs: 30, wormPaused: true }));
  const delay = practice.orbRefillDelay;
  for (let i = 0; i < 100; i++) frame();
  expect(practice.orbRefillDelay).toBe(delay);
  expect(state().wormPowerups).toHaveLength(0);
  act(() => useGameStore.setState({ wormPaused: false }));
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  for (let i = 0; i < 100; i++) frame();
  expect(practice.orbRefillDelay).toBe(delay);
  expect(state().wormPowerups).toHaveLength(0);
  hidden.mockReturnValue(false);
  until(() => state().wormPowerups.length > 0, 100);
  expect(state().wormPowerups).toHaveLength(6);
  expect(state().wormStoryResult).toBeNull(); // healing and turns still need resources
  begin(6);
  expect(state().wormPowerups).toHaveLength(60);
});
it('cannot win Moving Ground by waiting out its turns without collecting the orbs', () => {
  begin(4); frame();
  const turns = storyLevel(4).target;
  act(() => useGameStore.setState({ rotationEpoch: state().rotationEpoch + turns, animState: null }));
  frame(); expect(state().wormStoryResult).toBeNull(); expect(state().wormStoryProgress).toContain(`${turns}/${turns} turns`);
});
it.each(['view-glass', 'fire'])('holds Story time through the entire %s pickup reveal, including its final frame', type => {
  const metricsSpy = vi.spyOn(storyRuntime, 'storyMetrics');
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(10);
  const target = getNextSurfacePosition(worm.pos.current, worm.moveDir.current, state().size);
  worm.specials.current = [{ ...target, type, id: 'reveal-clock-regression', ttl: 20, maxTtl: 20 }];
  seek(target, () => worm.elementalFocusT.current > 0);
  expect(worm.elementalFocusT.current).toBe(ELEMENTAL_FOCUS_DURATION);
  expect(type === 'fire' ? state().wormElementalTheme : state().wormViewPower).toBe(type);
  // Put the deadline just ahead: charging even one held frame would kill the run.
  const practice = metricsSpy.mock.calls.at(-1)[1];
  const elapsed = storyLevel(10).limit - 0.03;
  practice.elapsed = elapsed;
  const playTime = worm.timeAliveRef.current;
  let frames = 0;
  while (worm.elementalFocusT.current > 0 && frames++ < 150) {
    frame(0.037); // deliberately overshoots the last fractional reveal frame
    expect(metricsSpy.mock.results.at(-1).value.elapsed).toBe(elapsed);
    expect(worm.timeAliveRef.current).toBe(playTime);
    expect(state().wormAlive).toBe(true);
  }
  expect(worm.elementalFocusT.current).toBe(0);
  expect(frames).toBeGreaterThan(100);
  expect(state().wormStoryChecklist.seconds).toBe(1);
  frame(0.01);
  expect(practice.elapsed).toBeCloseTo(elapsed + 0.01, 10);
  expect(state().wormAlive).toBe(true);
  frame(0.05);
  expect(state().wormDeathDetails).toMatchObject({ reason: 'story-timeout' });
});

it('expires with a clear cause and resets the deadline on retry', () => {
  const metricsSpy = vi.spyOn(storyRuntime, 'storyMetrics');
  begin(1); frame();
  // Skip most of the wait; the final second still runs through real frames.
  metricsSpy.mock.calls.at(-1)[1].elapsed = storyLevel(1).limit - 1;
  for (let i = 0; i < 200 && state().wormAlive; i++) frame();
  expect(state().wormDeathDetails).toMatchObject({ reason: 'story-timeout' });
  expect(state().wormStoryResult).toBeNull();
  begin(1); frame(); expect(state().wormStoryProgress).toContain(`${storyLevel(1).limit}s left`);
});

// The orb a player would go for: the nearest one the head can reach round its own
// body and the open mouths. Orbs stand all over each face, so always chasing the
// first in the list winds a long body into a dead end.
function nearestOrb(wanted = () => true) {
  const orbs = new Map(state().wormPowerups.map(orb => [tileKey(orb), orb]));
  const blocked = new Set(getActiveTunnels(state().cubies, state().size).flatMap(t => [tileKey(t.entry), tileKey(t.exit)]));
  for (let i = 1; i < Math.min(worm.tileTrail.current.count, Math.ceil(worm.tailLength.current * 0.09)); i++) blocked.add(ttAt(worm.tileTrail.current, i));
  const queue = [worm.pos.current], seen = new Set([tileKey(worm.pos.current)]);
  for (let i = 0; i < queue.length; i++) for (const dir of ['up', 'right', 'down', 'left']) {
    const pos = getNextSurfacePosition(queue[i], dir, state().size), key = tileKey(pos);
    if (blocked.has(key) || seen.has(key)) continue;
    if (orbs.has(key) && wanted(orbs.get(key))) return orbs.get(key);
    seen.add(key); queue.push(pos);
  }
  return wanted === nearestOrb.any ? state().wormPowerups[0] : nearestOrb(nearestOrb.any);
}

nearestOrb.any = () => true;

// Navigate through the real surface movement and tunnel triggers. Only steering
// is automated; no teleports, inventory grants or heal callbacks bypass physics.
function seek(target, done) {
  let steered = '';
  for (let n = 0; n < 10000 && !done() && state().wormAlive; n++) {
    if (state().wormRescueKind === 'caution') { act(() => worm.queueTurn('jump')); frame(); continue; }
    const here = tileKey(worm.pos.current);
    if (here === tileKey(target) && worm.phase.current === 'crawling' && !worm.isJumping.current) {
      const { x, y, z, dirKey } = target;
      const face = state().cubies[x][y][z].stickers[dirKey];
      if (face.curr !== face.orig) act(() => worm.queueTurn('jump'));
    }
    if (worm.phase.current === 'crawling' && here !== tileKey(target) && steered !== here) {
      const blocked = new Set();
      for (const tunnel of getActiveTunnels(state().cubies, state().size)) for (const mouth of [tunnel.entry, tunnel.exit]) {
        if (tileKey(mouth) !== tileKey(target)) blocked.add(tileKey(mouth));
      }
      for (let i = 1; i < Math.min(worm.tileTrail.current.count, Math.ceil(worm.tailLength.current * 0.09)); i++) blocked.add(ttAt(worm.tileTrail.current, i));
      const queue = [{ pos: worm.pos.current, first: null }], seen = new Set([here]);
      let direction;
      for (let i = 0; i < queue.length && !direction; i++) {
        const node = queue[i];
        for (const dir of ['up', 'right', 'down', 'left']) {
          const pos = getNextSurfacePosition(node.pos, dir, state().size), key = tileKey(pos);
          if (blocked.has(key) || seen.has(key)) continue;
          const first = node.first || dir;
          if (key === tileKey(target)) { direction = first; break; }
          seen.add(key); queue.push({ pos, first });
        }
      }
      // The body can wall a target off for a few steps (orbs now stand all over a
      // face, its rim included). Keep moving, as a player would, and plan again
      // from the next tile.
      direction ??= [worm.moveDir.current, 'up', 'right', 'down', 'left']
        .find(dir => !blocked.has(tileKey(getNextSurfacePosition(worm.pos.current, dir, state().size))));
      // Boxed in by its own body: hop over it, as the Jump key is for.
      act(() => worm.queueTurn(direction ?? 'jump')); steered = here;
    }
    frame();
  }
  const detail = JSON.stringify({ target, pos: worm.pos.current, phase: worm.phase.current, progress: state().wormStoryProgress, death: state().wormDeathDetails, heals: state().wormHealedCount, paused: state().wormPaused });
  expect(state().wormAlive, detail).toBe(true); expect(done(), detail).toBeTruthy();
}
function travelUntil(done) {
  let steered = '';
  for (let n = 0; n < 10000 && !done() && state().wormAlive; n++) {
    if (state().wormRescueKind === 'caution') { act(() => worm.queueTurn('jump')); frame(); continue; }
    const here = tileKey(worm.pos.current);
    if (worm.phase.current === 'crawling' && steered !== here) {
      const blocked = new Set(getActiveTunnels(state().cubies, state().size).flatMap(t => [tileKey(t.entry), tileKey(t.exit)]));
      for (let i = 1; i < Math.min(worm.tileTrail.current.count, Math.ceil(worm.tailLength.current * 0.09)); i++) blocked.add(ttAt(worm.tileTrail.current, i));
      const direction = [worm.moveDir.current, 'up', 'right', 'down', 'left'].find(dir => !blocked.has(tileKey(getNextSurfacePosition(worm.pos.current, dir, state().size))));
      act(() => worm.queueTurn(direction ?? 'jump')); steered = here; // boxed in: hop the body
    }
    frame();
  }
  expect(state().wormAlive, JSON.stringify(state().wormDeathDetails)).toBe(true);
  expect(done(), state().wormStoryProgress).toBeTruthy();
}
it.each([2, 5, 6])('can reach the healing target for level %i through real movement', id => {
  begin(id);
  // Scheduler assertions live in wormHazardOrdering; this exercises the actual
  // routes, deposits, transit and replenishing supply without substituting heal calls.
  for (let pair = 0; pair < storyLevel(id).target; pair++) {
    const tunnel = getActiveTunnels(state().cubies, state().size)[0], mouth = tunnel.entry;
    const color = state().cubies[mouth.x][mouth.y][mouth.z].stickers[mouth.dirKey].curr;
    while (state().wormOrbInventory[color] < 6) {
      // An orb credits its body, the antipode of its tile: an orb on the opposite face pays this tunnel.
      const orb = state().wormPowerups.find(p => orbCreditFace(state().cubies[p.x][p.y][p.z].stickers[p.dirKey].curr) === color);
      expect(orb).toBeTruthy();
      seek(orb, () => !state().wormPowerups.some(p => tileKey(p) === tileKey(orb)));
    }
    const before = state().wormTunnelCount;
    seek(mouth, () => state().wormTunnelCount > before);
    travelUntil(() => state().wormHealedCount >= pair + 1);
  }
  // Healing levels retain the spare choice through the final required heal.
  // Replenishment now stops; the remaining physical pair can be cleared.
  expect(getActiveTunnels(state().cubies, state().size)).toHaveLength(1);
  if (id === 2) {
    // Healing can spend food before the peak-length target. Claim the clear once
    // the last heal's beat (its short hitstop) has landed.
    for (let i = 0; i < 30 && !state().wormStoryResult && !state().wormStoryChecklist?.canFinish; i++) frame();
    if (!state().wormStoryResult) {
      expect(state().wormStoryChecklist.canFinish).toBe(true);
      act(() => state().finishWormStory());
      expect(state().wormStoryResult).not.toBeNull(); // no simulation tick needed
      frame();
    }
    expect(state().wormStoryResult).not.toBeNull();
  }
  if (id === 6) expect(state().wormStoryResult).toBeNull(); // turns + 30 orbs still required
});

// Chapter 1 teaches the rocket at level 7 and the magnet at level 10, one power each.
it('offers the level 7 rocket after the opening, and no more quest powers once it lands', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: { stars: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [i+1, 1])), claimed: {} } } }));
  begin(7);
  expect(state().wormEnemiesEnabled).toBe(false);
  expect(state().wormSpecials.filter(p => !p.storyBonus)).toHaveLength(0);
  travelUntil(() => state().wormSpecials.some(p => !p.storyBonus));
  const rocket = state().wormSpecials.find(p => !p.storyBonus); expect(rocket.type).toBe('rocket');
  seek(rocket, () => state().wormRocketActive);
  expect(state().wormStoryResult).toBeNull();
  travelUntil(() => !state().wormRocketActive);
  frame();
  expect(state().wormSpecials.filter(p => !p.storyBonus)).toHaveLength(0);
  expect(state().wormStoryResult).toBeNull();
});
it('offers the level 10 magnet after the opening', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: { stars: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i+1, 1])), claimed: {} } } }));
  begin(10);
  expect(state().wormEnemiesEnabled).toBe(false);
  travelUntil(() => state().wormSpecials.some(p => !p.storyBonus));
  const magnet = state().wormSpecials.find(p => !p.storyBonus); expect(magnet.type).toBe('magnet');
  seek(magnet, () => worm.magnetT.current > 0);
});
it('offers level 30 Explode after a missed magnet and publishes the new quest marker', () => {
  const questPowers = () => state().wormSpecials.filter(p => !p.storyBonus && !p.storyCenterElement);
  const metricsSpy = vi.spyOn(storyRuntime, 'storyMetrics');
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(30);
  travelUntil(() => questPowers().length > 0);
  const [sim, practice] = metricsSpy.mock.calls.at(-1);
  expect(questPowers()[0].type).toBe('magnet');
  // Let the real lifetime path expire the uncollected pickup, keeping it off
  // the head's next step. The Story scheduler must move on without any credit.
  sim.specials.find(p => p.type === 'magnet' && !p.storyBonus).ttl = 0.001;
  frame();
  expect(questPowers()).toHaveLength(0);
  expect(state().wormSpecials.filter(p => p.storyCenterElement)).toHaveLength(6);
  expect(practice.mechanics.magnetOrbs ?? 0).toBe(0);
  travelUntil(() => questPowers().length > 0);
  expect(questPowers()[0].type).toBe('explode');
  expect(state().wormStoryTarget).toBe(questPowers()[0]);
  expect(practice.mechanics.magnetOrbs ?? 0).toBe(0);
  expect(state().wormStoryResult).toBeNull();
});
it('publishes level 30 distinct element credit from real pickups and resets it on retry', () => {
  const metricsSpy = vi.spyOn(storyRuntime, 'storyMetrics');
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(30); frame();
  const [sim, practice] = metricsSpy.mock.calls.at(-1);
  // Leave the other goals incomplete; isolate pickup and activation credit from
  // the offer delay while using the real crawler, event bridge and HUD store.
  // The run dealt its own three elements; collect them, repeating the first.
  const [first, second, third] = practice.elementOrder;
  for (const [type, expected] of [[first, 1], [first, 1], [second, 2], [third, 3]]) {
    sim.elementalT = 0; sim.elementalFocusT = 0; sim.elementalType = null;
    practice.powerDelay = 100;
    const target = { ...sim.pos, type, id: `credit-${type}-${expected}`, ttl: 20, maxTtl: 20 };
    sim.specials = [target];
    seek(target, () => sim.elementalFocusT > 0);
    frame();
    expect(state().wormStoryChecklist.goals.find(g => g.key === 'uniqueElements')).toMatchObject({
      value: expected, target: 3, done: expected === 3,
    });
    expect(practice.elements.size).toBe(expected);
    expect(state().wormStoryResult).toBeNull();
  }
  begin(30); frame();
  expect(state().wormStoryChecklist.goals.find(g => g.key === 'uniqueElements').value).toBe(0);
});
it('enables Story enemies independently of the Free Play option and rejects stale bomb events', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: { stars: Object.fromEntries(Array.from({ length: 39 }, (_, i) => [i+1, 1])), claimed: {} } } }));
  begin(40); frame();
  expect(state()).toMatchObject({ wormEnemiesEnabled: true, wormCombatMode: false, xpRun: null, wormMission: null });
  expect(worm.storyBombsNeeded()).toBe(true);
  act(() => worm.recordStoryBomb(1)); expect(worm.storyBombsNeeded()).toBe(true);
  act(() => worm.recordStoryBomb(1)); expect(worm.storyBombsNeeded()).toBe(true);
  act(() => useGameStore.setState({ wormPaused: true }));
  act(() => worm.recordStoryBomb(2)); expect(worm.storyBombsNeeded()).toBe(true);
  act(() => useGameStore.setState({ wormPaused: false }));
  act(() => worm.recordStoryBomb(2)); expect(worm.storyBombsNeeded()).toBe(false);
  begin(40); expect(worm.storyBombsNeeded()).toBe(true);
});

// storyTunnelHealGate: a paid tunnel heals early in the level; only the heals the
// surround and ability tasks need are held back (mastery.js), so the first ride
// pays and seals instead of taking the orbs and staying red.
it('heals a paid tunnel early in a level with surround and ability tasks', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: { stars: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i+1, 1])), claimed: {} } } }));
  begin(9);
  expect(state().size).toBe(6);
  // Chapter 1 has no bombs or enemies (they start at levels 18 and 20).
  expect(worm.storyBombsNeeded()).toBe(false);
  // Exercise deposits without the independent combat director.
  act(() => useGameStore.setState({ wormEnemiesEnabled: false }));
  const mouth = getActiveTunnels(state().cubies, state().size)[0].entry;
  const color = state().cubies[mouth.x][mouth.y][mouth.z].stickers[mouth.dirKey].curr;
  while (state().wormOrbInventory[color] < 6) {
    const orb = state().wormPowerups.find(p => orbCreditFace(state().cubies[p.x][p.y][p.z].stickers[p.dirKey].curr) === color);
    seek(orb, () => !state().wormPowerups.some(p => tileKey(p) === tileKey(orb)));
  }
  expect(state().wormHealedCount).toBe(0);
  seek(mouth, () => state().wormTunnelCount > 0);
  travelUntil(() => worm.phase.current === 'crawling' && worm.tunnelPassages.current.length === 0);
  expect(state().wormHealedCount).toBe(1);
  expect(Object.values(state().wormHealingProgress).some(p => isHealReady(p.deposited))).toBe(false);
});

it('stages the same Story orbs and tunnel objective for Classic as for any worm', () => {
  for (const level of [1, 2, 6]) {
    act(() => useGameStore.setState({ wormCharacter: 'glow' }));
    begin(level);
    const ordinaryOrbs = state().wormPowerups.length;
    const tunnels = getActiveTunnels(state().cubies, state().size).length;
    act(() => useGameStore.setState({ wormCharacter: 'classic' }));
    begin(level);
    expect(state().wormPowerups).toHaveLength(ordinaryOrbs);
    expect(getActiveTunnels(state().cubies, state().size)).toHaveLength(tunnels);
  }
});

it('Classic can complete level 9’s two-use ability task through real queued activations', () => {
  act(() => useGameStore.setState({ wormCharacter: 'classic', playerProgress: {
    ...state().playerProgress, wormStory: { stars: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, 1])), claimed: {} },
  } }));
  begin(9); frame();
  const goal = () => state().wormStoryChecklist.goals.find(g => g.key === 'signatures');
  expect(goal()).toMatchObject({ value: 0, target: 2, done: false });
  act(() => { worm.queueTurn('signature'); worm.queueTurn('signature'); }); frame();
  expect(goal()).toMatchObject({ value: 1, done: false });
  act(() => worm.queueTurn('signature')); frame();
  expect(goal()).toMatchObject({ value: 1, done: false });
  // Expiry/recharge clocks are exercised in wormSignatures; isolate quest wiring
  // here so unrelated flight, tunnel, and combat objectives do not intervene.
  act(() => {
    worm.signature.current.active = 0; worm.signature.current.cooldown = 0;
    worm.magnetT.current = 0; worm.queueTurn('signature');
  }); frame();
  expect(goal()).toMatchObject({ value: 2, target: 2, done: true });
  frame(); expect(goal().value).toBe(2);
});


it('awards level 35 with zero kills after all five tasks with a long tail still following an old tunnel', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 34 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(35);
  const level = storyLevel(35);
  // Retained body geometry is still passing through a tunnel the head has left.
  // It must not add an extra task to the five completed checklist objectives.
  worm.tunnelPassages.current.push({ tunnelKey: 'old-route', exitDistance: worm.stepHistory.current.distance,
    heal: null, clearFrame: false });
  act(() => useGameStore.setState({ wormSessionOrbs: level.orbs }));
  const readMetrics = storyRuntime.storyMetrics;
  vi.spyOn(storyRuntime, 'storyMetrics').mockImplementation((sim, practice, ...args) => {
    sim.healed = level.target;
    sim.tailLength = 456;
    sim.peakTailLength = 456;
    expect(sim.combat.kills).toBe(0);
    practice.mechanics = { ...level.mechanics };
    practice.elapsed = 246;
    return readMetrics(sim, practice, ...args);
  });
  frame();
  expect(state().wormStoryChecklist.goals).toHaveLength(5);
  expect(state().wormStoryChecklist.goals.every(goal => goal.done)).toBe(true);
  expect(worm.tunnelPassages.current).toHaveLength(1);
  expect(state().wormStoryResult).toMatchObject({ levelId: 35, stars: 3 });
  expect(state()).toMatchObject({ wormAlive: true, wormPaused: true, wormGamePhase: 'solved' });
  const before = { pos: { ...worm.pos.current }, time: worm.timeAliveRef.current };
  frame();
  expect(worm.pos.current).toEqual(before.pos);
  expect(worm.timeAliveRef.current).toBe(before.time);
});

it('publishes exact tile length after growth, partial loss and a fresh run', () => {
  begin(1);
  expect(state().wormLengthTiles).toBe(0.9);
  // A fractional orb may remain after a deposit or cut. It must not be rounded
  // down to the carried-orb count when the HUD measures the actual body.
  worm.tailLength.current = 22;
  frame(0);
  expect(state().wormLengthTiles).toBe(1.98);
  worm.tailLength.current = 11;
  frame(0);
  expect(state().wormLengthTiles).toBe(0.99);
  begin(1);
  expect(state().wormLengthTiles).toBe(0.9);
});

it('allows a surround in Chapter 10 level 1 without disabling the remaining crossing objective', () => {
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 90 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(91);
  const step = wormSimulation.stepWormSim;
  let ringAllowed;
  vi.spyOn(wormSimulation, 'stepWormSim').mockImplementation((sim, dt, size, ctx) => {
    ringAllowed = ctx.allowRingHeal();
    return step(sim, dt, size, ctx);
  });
  frame();
  expect(ringAllowed).toBe(true);
  expect(state().wormStoryChecklist.goals.find(goal => goal.key === 'uniqueTunnels')).toMatchObject({ target: 6, done: false });
});

it('Prism earns level 79 Spectrum credit from real distinct-color pickups and resets on retry', () => {
  act(() => useGameStore.setState({ wormCharacter: 'prism', playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 78 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(79); frame();
  const goal = () => state().wormStoryChecklist.goals.find(g => g.key === 'signatures');
  expect(goal()).toMatchObject({ value: 0, target: 3, label: 'Collect different orb colors for Spectrum' });
  // Pressing a passive ability cannot give free objective credit.
  act(() => worm.queueTurn('signature')); frame(); expect(goal().value).toBe(0);
  const collected = new Set();
  while (!goal().done) {
    const orb = state().wormPowerups.find(p => !collected.has(orbCreditFace(state().cubies[p.x][p.y][p.z].stickers[p.dirKey].curr)));
    expect(orb).toBeTruthy();
    collected.add(orbCreditFace(state().cubies[orb.x][orb.y][orb.z].stickers[orb.dirKey].curr));
    seek(orb, () => !state().wormPowerups.some(p => tileKey(p) === tileKey(orb)));
    frame();
  }
  expect(goal()).toMatchObject({ value: 3, done: true });
  expect(state().wormStoryResult).toBeNull();
  begin(79); frame(); expect(goal()).toMatchObject({ value: 0, done: false });
});

// healReservations.js: a heal waiting behind a tail is spent from the level's
// budget, so a second paid ride can't take the heal the surround needs.
it('counts a heal still waiting for tail clearance against the Story heal budget', () => {
  const steps = vi.spyOn(wormSimulation, 'stepWormSim');
  const metrics = vi.spyOn(storyRuntime, 'storyMetrics');
  act(() => useGameStore.setState({ playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(9); frame();
  const [sim] = metrics.mock.calls.at(-1);
  const ctx = steps.mock.calls.at(-1)[3];
  const level = storyLevel(9), queued = { pairId: 'queued' }, other = { pairId: 'other' };
  // One heal short of the surround's reserve, with nothing in flight: a ride may heal.
  sim.healed = level.target - level.mechanics.ringHeals - 1;
  expect(ctx.allowTunnelHeal(other)).toBe(true);
  // The same heal already promised to a ride whose tail is still out: the next ride waits,
  sim.tunnelPassages.push({ tunnel: queued, tunnelKey: 'queued', heal: { tunnel: queued, tunnelKey: 'queued' } });
  expect(ctx.allowTunnelHeal(other)).toBe(false);
  expect(ctx.tunnelHealGate(other)).toMatchObject({ ringHeals: level.mechanics.ringHeals });
  // while the queued ride's own heal still stands.
  expect(ctx.allowTunnelHeal(queued)).toBe(true);
  sim.tunnelPassages.length = 0;
});

it('Mobi can retire its own Story tunnel before the repeated-use quota, without opening unrelated heals', () => {
  const steps = vi.spyOn(wormSimulation, 'stepWormSim');
  const metrics = vi.spyOn(storyRuntime, 'storyMetrics');
  act(() => useGameStore.setState({ wormCharacter: 'mobi', playerProgress: { ...newProgress(), wormStory: {
    stars: Object.fromEntries(Array.from({ length: 78 }, (_, i) => [i + 1, 1])), claimed: {},
  } } }));
  begin(79); frame();
  const [sim, practice] = metrics.mock.calls.at(-1);
  const ctx = steps.mock.calls.at(-1)[3];
  act(() => worm.queueTurn('signature')); frame();
  const owned = sim.signature.mobiTunnel;
  expect(owned).toBeTruthy();
  expect(practice.mechanics.signatures).toBe(1);
  // Earlier heals are free (storyTunnelHealGate); the rule bites at the last one.
  expect(ctx.allowTunnelHeal({ pairId: 'unrelated' })).toBe(true);
  sim.healed = storyLevel(79).target - 1;
  expect(ctx.allowTunnelHeal({ pairId: owned.pairId })).toBe(false);
  practice.mechanics.ringHeals = storyLevel(79).mechanics.ringHeals;
  expect(ctx.allowTunnelHeal({ pairId: owned.pairId })).toBe(true);
  expect(ctx.allowTunnelHeal({ pairId: 'unrelated' })).toBe(false);
  expect(state().wormStoryResult).toBeNull();
});


it('tracks fresh ordinary pickups independently of growth, recovery and healing, then resets on retry', () => {
  begin(1);
  let context;
  const step = wormSimulation.stepWormSim;
  vi.spyOn(wormSimulation, 'stepWormSim').mockImplementation((sim, dt, size, ctx) => {
    context = ctx;
    return step(sim, dt, size, ctx);
  });
  frame(0);
  const before = state().wormSessionOrbs;
  act(() => {
    context.onOrbPickup(1, 2, '#fff', 1, 6, false); // one powered-up orb, double growth
    context.onOrbPickup(1, 3, '#fff', 1, 3, true); // recovered drop, not a new orb
    context.onOrbPickup(2, 4, '#fff', 1, 3, false);
  });
  expect(state().wormSessionOrbs).toBe(before + 2);
  worm.tailLength.current = 10;
  frame(0);
  expect(state().wormStoryChecklist.goals.find(g => g.key === 'orbs').value).toBe(before + 2);
  expect(state().wormStoryChecklist.starGoals.orbs).toBe(before + 2);
  begin(1); frame(0);
  expect(state().wormSessionOrbs).toBe(0);
  expect(state().wormStoryChecklist.starGoals.orbs).toBe(0);
});
