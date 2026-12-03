import { expect, it } from 'vitest';
import { WORM_STORY_LEVELS } from '../worm/story/levels.js';
import { makeStoryCombat, stepStoryCombat } from '../worm/story/combat.js';
import { stageStory, replenishStoryTunnel } from '../worm/story/runtime.js';
import { isFlippedEnemySource, surfacePose } from '../worm/combat/portalCombat.js';
import { makeCubies } from '../game/cubeState.js';
import { buildManifoldGridMap, flipStickerPair } from '../game/manifoldLogic.js';
import { buildTunnelLookup } from '../worm/wormLogic.js';
import { makeWormSim } from '../worm/healerWorm/wormSim.js';

const pairs = (cubies, size) => [...buildTunnelLookup(cubies, size, buildManifoldGridMap(cubies, size)).values()]
  .filter(hit => !hit.reversed);
const makePlayer = (head, size, healed = 0) => ({
  head, heading: 'up', position: surfacePose(head, head, 0, size).position,
  phase: 'active', alive: true, healed, protected: true, elementT: 0,
});

it.each(WORM_STORY_LEVELS.filter(level => level.mechanics?.kills))(
  'level $id supplies a real flipped replacement after all heal goals are done', level => {
    const size = level.cubeSize, sim = makeWormSim(size);
    const practice = stageStory(sim, size, level);
    // All previous pairs were sealed. Enemy supply is independent of heal credit.
    const board = { cubies: makeCubies(size) };
    sim.healed = level.target;
    sim.combat = makeStoryCombat(size);
    Object.assign(practice.mechanics, practice.tunnelGoals);
    practice.pendingMouths.length = 0;
    for (let i = 0; i < (practice.traversalTarget ?? 0); i++) practice.tunnels.add(i);
    sim.powerups = []; sim.specials = [];
    const c = sim.combat, player = makePlayer(sim.pos, size, sim.healed);
    c.quiet = 0;
    stepStoryCombat(c, .05, player, practice.killTarget, []);
    expect(c.encounter).toBe(false);
    const flippedBoard = replenishStoryTunnel(sim, practice, board, size);
    expect(flippedBoard).not.toBeNull();
    expect(sim.healed).toBe(level.target);
    const sources = pairs(flippedBoard, size);
    expect(sources).toHaveLength(1);
    for (let i = 0; i < 52; i++) stepStoryCombat(c, .05, player, practice.killTarget, sources);
    expect(c.enemies).toHaveLength(1);
    expect(isFlippedEnemySource(flippedBoard, c.enemies[0].tile)).toBe(true);
    c.kills = practice.killTarget; c.encounter = false; c.quiet = 0;
    expect(replenishStoryTunnel(sim, practice, board, size)).toBeNull();
  },
);

it('cancels a sealed tile during windup and only awards real kills at a flipped source', () => {
  const size = 5, c = makeStoryCombat(size);
  const head = { x: 0, y: 0, z: 4, dirKey: 'PZ' };
  const player = makePlayer(head, size);
  const blank = makeCubies(size);
  const flipped = flipStickerPair(blank, size, 0, 3, 4, 'PZ', buildManifoldGridMap(blank, size));
  const sources = pairs(flipped, size);
  const tick = (n, provided = sources) => { for (let i = 0; i < n; i++) stepStoryCombat(c, .05, player, 3, provided); };
  c.quiet = 0; tick(1); expect(c.warning).toBe(2.5);
  tick(60, pairs(blank, size));
  expect(c.encounter).toBe(false);
  expect(c.kills).toBe(0);
  expect(c.enemies).toHaveLength(0);
  for (const type of ['crawler', 'scout', 'brute']) {
    c.quiet = 0; tick(52);
    expect(c.enemies[0].type).toBe(type);
    expect(isFlippedEnemySource(flipped, c.enemies[0].tile)).toBe(true);
    c.enemies[0].freeze = 15; c.fireHeld = true;
    tick(120);
    expect(c.killsByType[type]).toBe(1);
    expect(c.encounter).toBe(false);
  }
  c.quiet = 0; tick(120);
  expect(c.encounter).toBe(false);
  expect(c.won).toBe(false);
});
