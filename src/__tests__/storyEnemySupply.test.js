import { expect, it } from 'vitest';
import { WORM_STORY_LEVELS, storyChecklist, storyOutcome, storyProgressText } from '../worm/story/levels.js';
import { storyOrbTarget } from '../worm/story/starGoals.js';
import { makeStoryCombat, stepStoryCombat } from '../worm/story/combat.js';
import { stageStory, replenishStoryTunnel } from '../worm/story/runtime.js';
import { isFlippedEnemySource, surfacePose } from '../worm/combat/portalCombat.js';
import { makeCubies } from '../game/cubeState.js';
import { buildManifoldGridMap, flipStickerPair } from '../game/manifoldLogic.js';
import { buildTunnelLookup } from '../worm/wormLogic.js';
import { makeWormSim } from '../worm/healerWorm/wormSim.js';

const pairs = (cubies, size) => [...buildTunnelLookup(cubies, size, buildManifoldGridMap(cubies, size)).values()]
  .filter(hit => !hit.reversed);
const makePlayer = (head, size) => ({
  head, heading: 'up', position: surfacePose(head, head, 0, size).position,
  phase: 'active', alive: true, healed: 0, protected: true, elementT: 0,
});

it.each(WORM_STORY_LEVELS)('level $id has no enemy kill objective in the map or HUD', level => {
  expect(level.mechanics ?? {}).not.toHaveProperty('kills');
  expect(storyChecklist(level).some(goal => goal.key === 'kills')).toBe(false);
  expect(level.goal).not.toMatch(/defeat \d+ enem/i);
  expect(storyProgressText(level, { elapsed: 0, kills: 0 })).not.toMatch(/enemies defeated/i);
});

it.each(WORM_STORY_LEVELS.filter(level => level.enemyEncounters))(
  'level $id has a real flipped source but awards every star with zero kills', level => {
    const size = level.cubeSize, sim = makeWormSim(size);
    const practice = stageStory(sim, size, level);
    const sources = pairs(practice.cubies, size);
    expect(sources.length).toBeGreaterThan(0);
    const mouth = sources[0].tunnel.entry;
    expect(isFlippedEnemySource(practice.cubies, mouth)).toBe(true);
    const metrics = {
      ...Object.fromEntries(storyChecklist(level).map(goal => [goal.key, goal.target])),
      elapsed: 1, orbs: storyOrbTarget(level), cuts: 0, landed: true, alive: true,
      remaining: 0, tailClear: true, rotationSettled: true, kills: 0,
    };
    expect(storyOutcome(level, metrics)).toMatchObject({ stars: 3 });
    expect(storyChecklist(level, metrics).every(goal => goal.done)).toBe(true);
    const [required] = storyChecklist(level);
    expect(storyOutcome(level, { ...metrics, [required.key]: required.target - 1, kills: 100 })).toBeNull();

    // Once the player earns the real tunnel goals and closes the mouths,
    // optional combat must not force a replacement open.
    sim.healed = level.target;
    sim.combat = makeStoryCombat(size);
    sim.combat.quiet = 0;
    Object.assign(practice.mechanics, practice.tunnelGoals);
    for (let i = 0; i < (practice.traversalTarget ?? 0); i++) practice.tunnels.add(i);
    const blank = makeCubies(size);
    expect(replenishStoryTunnel(sim, practice, { cubies: blank }, size)).toBeNull();
  },
);

it('cancels a sealed tile during windup and caps real flipped-tile spawns even when none are killed', () => {
  const size = 5, c = makeStoryCombat(size);
  const player = makePlayer({ x: 0, y: 0, z: 4, dirKey: 'PZ' }, size);
  const blank = makeCubies(size);
  const flipped = flipStickerPair(blank, size, 0, 3, 4, 'PZ', buildManifoldGridMap(blank, size));
  const sources = pairs(flipped, size);
  const tick = (n, provided = sources) => { for (let i = 0; i < n; i++) stepStoryCombat(c, .05, player, 3, provided); };
  c.quiet = 0; tick(1); expect(c.warning).toBe(2.5);
  tick(60, pairs(blank, size));
  expect(c.encounter).toBe(false);
  expect(c.encounters).toBe(0);
  for (const type of ['crawler', 'scout', 'brute']) {
    c.quiet = 0; tick(52);
    expect(c.enemies[0].type).toBe(type);
    expect(isFlippedEnemySource(flipped, c.enemies[0].tile)).toBe(true);
    tick(441); // Let the actual encounter expire without firing.
    expect(c.encounter).toBe(false);
    expect(c.enemies).toHaveLength(0);
  }
  c.quiet = 0; tick(120);
  expect(c.encounters).toBe(3);
  expect(c.kills).toBe(0);
  expect(c.encounter).toBe(false);
  expect(c.won).toBe(false);
});
