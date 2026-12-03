import { it, expect } from 'vitest';
import { makeWormSim, startElemental } from '../worm/healerWorm/wormSim.js';
import { getStickerWorldPos } from '../game/coordinates.js';
import { stageStory, storyMetrics } from '../worm/story/runtime.js';
import { recordStoryMechanic, offerStoryPower, nextStoryPower } from '../worm/story/mastery.js';
import { storyLevel, storyOutcome, storyChecklist, nextStoryLevel, sanitizeStoryProgress } from '../worm/story/levels.js';
import { getActiveTunnels } from '../worm/wormLogic.js';
import { makeStoryCombat, stepStoryCombat } from '../worm/story/combat.js';
import { surfacePose } from '../worm/combat/portalCombat.js';
import { shAt, ttAt } from '../worm/circularBuffers.js';
import { WORM_LIFT } from '../worm/healerWorm/constants.js';
import { resetLiveRotation } from '../worm/liveRotation.js';
import { STORY_ELEMENTS } from '../worm/story/elementGoals.js';

// Every listed task at its target, settled on the surface.
// Finished inside par (Chapter 1's levels are paced at 170 s), so a clean win is three stars.
const completed = (level, extra = {}) => ({ alive: true, elapsed: Math.min(200, level.par - 10), cuts: 0, peakLength: 300, remaining: 0,
  tailClear: true, landed: true, rotationSettled: true,
  ...Object.fromEntries(storyChecklist(level).map(goal => [goal.key, goal.target])), orbs: Math.max(level.starOrbs ?? 0, level.orbs ?? 0), ...extra });
function setup(id = 10) {
  resetLiveRotation();
  const level = storyLevel(id), size = level.cubeSize ?? 5;
  const sim = makeWormSim(size), p = stageStory(sim, size, level);
  // Deal the authored order so these cycle and credit checks can name elements.
  if (p.elementOrder) p.elementOrder = [...STORY_ELEMENTS];
  p.rotationEpoch = 0;
  const read = (delta = 0.05) => storyMetrics(sim, p, level, { wormSessionOrbs: 0, rotationEpoch: 0 }, [], delta);
  return { sim, level, p, read };
}
it.each([7, 8, 9, 10])('authors level %i with enough matching orbs and real healing pairs', id => {
  const { sim, p, level } = setup(id);
  expect(getActiveTunnels(p.cubies, level.cubeSize ?? 5)).toHaveLength(Math.min(2,level.target));
  expect(sim.powerups.length).toBeGreaterThanOrEqual(level.orbs);
  for (const color of [1,2,3,4,5,6]) expect(sim.powerups.filter(t => p.cubies[t.x][t.y][t.z].stickers[t.dirKey].curr === color).length).toBeGreaterThanOrEqual(4);
  expect(sim.specials.length).toBeLessThanOrEqual(1);
});
it('requires every final-level mechanic, a safe landing, settled healing and rotation', () => {
  const level = storyLevel(10);
  const won = completed(level);
  expect(storyOutcome(level, won)).toMatchObject({ stars: 3 });
  for (const [key, target] of Object.entries(level.mechanics)) expect(storyOutcome(level, { ...won, [key]: target - 1 })).toBeNull();
  expect(storyOutcome(level, { ...won, tailClear: false, remaining: 1 })).toMatchObject({ stars: 3 });
  for (const key of ['alive', 'healSettled', 'landed', 'rotationSettled']) expect(storyOutcome(level, { ...won, [key]: false })).toBeNull();
  expect(storyOutcome(level, { ...won, elapsed: level.limit + 1 })).toBeNull();
});
it('stages the Stage 9 body on the 6x6 exterior and completes only with its surround and ability tasks', () => {
  const { sim, level, p } = setup(9);
  expect(level.cubeSize).toBe(6);
  expect(p.cubies).toHaveLength(6);
  // The head arrives on the face's middle tile, its body straight down the column.
  expect(sim.pos).toMatchObject({ x: 3, y: 2, z: 5, dirKey: 'PZ' });
  const headZ = getStickerWorldPos(3, 2, 5, 'PZ', 6, 0)[2] + WORM_LIFT;
  for (let i = 0; i < sim.stepHistory.count; i++) {
    const point = shAt(sim.stepHistory, i);
    expect(point.tz).toBe(5);
    expect(point.pos.z).toBeCloseTo(headZ, 8);
    if (i > 0) expect(point.pos.distanceTo(shAt(sim.stepHistory, i - 1).pos)).toBeCloseTo(0.02, 8);
  }
  expect(ttAt(sim.tileTrail, 0)).toBe('3,2,5,PZ');
  expect(ttAt(sim.tileTrail, 1)).toBe('3,1,5,PZ');
  const won = completed(level);
  expect(storyOutcome(level, won)).toMatchObject({ stars: 3 });
  expect(storyOutcome(level, { ...won, ringHeals: level.mechanics.ringHeals - 1 })).toBeNull();
  expect(storyOutcome(level, { ...won, signatures: level.mechanics.signatures - 1 })).toBeNull();
});
it('counts completed boosts, double-jump landings and rocket landings once per episode', () => {
  const { sim, read } = setup(7);
  sim.boostActiveT = 1; expect(read().boosts).toBeUndefined();
  sim.boostActiveT = 0; expect(read().boosts).toBe(1); expect(read().boosts).toBe(1);
  sim.isJumping = true; sim.jumpCount = 2;
  expect(read().doubleJumps).toBeUndefined(); read();
  sim.isJumping = false; sim.jumpCount = 0;
  expect(read().doubleJumps).toBe(1); expect(read().doubleJumps).toBe(1);
  sim.rocketActive = true; sim.isJumping = true; sim.jumpCount = 2; read();
  sim.rocketActive = false; expect(read().rockets).toBeUndefined();
  sim.isJumping = false; expect(read().rockets).toBe(1); expect(read().doubleJumps).toBe(1);
});
it('does not count fatal landings or an Inch signature that only charged', () => {
  const { sim, read } = setup();
  sim.signature.character = 'inch'; sim.signature.seq = 1; sim.signature.charge = 1;
  expect(read().signatures).toBeUndefined();
  sim.signature.charge = 0; expect(read().signatures).toBeUndefined();
  sim.signature.seq = 2; sim.signature.active = 1; expect(read().signatures).toBe(1);
  expect(read().signatures).toBe(1);
  sim.isJumping = true; sim.jumpCount = 2; read();
  sim.alive = false; sim.isJumping = false; expect(read().doubleJumps).toBeUndefined();
});
it('checks all six elemental effects and cycles back to missed powers', () => {
  const { sim, p, level, read } = setup(40);
  p.mechanics.rockets = 1; p.mechanics.magnetOrbs = 4; p.mechanics.explodes = 2;
  p.viewOffered = true;
  for (let round = 0; round < 2; round++) {
    sim.specials = []; p.powerDelay = 0; p.elementSupplyDelay = 0;
    expect(offerStoryPower(sim, p, level, level.cubeSize, p.cubies)).toBe(true);
    expect(sim.specials.map(o => o.type).sort()).toEqual([...STORY_ELEMENTS].sort());
  }
  for (const type of STORY_ELEMENTS) {
    recordStoryMechanic(p, 'elementUsed', type);
    recordStoryMechanic(p, 'elementUsed', type); // repeated use counts once
    expect(p.elements.has(type)).toBe(true);
  }
  expect(read().elements).toBe(6); expect(nextStoryPower(p, level)).toBeNull();
});
it('tracks activation independently of pickup quantity, variety, and mastery feats', () => {
  const { sim, p, read } = setup(40);
  for (const type of STORY_ELEMENTS) recordStoryMechanic(p, 'elementPickups', type);
  expect(read()).toMatchObject({ elements: 0, uniqueElements: 6, elementPickups: 6 });
  const ctx = { feel() {}, onElementalTheme() {}, onStoryMechanic: (...args) => recordStoryMechanic(p, ...args) };
  for (const type of STORY_ELEMENTS) {
    startElemental(sim, ctx, type);
    startElemental(sim, ctx, type);
  }
  for (const type of [undefined, 'magnet', 'unknown']) recordStoryMechanic(p, 'elementUsed', type);
  expect(read()).toMatchObject({ elements: 6, uniqueElements: 6, elementPickups: 6 });
  expect(sim.isJumping).toBe(false);
  expect(p.elements.size).toBe(6);
  const retry = stageStory(sim, 10, storyLevel(40));
  expect(retry.elements.size).toBe(0);
  expect(retry.collectedElements.size).toBe(0);
  expect(retry.mechanics.elementPickups).toBeUndefined();
});
it('finishes level eight with its two collected elements without waiting for mastery', () => {
  const { sim, p, level, read } = setup(8);
  expect(level.mechanics).toEqual({ uniqueElements: 2 });
  p.powerDelay = 0; p.elementSupplyDelay = 0;
  expect(offerStoryPower(sim, p, level, level.cubeSize, p.cubies)).toBe(true);
  expect(sim.specials.map(o => o.type).sort()).toEqual([...STORY_ELEMENTS].sort());
  expect(read().elementPickups).toBeUndefined();
  const won = completed(level, { elapsed: 80 });
  recordStoryMechanic(p, 'elementPickups', 'water');
  expect(storyOutcome(level, { ...won, uniqueElements: read().uniqueElements })).toBeNull();
  expect(nextStoryPower(p, level)).toBe('fire');
  expect(sim.specials.some(o => o.type === 'fire')).toBe(true);
  recordStoryMechanic(p, 'elementPickups', 'fire');
  expect(p.elements.size).toBe(0);
  expect(storyOutcome(level, { ...won, uniqueElements: read().uniqueElements })).not.toBeNull();
  expect(nextStoryPower(p, level)).toBeNull();
  expect(stageStory(sim, level.cubeSize ?? 5, level).mechanics).toEqual({});
});
it('counts distinct elemental pickups for level 30 without hidden mastery actions', () => {
  const { sim, p, level, read } = setup(30);
  p.mechanics = { explodes: 1, doubleJumps: 2, magnetOrbs: 4 };
  const { uniqueElements: _distinct, ...won } = completed(level);
  for (const [type, expected] of [['water', 1], ['water', 1], ['fire', 2], ['grass', 3]]) {
    recordStoryMechanic(p, 'elementPickups', type);
    const metrics = { ...read(), ...won };
    expect(metrics.uniqueElements).toBe(expected);
    expect(metrics.elements).toBe(0);
    expect(storyChecklist(level, metrics).find(g => g.key === 'uniqueElements')).toMatchObject({
      label: 'Collect water, fire, earth', value: expected, target: 3, done: expected === 3,
    });
    expect(storyOutcome(level, metrics) !== null).toBe(expected === 3);
  }
  expect(nextStoryPower(p, level)).toBeNull();
  expect(stageStory(sim, level.cubeSize, level).collectedElements.size).toBe(0);
});
it('does not credit ordinary colors or other special powers as distinct elements', () => {
  const { p, read } = setup(30);
  for (const type of [undefined, 1, 'red', 'magnet', 'rocket', 'explode']) recordStoryMechanic(p, 'elementPickups', type);
  expect(read().uniqueElements).toBe(0);
});
it('deduplicates disarms and resets every mastery counter on retry', () => {
  const { sim, p, level } = setup();
  recordStoryMechanic(p, 'bombs', 0); recordStoryMechanic(p, 'bombs', 0); recordStoryMechanic(p, 'bombs');
  recordStoryMechanic(p, 'ringHeals'); recordStoryMechanic(p, 'magnetOrbs');
  expect(p.mechanics).toEqual({ bombs: 1, ringHeals: 1, magnetOrbs: 1 });
  const retry = stageStory(sim, level.cubeSize ?? 5, level);
  expect(retry.mechanics).toEqual({}); expect(retry.elements.size).toBe(0); expect(retry.bombIds.size).toBe(0);
});
it('keeps six-level saves and claims intact, resumes at seven, and carries chapter one into chapter two', () => {
  const old = { stars: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [i+1, 3])), claimed: { 6: 'skin_royal' } };
  expect(sanitizeStoryProgress(old)).toEqual(old);
  expect(nextStoryLevel({ wormStory: old }).id).toBe(7);
  const complete = { wormStory: { stars: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i+1, 3])) } };
  expect(nextStoryLevel(complete).id).toBe(11);
  const all = { wormStory: { stars: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i+1, 3])) } };
  expect(nextStoryLevel(all).id).toBe(41);
  const saved = sanitizeStoryProgress(all.wormStory);
  expect(saved.stars).toEqual(all.wormStory.stars);
  const full = { wormStory: { stars: Object.fromEntries(Array.from({ length: 120 }, (_, i) => [i+1, 3])) } };
  expect(nextStoryLevel(full).id).toBe(120);
});

const head = { x: 0, y: 0, z: 4, dirKey: 'PZ' };
const player = () => ({ head, heading: 'up', position: surfacePose(head, head, 0, 5).position,
  phase: 'active', alive: true, healed: 6, protected: true, elementT: 0 });
const flippedPair = [{ tunnel: { pairId: 'practice', entry: { ...head, y: 3 }, exit: { x: 4, y: 1, z: 0, dirKey: 'NZ' } } }];
function tickCombat(c, p, count, encounterLimit = 6, tunnels = flippedPair) {
  for (let i = 0; i < count; i++) stepStoryCombat(c, .05, p, encounterLimit, tunnels);
}
it('offers all enemy types from a live mouth; only real kills count and no arena win fires', () => {
  const c = makeStoryCombat(5), p = player();
  for (const type of ['crawler', 'scout', 'brute']) {
    c.quiet = 0; tickCombat(c, p, 1); expect(c.warning).toBe(2.5);
    tickCombat(c, p, 51); expect(c.enemies[0].type).toBe(type);
    // The flipped mouth lies straight ahead. Real surface shots defeat the enemy.
    c.enemies[0].freeze = 15; c.fireHeld = true;
    tickCombat(c, p, 120);
    expect(c.killsByType[type]).toBe(1); expect(c.encounter).toBe(false);
  }
  expect(c.kills).toBe(3); expect(c.won).toBe(false); expect(c.drops).toHaveLength(0);
  c.quiet = 0; tickCombat(c, p, 100, 3); expect(c.encounter).toBe(false);
});
it('holds warnings in a pause, avoids other hazards, and cancels stale encounters on rotation or death', () => {
  const c = makeStoryCombat(5), p = player(); c.quiet = 0;
  tickCombat(c, { ...p, hazardBusy: true }, 100); expect(c.encounter).toBe(false);
  tickCombat(c, p, 1); const warning = c.warning;
  tickCombat(c, { ...p, blocked: true }, 100); expect(c.warning).toBe(warning);
  tickCombat(c, { ...p, rotating: true, blocked: true }, 1); expect(c.encounter).toBe(false);
  expect(c.enemies).toHaveLength(0); expect(c.kills).toBe(0);
  c.quiet = 0; tickCombat(c, p, 1);
  tickCombat(c, { ...p, alive: false }, 1); expect(c.encounter).toBe(false); expect(c.kills).toBe(0);
});

it('offers one optional view in later Story levels without replacing required powers', () => {
  const { sim, p, level } = setup(40);
  const size = level.cubeSize ?? 5;
  sim.specials = []; p.powerDelay = 0;
  expect(offerStoryPower(sim, p, level, size, p.cubies)).toBe(true);
  expect(sim.specials[0].type).toBe('magnet');
  sim.specials = [];
  p.mechanics = { ...level.mechanics };
  p.elements = new Set(['water', 'fire', 'grass', 'ice', 'lightning', 'air']);
  p.powerDelay = 0;
  expect(offerStoryPower(sim, p, level, size, p.cubies)).toBe(true);
  expect(sim.specials[0].type).toMatch(/^view-/);
  sim.specials = []; p.powerDelay = 0; p.elementSupplyDelay = 0;
  expect(offerStoryPower(sim, p, level, size, p.cubies)).toBe(true);
  expect(sim.specials.map(orb => orb.type).sort()).toEqual([...STORY_ELEMENTS].sort());
  const early = setup(7); early.sim.specials = []; early.p.powerDelay = 0;
  early.p.mechanics = { ...early.level.mechanics };
  expect(offerStoryPower(early.sim, early.p, early.level, early.level.cubeSize ?? 5, early.p.cubies)).toBe(false);
});

it('keeps optional view transformations out of the first two chapters after required powers are complete', () => {
  for (let id = 1; id <= 20; id++) {
    const { sim, p, level } = setup(id);
    sim.powerups = []; sim.specials = []; p.powerDelay = 0;
    p.mechanics = { ...level.mechanics };
    p.elements = new Set(['water', 'fire', 'grass', 'ice', 'lightning', 'air']);
    p.collectedElements = new Set(p.elements);
    expect(nextStoryPower(p, level)).toBeNull();
    expect(offerStoryPower(sim, p, level, level.cubeSize ?? 5, p.cubies)).toBe(false);
    expect(sim.specials).toHaveLength(0);
  }
});
