// node scripts/measureCascade.mjs [seeds per cell] [intensity]
// Virtual active time, 20 scramble moves, one attempted tap per five seconds on three visible faces.
import { makeCubies } from '../src/game/cubeState.js';
import { createChaosSim } from '../src/game/chaosSim.js';
import { applyTileMove } from '../src/game/tileOrientation.js';
import { buildManifoldGridMap } from '../src/game/manifoldLogic.js';
import { isHealable } from '../src/game/chaosHeal.js';
import { buyCascadeTool, newCascade, toolPrice } from '../src/game/cascadeEconomy.js';
import { createHealController } from '../src/chaos/healController.js';

function run(size, cap, intensity, policy, seed) {
  let t = 0, chain = 0, conway = 0, nextTurn = 400, nextTap = 5000;
  let firstBuy = null, firstHeal = null, firstAffordable = null;
  Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const moves = Array.from({ length: 20 }, () => ({
    axis: ['row','col','depth'][Math.floor(Math.random()*3)], sliceIndex: Math.floor(Math.random()*size), dir: Math.random()<0.5 ? -1 : 1,
  }));
  let cubies = makeCubies(size);
  for (const move of moves) cubies = applyTileMove(cubies, size, move).cubies;
  const sim = createChaosSim({ cubies, size, chaosLevel: intensity, flipCap: cap, cascade: true, now: () => t });
  let state = { size, cubies, disparityRoundId: 1, chaosLevel: intensity, disparityFlipCap: cap, disparityGameLength: 'medium',
    chaosFocusFaces: [], chaosResyncEpoch: 0, disparityParityScore: 0, cubiePops: {} };
  state.cascadeRun = newCascade(1, state);
  const heals = createHealController({ getState: () => state, setState: patch => {
    state = { ...state, ...patch };
    if (patch.cubies) {
      sim.syncCubies(patch.cubies);
      firstHeal ??= t;
      if (firstAffordable == null && state.cascadeRun.charge >= toolPrice(state.cascadeRun,'bridge')) firstAffordable = t;
    }
  } });
  while (t < 360000 && !sim.isFinished()) {
    t += 40; chain += 40; conway += 40;
    if (moves.length && t >= nextTurn) {
      const m = moves.pop(); sim.rotateSlice({ ...m, dir: -m.dir }); nextTurn += 1500;
    }
    if (chain >= sim.chainPeriod()) { sim.chainTick(chain); chain = 0; }
    if (!sim.isFinished() && conway >= sim.conwayPeriod()) { sim.conwayTick(); conway = 0; }
    if (sim.isFinished()) break;
    state.cubies = sim.getState();
    heals.advance(40);
    if (policy === 'passive' || t < nextTap) continue;
    nextTap += 5000;
    const targets = [...buildManifoldGridMap(state.cubies,size).values()].filter(tile =>
      ['PX','PY','PZ'].includes(tile.dirKey) && isHealable(tile.sticker,cap));
    if (targets.length) heals.tap(targets[Math.floor(Math.random()*targets.length)]);
    const tools = policy === 'worm-first' ? ['worm','amplifier','bridge'] : policy === 'yield-first' ? ['amplifier','worm','bridge'] : [];
    for (const tool of tools) {
      const old = state.cascadeRun, price = toolPrice(old,tool);
      if (price === null) continue;
      state.cascadeRun = buyCascadeTool(old,tool,price);
      if (state.cascadeRun !== old) firstBuy ??= t;
      break;
    }
  }
  const round = state.cascadeRun;
  return { time:t/1000, finished:sim.isFinished(), first:firstBuy, firstHeal, firstAffordable,
    score:round.score, biggest:round.biggest, purchases:round.amplifier + Number(round.worm) + round.bridgesBought,
    pulseAttempts:round.pulses, pulseRepairs:round.helperScore/3, manualShare:round.score ? round.manualScore/round.score : 0 };

}

const n = Number(process.argv[2] || 5), intensity = Number(process.argv[3] || 3);
if (!Number.isInteger(n) || n < 1 || ![1,2,3,4,5].includes(intensity)) throw Error('Expected a positive number of seeds and intensity 1–5');
function median(xs) {
  xs.sort((a,b) => a-b);
  return xs.length ? ((xs[(xs.length-1)>>1]+xs[xs.length>>1])/2).toFixed(1) : '';
}
console.log('size,cap,policy,finished,seeds,median_seconds,median_first_heal_seconds,median_first_affordable_seconds,median_first_purchase_seconds,median_score,median_purchases,median_largest_wave,median_manual_share,successful_pulses,attempted_pulses');
for (const size of [2,3,4,5]) for (const cap of [3,8,13,20]) {
  for (const policy of ['passive','manual','worm-first','yield-first']) {
    const trials = Array.from({length:n},(_,i)=>run(size,cap,intensity,policy,73+1009*i));
    const done = trials.filter(r=>r.finished);
    const timing = key => median(trials.flatMap(r => r[key] == null ? [] : [r[key] / 1000]));
    const summary = key => median(trials.map(r => r[key]));
    const total = key => trials.reduce((s,r) => s + r[key], 0);
    console.log([size, cap, policy, done.length, n, median(done.map(r => r.time)), timing('firstHeal'),
      timing('firstAffordable'), timing('first'), summary('score'), summary('purchases'), summary('biggest'),
      summary('manualShare'), total('pulseRepairs'), total('pulseAttempts')].join(','));
  }
}
