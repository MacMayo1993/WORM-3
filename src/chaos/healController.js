// One controller per live cube. Jobs carry sticker identities across slice rotations.
import { buildManifoldGridMap, findAntipodalStickerByGrid } from '../game/manifoldLogic.js';
import { getManifoldGridId } from '../game/gridIds.js';
import { healTilePair, isHealable } from '../game/chaosHeal.js';
import { canCross, healPlan, pulseTarget } from '../game/cascadeTargets.js';
import { PULSE_MS } from '../game/cascadeEconomy.js';
import { countDeadTiles } from '../game/chaosMetrics.js';
import { recordChaosHealing } from '../game/chaosExperience.js';
import { EARN_DISPARITY_TILE_RESTORE } from '../utils/economyConstants.js';
import { pruneExpiredFx } from '../utils/transientFx.js';

export function createHealController(store, project = () => null, sound = () => {}) {
  const jobs = [];
  let sequence = 0;
  let clock = 0;
  let pulseElapsed = 0;
  let round, start, size;
  const live = () => {
    const s = store.getState();
    if (round !== s.disparityRoundId || start !== s.chaosExperience?.startedAt || size !== s.size) {
      jobs.length = 0;
      clock = pulseElapsed = 0;
      round = s.disparityRoundId; start = s.chaosExperience?.startedAt; size = s.size;
    }
    if (!s.chaosLevel || s.disparityWinner || s.showMainMenu || s.chaosExperience?.endedAt != null) {
      jobs.length = 0;
      return null;
    }
    return s;
  };

  function commit(job, ids, source, map) {
    const state = store.getState();
    const cap = state.disparityFlipCap;
    const now = performance.now();
    const pops = {};
    const changed = [];
    let count = 0;
    let cube = state.cubies;
    for (const id of ids) {
      const tile = map.get(id);
      if (!tile || job.seen.has(id)) continue;
      const step = healTilePair(cube, size, map, tile, cap);
      if (!step.healed.length) continue;
      for (const h of step.healed) {
        const st = cube[h.x][h.y][h.z].stickers[h.dirKey];
        const healedId = getManifoldGridId(st, size);
        job.seen.add(healedId);
        if (st.curr !== st.orig) changed.push(healedId);
        pops[[h.x,h.y,h.z].join(',')] = { startMs: now, durationMs: 500 };
      }
      cube = step.cubies;
      count++;
    }
    if (!count) return false;
    const pp = source === 'manual' ? count * EARN_DISPARITY_TILE_RESTORE : 0;
    const patch = {
      cubies: cube, cubiePops: { ...pruneExpiredFx(state.cubiePops, now), ...pops },
      disparityParityScore: state.disparityParityScore + pp,
      chaosExperience: recordChaosHealing(state.chaosExperience, changed, pp),
      chaosResyncEpoch: state.chaosResyncEpoch + 1,
    };
    const run = state.cascadeRun;
    if (run) {
      const helper = source === 'worm';
      const gain = count * (helper ? 3 : source === 'manual' ? job.yield : 1);
      job.gain += gain; job.stickers += changed.length; job.operations += count;
      const record = !helper && job.operations >= 3 && job.operations > run.biggest;
      const label = { record, id: job.id, at: now, point: job.point, gain: job.gain, stickers: job.stickers, helper };
      const labels = [...run.labels.filter(l => l.id !== job.id && now - l.at < 1300), label].slice(-3);
      patch.cascadeRun = { ...run, labels, score: run.score + gain, charge: run.charge + gain,
        biggest: helper ? run.biggest : Math.max(run.biggest, job.operations),
        manualScore: run.manualScore + (helper ? 0 : gain), helperScore: run.helperScore + (helper ? gain : 0),
        bridge: source === 'bridge' && !job.crossed ? false : run.bridge };
      if (!job.sounded) { sound(helper ? 'beacon' : 'chaosZap'); job.sounded = true; }
    }
    store.setState(patch);
    return true;
  }

  function beat(job, map) {
    const i = job.index++;
    const bridge = job.plan.bridge;
    if (i < job.plan.base.length) {
      commit(job, job.plan.base[i], 'manual', map);
    } else {
      const run = store.getState().cascadeRun;
      if (!job.crossed && (!run?.bridge || run.bridgesBought !== job.bridgeSerial ||
          !canCross(store.getState().cubies, size, store.getState().disparityFlipCap, map, bridge))) return true;
      const applied = commit(job, bridge.waves[i - job.plan.base.length], 'bridge', map);
      if (!job.crossed && !applied) return true;
      job.crossed = true;
    }
    return job.index >= job.plan.base.length + (bridge?.waves.length || 0);
  }

  function finish(job) {
    const run = store.getState().cascadeRun;
    if (run && job.gain) store.setState({ cascadeRun: { ...run, announcement:
      'Cascade +' + job.gain + ', ' + job.stickers + ' stickers restored.' } });
  }

  function createJob(point) {
    return { id: ++sequence, gain: 0, stickers: 0, operations: 0, index: 0, point, seen: new Set() };
  }

  function tap(tile, point) {
    const s = live();
    if (!s || !tile || !isHealable(s.cubies[tile.x]?.[tile.y]?.[tile.z]?.stickers[tile.dirKey], s.disparityFlipCap)) return false;
    const map = buildManifoldGridMap(s.cubies, size);
    const plan = healPlan(s.cubies, size, tile, s.disparityFlipCap, s.cascadeRun?.bridge);
    const job = { ...createJob(point || project(tile)), plan, yield: 1 + (s.cascadeRun?.amplifier || 0),
      bridgeSerial: s.cascadeRun?.bridgesBought, next: clock + 130 };
    if (beat(job, map)) finish(job); else jobs.push(job);
    return true;
  }

  function advance(ms) {
    const s = live();
    if (!s || !Number.isFinite(ms) || ms <= 0) return;
    clock += ms;
    for (const job of jobs.slice()) {
      if (job.next > clock) continue;
      job.next = clock + 130;
      const state = store.getState();
      if (beat(job, buildManifoldGridMap(state.cubies, size))) {
        jobs.splice(jobs.indexOf(job), 1);
        finish(job);
      }
    }
    const state = store.getState();
    const run = state.cascadeRun;
    if (!run?.worm || state.animState || state.projectiscopeEditing) return;
    pulseElapsed += ms;
    if (pulseElapsed >= PULSE_MS) {
      pulseElapsed = 0;
      // Reserve the final six for the player; a helper can otherwise repeatedly
      // repair the same last threatened pair on high-cap boards.
      if (6 * size * size - countDeadTiles(state.cubies, size, state.disparityFlipCap) <= 6) return;
      const map = buildManifoldGridMap(state.cubies, size);
      const reserved = new Set();
      for (const job of jobs) {
        const remaining = [...job.plan.base, ...(job.plan.bridge?.waves || [])].slice(job.index);
        for (const id of remaining.flat()) {
          reserved.add(id);
          const twin = findAntipodalStickerByGrid(map, map.get(id).sticker, size);
          if (twin) reserved.add(getManifoldGridId(twin.sticker, size));
        }
      }
      const id = pulseTarget(map, state.disparityFlipCap, state.chaosFocusFaces, reserved);
      const job = createJob(id ? project(map.get(id)) : null);
      if (id) commit(job, [id], 'worm', map);
      const latest = store.getState().cascadeRun;
      store.setState({ cascadeRun: { ...latest, pulses: latest.pulses + 1, pulseSeconds: 8 } });
    } else {
      const seconds = Math.ceil((PULSE_MS - pulseElapsed) / 1000);
      if (seconds !== run.pulseSeconds) store.setState({ cascadeRun: { ...run, pulseSeconds: seconds } });
    }
  }
  return { tap, advance };
}
