import { collectHealWave, isHealable } from './chaosHeal.js';
import { getManifoldGridId } from './gridIds.js';
import { getManifoldNeighbors } from './manifoldLogic.js';

const stickerAt = (cube, p) => cube[p.x]?.[p.y]?.[p.z]?.stickers[p.dirKey];
const neighbors = (p, size) => getManifoldNeighbors(p.x, p.y, p.z, p.dirKey, size);
const idAt = (cube, size, p) => getManifoldGridId(stickerAt(cube, p), size);

export function healPlan(cube, size, origin, cap, armed) {
  const toIds = rings => rings.map(ring => ring.map(p => idAt(cube, size, p)));
  const rings = collectHealWave(cube, size, origin, cap);
  const base = toIds(rings);
  if (!armed || !base.length) return { base, bridge: null };
  const claimed = new Set(base.flat());
  let best = null;
  // Every candidate component is enumerated once even if several boundary tiles touch it.
  const boundaries = [];
  for (const tile of rings.flat()) {
    for (const gap of neighbors(tile, size)) {
      const st = stickerAt(cube, gap);
      if (!st || st.curr !== st.orig || st.flips >= cap) continue;
      for (const entry of neighbors(gap, size)) {
        if (isHealable(stickerAt(cube, entry), cap))
          boundaries.push({ from: idAt(cube, size, tile), gap: idAt(cube, size, gap), entry: idAt(cube, size, entry), tile: entry });
      }
    }
  }
  boundaries.sort((a, b) => a.entry.localeCompare(b.entry) || a.gap.localeCompare(b.gap) || a.from.localeCompare(b.from));
  for (const { entry, gap, from, tile } of boundaries) {
    if (claimed.has(entry)) continue;
    const waves = toIds(collectHealWave(cube, size, tile, cap));
    const ids = waves.flat();
    for (const id of ids) claimed.add(id);
    if (!best || ids.length > best.count) best = { from, gap, entry, waves, count: ids.length };
  }
  return { base, bridge: best };
}

export function canCross(cube, size, cap, map, bridge) {
  const gap = map.get(bridge.gap);
  if (!gap) return false;
  const st = stickerAt(cube, gap);
  if (!st || st.curr !== st.orig || st.flips >= cap) return false;
  const around = neighbors(gap, size).map(p => idAt(cube, size, p));
  return around.includes(bridge.from) && around.includes(bridge.entry) &&
    map.get(bridge.from)?.sticker.flips < cap && isHealable(map.get(bridge.entry)?.sticker, cap);
}

export function pulseTarget(map, cap, focus, reserved) {
  let best = null;
  let bestRank = -1;
  for (const [id, { sticker }] of map) {
    if (!isHealable(sticker, cap)) continue;
    const rank = (reserved.has(id) ? 0 : 2 * cap) + (focus.includes(sticker.orig) ? cap : 0) + sticker.flips;
    if (rank > bestRank || (rank === bestRank && id < best)) { best = id; bestRank = rank; }
  }
  return best;
}
