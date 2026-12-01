import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { makeCubies } from '../game/cubeState.js';
import { rotateSliceCubies } from '../game/cubeRotation.js';
import { buildManifoldGridMap } from '../game/manifoldLogic.js';
import { ANTIPODAL_COLOR } from '../utils/constants.js';
import {
  makeTunnelPath, buildTrefoilTunnelPathInto, buildTunnelPathInto, tunnelDockForCellInto,
  tunnelPathArcPointInto, tunnelPathArcTangentInto, tunnelPathRibbonInto, TUNNEL_MINI_FACE_R
} from '../utils/tunnelPath.js';
import {
  CUBE_ROTATIONS, DIR_NORMALS, TREFOIL_BRANCHES, makeTrefoilRoute, resolveTrefoilRouteInto,
  resolveTrefoilRouteForTunnelInto, solvedStickerFromGridId, trefoilBranchTemplate, trefoilPointInto,
  unitStickerPosition, warpPointInto, trefoilThroatDepth, setTunnelRouteMode, tunnelRoute, normalizeTunnelRoute
} from '../utils/trefoilRoute.js';
import { getManifoldGridId } from '../game/gridIds.js';

const SIZES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const gridId = (face, idx) => `M${face}-${String(idx).padStart(3, '0')}`;
const pad = (size, face) => Array.from({ length: size * size }, (_, i) => gridId(face, i + 1));

/** The mouth anchor the sim uses (wormLogic.buildTunnelPathForTunnel) at rest. */
const anchorOf = (cell, size) => {
  const k = (size - 1) / 2, n = DIR_NORMALS[cell.dirKey];
  return {
    v: new THREE.Vector3(cell.x - k + n[0] * 0.5, cell.y - k + n[1] * 0.5, cell.z - k + n[2] * 0.5),
    n: new THREE.Vector3(n[0], n[1], n[2])
  };
};

const route = makeTrefoilRoute();
function buildFor(path, idA, liveA, idB, liveB, size) {
  resolveTrefoilRouteInto(route, idA, liveA, idB, liveB, size);
  const a = anchorOf(liveA, size), b = anchorOf(liveB, size);
  return buildTrefoilTunnelPathInto(path, a.v, a.n, b.v, b.n, route, size);
}

const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _q = new THREE.Vector3();
/** Distance from a point to the antipodal core's box. */
const coreBoxDistance = p => Math.hypot(
  Math.max(0, Math.abs(p.x) - TUNNEL_MINI_FACE_R), Math.max(0, Math.abs(p.y) - TUNNEL_MINI_FACE_R), Math.max(0, Math.abs(p.z) - TUNNEL_MINI_FACE_R));

/** Samples a built path: finite, clearances and the tightest bend. */
function survey(path, size, steps = 240) {
  let finite = true, minCore = Infinity, maxInterior = 0, minRadius = Infinity;
  const throat = trefoilThroatDepth(size / 2);
  const h = path.total / steps;
  for (let i = 0; i <= steps; i++) {
    const s = i * h;
    tunnelPathArcPointInto(_p, path, s);
    tunnelPathArcTangentInto(_t, path, s);
    if (![_p.x, _p.y, _p.z, _t.x, _t.y, _t.z].every(Number.isFinite)) finite = false;
    minCore = Math.min(minCore, coreBoxDistance(_p));
    const m = Math.max(Math.abs(_p.x), Math.abs(_p.y), Math.abs(_p.z));
    if (s > throat + 0.05 && s < path.total - throat - 0.05) maxInterior = Math.max(maxInterior, m);
    if (i > 0) {
      const turn = _t.angleTo(_q);
      if (turn > 1e-9) minRadius = Math.min(minRadius, h / turn);
    }
    _q.copy(_t);
  }
  return { finite, minCore, maxInterior, minRadius };
}

// The worm's head is 0.115 across its radius: the route keeps well clear of the
// core's box, and away from its throats a head's width inside the outer faces.
const CORE_GAP = 0.3;
// Bends: the core route's own tightest is about 0.075 solved and 0.034–0.058 on
// a scramble (measured over these same scrambles). The trefoil matches that on
// 2×2–4×4, where the trefoil is about the cube's own size, and is far gentler
// from 5×5 up.
const MIN_BEND = 0.075;
// From 5×5 up every bend stays above the ridden band's half-width (0.18), so
// its inner edge never pinches into a V where a throat meets the sweep.
const MIN_FILLET = 0.2;
// The band's edges keep at least this share of the centreline's progress.
const BAND_FOLD_FLOOR = 0.1;
// Scrambled, 2×2–4×4 keep above 0.05 (once 0.028, before a scrambled loop
// stopped leaving a cusp) and 5×5 up above 0.08.
const minBendScrambled = size => (size >= 5 ? 0.08 : 0.05);

describe('trefoil reference curve', () => {
  it('visits the six face centres at its marked parameters', () => {
    const p = [0, 0, 0];
    const visits = [[0, [1, 0, 0]], [Math.PI / 6, [0, 0, -1]], [2 * Math.PI / 3, [0, 0, 1]],
      [5 * Math.PI / 6, [0, -1, 0]], [4 * Math.PI / 3, [0, 1, 0]], [3 * Math.PI / 2, [-1, 0, 0]]];
    for (const [t, target] of visits) {
      trefoilPointInto(p, t);
      for (let c = 0; c < 3; c++) expect(p[c]).toBeCloseTo(target[c], 12);
    }
  });

  it('each long branch is a quarter of the parameter cycle', () => {
    for (const [a, b] of TREFOIL_BRANCHES) expect(b - a).toBeCloseTo(Math.PI / 2, 12);
  });

  it('the warp carries each visit onto its family sticker', () => {
    const p = [1, 0, 0];
    warpPointInto(p, 0.5, -0.25);
    expect(p).toEqual([1, 0.5, -0.25]);
  });
});

describe('solved identity', () => {
  it('inverts the grid ID for every sticker of every size', () => {
    for (const size of SIZES) {
      const cubies = makeCubies(size);
      for (const [id, loc] of buildManifoldGridMap(cubies, size)) {
        const solved = solvedStickerFromGridId(id, size);
        expect(solved).toEqual({ x: loc.x, y: loc.y, z: loc.z, dirKey: loc.dirKey });
        expect(getManifoldGridId(loc.sticker, size)).toBe(id);
      }
    }
  });

  it('every antipodal pair is a point reflection, one family per (u, v) and three pairs per family', () => {
    for (const size of SIZES) {
      const families = new Map();
      for (const face of [1, 2, 3]) {
        for (const [i, idA] of pad(size, face).entries()) {
          const idB = gridId(ANTIPODAL_COLOR[face], i + 1);
          const a = solvedStickerFromGridId(idA, size), b = solvedStickerFromGridId(idB, size);
          const pa = unitStickerPosition(a, size), pb = unitStickerPosition(b, size);
          pa.forEach((x, c) => expect(x).toBeCloseTo(-pb[c], 12));
          resolveTrefoilRouteInto(route, idA, a, idB, b, size);
          expect(route.valid).toBe(true);
          expect(route.rotA).toBe(0);
          expect(route.rotB).toBe(0);
          const key = `${route.u.toFixed(6)},${route.v.toFixed(6)}`;
          families.set(key, (families.get(key) ?? 0) + 1);
        }
      }
      expect(families.size).toBe(size * size);
      for (const count of families.values()) expect(count).toBe(3);
    }
  });

  it('the branch template starts and ends exactly on the pair', () => {
    for (const size of [2, 3, 4, 15]) {
      for (const [i, idA] of pad(size, 4).entries()) { // NZ, the negative face of z
        const idB = gridId(1, i + 1);
        const a = solvedStickerFromGridId(idA, size), b = solvedStickerFromGridId(idB, size);
        resolveTrefoilRouteInto(route, idA, a, idB, b, size);
        expect(route.forward).toBe(true);
        const t = trefoilBranchTemplate(route.axis, route.u, route.v), end = t.length - 3;
        const pa = unitStickerPosition(a, size), pb = unitStickerPosition(b, size);
        for (let c = 0; c < 3; c++) {
          expect(t[c]).toBeCloseTo(pa[c], 9);
          expect(t[end + c]).toBeCloseTo(pb[c], 9);
        }
      }
    }
  });

  it('rejects stickers that are not an antipodal pair', () => {
    const a = solvedStickerFromGridId('M1-001', 3), b = solvedStickerFromGridId('M4-002', 3);
    expect(resolveTrefoilRouteInto(route, 'M1-001', a, 'M4-002', b, 3).valid).toBe(false);
    expect(resolveTrefoilRouteInto(route, 'nope', a, 'M4-001', b, 3).valid).toBe(false);
  });

  it('has the 24 rotations of the cube, identity first', () => {
    expect(CUBE_ROTATIONS).toHaveLength(24);
    expect(CUBE_ROTATIONS[0]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(new Set(CUBE_ROTATIONS.map(m => m.join())).size).toBe(24);
  });
});

describe('solved trefoil routes, every pair at every size', () => {
  it('are finite, clear of the core, inside the cube and no tighter than the core route', () => {
    for (const size of SIZES) {
      const path = makeTunnelPath();
      for (const face of [1, 2, 3, 4, 5, 6]) {
        for (const [i, idA] of pad(size, face).entries()) {
          const idB = gridId(ANTIPODAL_COLOR[face], i + 1);
          buildFor(path, idA, solvedStickerFromGridId(idA, size), idB, solvedStickerFromGridId(idB, size), size);
          expect(path.route).toBe('trefoil');
          expect(path.total).toBeGreaterThan(0);
          const s = survey(path, size);
          expect(s.finite).toBe(true);
          expect(s.minCore).toBeGreaterThan(CORE_GAP);
          expect(s.maxInterior).toBeLessThan(size / 2 - 0.1);
          expect(s.minRadius).toBeGreaterThan(MIN_BEND);
        }
      }
    }
  });

  it('round the turn from each straight throat into the sweep (no fold in the band)', () => {
    // The throat runs straight down while the trefoil leaves along the face; they
    // used to meet in a near-square corner (radius 0.16 on a 5×5), a visible fold.
    for (const size of [5, 6, 8, 10, 15]) {
      const path = makeTunnelPath();
      let tightest = Infinity;
      for (const face of [1, 2, 3]) {
        for (const [i, idA] of pad(size, face).entries()) {
          const idB = gridId(ANTIPODAL_COLOR[face], i + 1);
          buildFor(path, idA, solvedStickerFromGridId(idA, size), idB, solvedStickerFromGridId(idB, size), size);
          tightest = Math.min(tightest, survey(path, size, 320).minRadius);
        }
      }
      expect(tightest, `${size}×${size}`).toBeGreaterThan(MIN_FILLET);
    }
  });

  it('meet both mouths along their normals', () => {
    const size = 3, path = makeTunnelPath();
    const a = solvedStickerFromGridId('M1-001', size), b = solvedStickerFromGridId('M4-001', size);
    buildFor(path, 'M1-001', a, 'M4-001', b, size);
    tunnelPathArcTangentInto(_t, path, 0.01);
    expect(_t.dot(new THREE.Vector3(0, 0, -1))).toBeGreaterThan(0.999);
    tunnelPathArcTangentInto(_t, path, path.total - 0.01);
    expect(_t.dot(new THREE.Vector3(0, 0, -1))).toBeGreaterThan(0.999);
    tunnelPathArcPointInto(_p, path, 0);
    expect(_p.distanceTo(anchorOf(a, size).v)).toBeLessThan(1e-9);
  });

  it('F1 ↔ B7 on a 3×3 bends round the centre, not through it', () => {
    // The knots site's F1 is the Front face's top-left; its partner is B7.
    const size = 3, path = makeTunnelPath();
    const front = solvedStickerFromGridId('M1-001', size), back = solvedStickerFromGridId('M4-001', size);
    buildFor(path, 'M1-001', front, 'M4-001', back, size);
    expect(coreBoxDistance(path.core)).toBeGreaterThan(CORE_GAP);
    const straight = makeTunnelPath();
    const fa = anchorOf(front, size), ba = anchorOf(back, size);
    buildTunnelPathInto(straight, fa.v, fa.n, ba.v, ba.n);
    expect(straight.core.length()).toBe(0);
  });
});

describe('the same route ridden either way', () => {
  it('reversing the mouths gives the same points, in reverse', () => {
    for (const size of [2, 3, 5, 8]) {
      const fwd = makeTunnelPath(), back = makeTunnelPath();
      for (const [i, idA] of pad(size, 2).entries()) {
        const idB = gridId(5, i + 1);
        const a = solvedStickerFromGridId(idA, size), b = solvedStickerFromGridId(idB, size);
        buildFor(fwd, idA, a, idB, b, size);
        buildFor(back, idB, b, idA, a, size);
        expect(back.total).toBeCloseTo(fwd.total, 6);
        for (let k = 0; k <= 20; k++) {
          tunnelPathArcPointInto(_p, fwd, fwd.total * k / 20);
          tunnelPathArcPointInto(_q, back, back.total * (1 - k / 20));
          expect(_p.distanceTo(_q)).toBeLessThan(1e-4);
        }
      }
    }
  });

  // A scrambled route whose folds are cut must still be one route: the band is
  // built from one mouth and a rider can enter at either. Cutting once read its
  // own fresh marks while it widened them, so the order folds were met in
  // changed the cut (0.02 apart on this 4×4 pair, ridden either way).
  const reversalGap = (idA, a, idB, b, size) => {
    const fwd = makeTunnelPath(), back = makeTunnelPath();
    buildFor(fwd, idA, a, idB, b, size);
    buildFor(back, idB, b, idA, a, size);
    let gap = Math.abs(back.total - fwd.total);
    for (let k = 0; k <= 40; k++) {
      tunnelPathArcPointInto(_p, fwd, fwd.total * k / 40);
      tunnelPathArcPointInto(_q, back, back.total * (1 - k / 40));
      gap = Math.max(gap, _p.distanceTo(_q));
    }
    return gap;
  };

  it('is the same route either way where a scramble\'s folds are cut', () => {
    const a = { x: 1, y: 1, z: 3, dirKey: 'PZ' }, b = { x: 1, y: 0, z: 2, dirKey: 'NY' };
    expect(reversalGap('M1-010', a, 'M4-010', b, 4)).toBeLessThan(1e-6);
  });

  it('is the same route either way on every scrambled pair, 2×2 to 8×8', () => {
    for (const size of [2, 3, 4, 5, 6, 8]) {
      let worst = 0;
      for (const seed of [1, 2, 3]) {
        const { cubies } = scramble(size, 20, seed * 613 + size);
        for (const { idA, idB, a, b } of livePairs(cubies, size)) worst = Math.max(worst, reversalGap(idA, a, idB, b, size));
      }
      expect(worst, `${size}×${size}`).toBeLessThan(1e-6);
    }
  });
});

// ── Scrambles: the game's own slice turns and partner lookup ────────────────

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const AXES = ['col', 'row', 'depth'];
function scramble(size, turns, seed) {
  const rand = seeded(seed);
  let cubies = makeCubies(size);
  const moves = [];
  for (let i = 0; i < turns; i++) {
    const move = [AXES[Math.floor(rand() * 3)], Math.floor(rand() * size), rand() < 0.5 ? 1 : -1];
    moves.push(move);
    cubies = rotateSliceCubies(cubies, size, ...move);
  }
  return { cubies, moves };
}
function livePairs(cubies, size) {
  const map = buildManifoldGridMap(cubies, size);
  const pairs = [];
  for (const face of [1, 2, 3]) {
    for (const idA of pad(size, face)) {
      const idB = gridId(ANTIPODAL_COLOR[face], Number(idA.slice(3)));
      const a = map.get(idA), b = map.get(idB);
      pairs.push({ idA, idB, a: { x: a.x, y: a.y, z: a.z, dirKey: a.dirKey }, b: { x: b.x, y: b.y, z: b.z, dirKey: b.dirKey } });
    }
  }
  return pairs;
}

describe('scrambled trefoil routes', () => {
  it('each mouth rotation carries its solved sticker exactly onto the live one', () => {
    for (const size of [2, 3, 4, 7]) {
      const { cubies } = scramble(size, 30, 11 * size);
      for (const { idA, idB, a, b } of livePairs(cubies, size)) {
        resolveTrefoilRouteInto(route, idA, a, idB, b, size);
        expect(route.valid).toBe(true);
        const k = (size - 1) / 2;
        for (const [id, live, rot] of [[idA, a, route.rotA], [idB, b, route.rotB]]) {
          const s = solvedStickerFromGridId(id, size), m = CUBE_ROTATIONS[rot];
          const x = s.x - k, y = s.y - k, z = s.z - k;
          expect(m[0] * x + m[1] * y + m[2] * z).toBeCloseTo(live.x - k, 9);
          expect(m[3] * x + m[4] * y + m[5] * z).toBeCloseTo(live.y - k, 9);
          expect(m[6] * x + m[7] * y + m[8] * z).toBeCloseTo(live.z - k, 9);
        }
      }
    }
  });

  it('every pair at every size stays finite, off the core, inside the cube and smooth', () => {
    const counts = { same: 0, adjacent: 0, opposite: 0 };
    for (const size of SIZES) {
      const path = makeTunnelPath();
      for (const seed of [1, 2]) {
        const { cubies } = scramble(size, 24, seed * 977 + size);
        for (const { idA, idB, a, b } of livePairs(cubies, size)) {
          buildFor(path, idA, a, idB, b, size);
          const dot = DIR_NORMALS[a.dirKey].reduce((sum, x, i) => sum + x * DIR_NORMALS[b.dirKey][i], 0);
          counts[dot > 0 ? 'same' : dot < 0 ? 'opposite' : 'adjacent']++;
          const s = survey(path, size, 160);
          expect(s.finite).toBe(true);
          expect(s.minCore).toBeGreaterThan(CORE_GAP);
          expect(s.maxInterior).toBeLessThan(size / 2 - 0.1);
          expect(s.minRadius).toBeGreaterThan(minBendScrambled(size));
        }
      }
    }
    // The sweep reached every relation between the two mouths.
    expect(counts.same).toBeGreaterThan(50);
    expect(counts.adjacent).toBeGreaterThan(50);
    expect(counts.opposite).toBeGreaterThan(50);
  });

  it('a scramble followed by its inverse restores every solved route', () => {
    const size = 4;
    const { cubies, moves } = scramble(size, 20, 5);
    let back = cubies;
    for (const [axis, slice, dir] of [...moves].reverse()) back = rotateSliceCubies(back, size, axis, slice, -dir);
    const solved = livePairs(makeCubies(size), size), restored = livePairs(back, size);
    const p1 = makeTunnelPath(), p2 = makeTunnelPath();
    restored.forEach((pair, i) => {
      buildFor(p1, pair.idA, pair.a, pair.idB, pair.b, size);
      buildFor(p2, solved[i].idA, solved[i].a, solved[i].idB, solved[i].b, size);
      expect(p1.total).toBeCloseTo(p2.total, 9);
      expect(p1.core.distanceTo(p2.core)).toBeLessThan(1e-9);
    });
  });

  it('a whole-cube turn turns the route with it', () => {
    const size = 3;
    let turned = makeCubies(size);
    for (let slice = 0; slice < size; slice++) turned = rotateSliceCubies(turned, size, 'row', slice, 1);
    const before = livePairs(makeCubies(size), size), after = livePairs(turned, size);
    const p1 = makeTunnelPath(), p2 = makeTunnelPath();
    before.forEach((pair, i) => {
      buildFor(p1, pair.idA, pair.a, pair.idB, pair.b, size);
      buildFor(p2, after[i].idA, after[i].a, after[i].idB, after[i].b, size);
      expect(p2.total).toBeCloseTo(p1.total, 9);
      // Same length and the same distance from the centre at every point: a rigid turn.
      for (let k = 0; k <= 10; k++) {
        tunnelPathArcPointInto(_p, p1, p1.total * k / 10);
        tunnelPathArcPointInto(_q, p2, p2.total * k / 10);
        expect(_q.length()).toBeCloseTo(_p.length(), 9);
      }
    });
  });
});

describe('tunnel descriptors and the band', () => {
  it('finds which grid ID sits at which mouth from the sorted pairId alone', () => {
    const size = 3;
    const { cubies } = scramble(size, 25, 3);
    const tr = makeTrefoilRoute();
    for (const { idA, idB, a, b } of livePairs(cubies, size)) {
      resolveTrefoilRouteInto(route, idA, a, idB, b, size);
      resolveTrefoilRouteForTunnelInto(tr, { entry: a, exit: b, pairId: [idA, idB].sort().join('|') }, size);
      expect(tr.valid).toBe(true);
      // Either the same assignment, or (for a 180° ambiguity) one giving the same route.
      const p1 = makeTunnelPath(), p2 = makeTunnelPath();
      const ea = anchorOf(a, size), eb = anchorOf(b, size);
      buildTrefoilTunnelPathInto(p1, ea.v, ea.n, eb.v, eb.n, route, size);
      buildTrefoilTunnelPathInto(p2, ea.v, ea.n, eb.v, eb.n, tr, size);
      expect(p2.core.distanceTo(p1.core)).toBeLessThan(1e-6);
    }
  });

  it('the band runs the whole route without a gap at its middle', () => {
    const size = 3, path = makeTunnelPath();
    const a = solvedStickerFromGridId('M2-004', size), b = solvedStickerFromGridId('M5-004', size);
    buildFor(path, 'M2-004', a, 'M5-004', b, size);
    tunnelPathRibbonInto(_p, path, 0.5);
    tunnelPathRibbonInto(_q, path, 0.5 + Number.EPSILON);
    expect(_p.distanceTo(_q)).toBeLessThan(1e-6);
    tunnelPathArcPointInto(_t, path, path.total / 2);
    expect(_p.distanceTo(_t)).toBeLessThan(1e-9);
  });

  it('caches by value and rebuilds when the route changes', () => {
    const size = 3, path = makeTunnelPath();
    const a = solvedStickerFromGridId('M3-001', size), b = solvedStickerFromGridId('M6-001', size);
    buildFor(path, 'M3-001', a, 'M6-001', b, size);
    const version = path.version;
    buildFor(path, 'M3-001', a, 'M6-001', b, size);
    expect(path.version).toBe(version);
    const dA = new THREE.Vector3(), dB = new THREE.Vector3();
    tunnelDockForCellInto(dA, a.x, a.y, a.z, a.dirKey, size);
    tunnelDockForCellInto(dB, b.x, b.y, b.z, b.dirKey, size);
    const ea = anchorOf(a, size), eb = anchorOf(b, size);
    buildTunnelPathInto(path, ea.v, ea.n, eb.v, eb.n, dA, dB);
    expect(path.route).toBe('core');
    expect(path.version).toBe(version + 1);
  });
});

describe('the route setting', () => {
  it('normalises to core unless trefoil is asked for', () => {
    expect(normalizeTunnelRoute('trefoil')).toBe('trefoil');
    expect(normalizeTunnelRoute(undefined)).toBe('core');
    expect(normalizeTunnelRoute('spiral')).toBe('core');
    setTunnelRouteMode('trefoil');
    expect(tunnelRoute.mode).toBe('trefoil');
    setTunnelRouteMode(null);
    expect(tunnelRoute.mode).toBe('core');
  });
});

// ── The game's own builders ──────────────────────────────────────────────────

import { buildTunnelLookup, buildTunnelPathForTunnel, reverseTunnel } from '../worm/wormLogic.js';
import { coreZoomLimit } from '../3d/antipodalCore.js';
import { tunnelRideTiming, CROSSING_SECONDS_MIN, CROSSING_SECONDS_MAX } from '../worm/healerWorm/tunnelTiming.js';
import { TUNNEL_ARM_SECONDS, TUNNEL_CROSSING_SECONDS } from '../worm/healerWorm/constants.js';
import { DEFAULT_SETTINGS } from '../utils/colorSchemes.js';
import { tunnelRideTwistAt, tunnelRideWidthAt, TUNNEL_RIDE_WIDTH, makeTunnelRideFrame, tunnelRideFrameInto, tunnelRideBandHalfWidthAt } from '../utils/tunnelRide.js';
import { resolveTrefoilRouteForMeshesInto } from '../utils/trefoilRoute.js';

/** Flip every sticker so every pair is a tunnel, after a scramble. */
function allTunnels(size, turns, seed) {
  const { cubies } = scramble(size, turns, seed);
  for (const plane of cubies) for (const row of plane) for (const cubie of row) {
    for (const sticker of Object.values(cubie.stickers)) sticker.curr = ANTIPODAL_COLOR[sticker.orig];
  }
  const seen = new Set(), tunnels = [];
  for (const { tunnel, tunnelKey } of buildTunnelLookup(cubies, size, buildManifoldGridMap(cubies, size)).values()) {
    if (seen.has(tunnelKey)) continue;
    seen.add(tunnelKey);
    tunnels.push(tunnel);
  }
  return tunnels;
}

describe('WORM rides on the trefoil route', () => {
  it('is off by default and only on when the player picks it', () => {
    expect(DEFAULT_SETTINGS.wormTunnelRoute).toBe('core');
    const [tunnel] = allTunnels(3, 0, 1);
    const path = makeTunnelPath();
    setTunnelRouteMode('core');
    buildTunnelPathForTunnel(path, tunnel, 3, 0);
    expect(path.route).toBe('core');
    setTunnelRouteMode('trefoil');
    try {
      buildTunnelPathForTunnel(path, tunnel, 3, 0);
      expect(path.route).toBe('trefoil');
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('every tunnel descriptor names the sticker at each mouth', () => {
    for (const tunnel of allTunnels(4, 12, 7)) {
      expect(solvedStickerFromGridId(tunnel.entryGridId, 4)).not.toBeNull();
      expect([tunnel.entryGridId, tunnel.exitGridId].sort().join('|')).toBe(tunnel.pairId);
    }
  });

  it('the core never swells for a trefoil ride, and does for a core ride', () => {
    const dock = new THREE.Vector3(0, TUNNEL_MINI_FACE_R, 0);
    expect(coreZoomLimit(dock, 5)).toBeGreaterThan(1);
    setTunnelRouteMode('trefoil');
    try {
      expect(coreZoomLimit(dock, 5)).toBe(1);
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('keeps the ride budget, with the crossing inside its clamps, on every size', () => {
    setTunnelRouteMode('trefoil');
    try {
      for (const size of [2, 3, 5, 8, 15]) {
        for (const tunnel of allTunnels(size, 16, size).slice(0, 40)) {
          const timing = tunnelRideTiming(tunnel, size, 0, TUNNEL_ARM_SECONDS, TUNNEL_CROSSING_SECONDS);
          expect(timing.armSeconds + timing.exitArmSeconds + timing.crossingSeconds).toBeCloseTo(2 * TUNNEL_ARM_SECONDS + TUNNEL_CROSSING_SECONDS, 6);
          expect(timing.crossingSeconds).toBeGreaterThanOrEqual(CROSSING_SECONDS_MIN);
          expect(timing.crossingSeconds).toBeLessThanOrEqual(CROSSING_SECONDS_MAX);
        }
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('the band (from meshes) and the sim (from the descriptor) ride the same route', () => {
    const size = 4;
    setTunnelRouteMode('trefoil');
    try {
      for (const tunnel of allTunnels(size, 20, 9).slice(0, 30)) {
        const sim = makeTunnelPath();
        buildTunnelPathForTunnel(sim, tunnel, size, 0);
        const { entry, exit } = tunnel;
        const band = makeTunnelPath(), route = makeTrefoilRoute();
        const meshIdx = c => c.x * size * size + c.y * size + c.z;
        resolveTrefoilRouteForMeshesInto(route, tunnel.entryGridId, meshIdx(entry), entry.dirKey, tunnel.exitGridId, meshIdx(exit), exit.dirKey, size);
        buildTrefoilTunnelPathInto(band, sim.vStart, sim.nStart, sim.vEnd, sim.nEnd, route, size);
        expect(band.total).toBeCloseTo(sim.total, 9);
        expect(band.core.distanceTo(sim.core)).toBeLessThan(1e-9);
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('keeps the lane (and the body fitted to it) full width, where a core ride pinches to its tile', () => {
    const size = 8;
    const a = solvedStickerFromGridId('M2-010', size), b = solvedStickerFromGridId('M5-010', size);
    const path = buildFor(makeTunnelPath(), 'M2-010', a, 'M5-010', b, size);
    for (let k = 0; k <= 10; k++) expect(tunnelRideWidthAt(path, path.total * k / 10, 0.12)).toBe(TUNNEL_RIDE_WIDTH);
    const core = makeTunnelPath(), ea = anchorOf(a, size), eb = anchorOf(b, size);
    buildTunnelPathInto(core, ea.v, ea.n, eb.v, eb.n);
    expect(tunnelRideWidthAt(core, core.total / 2, 0.12)).toBeCloseTo(0.12, 6);
  });

  it('spreads the band\'s half-twist over the bend instead of hiding it in the core', () => {
    const size = 5;
    const a = solvedStickerFromGridId('M1-007', size), b = solvedStickerFromGridId('M4-007', size);
    const path = buildFor(makeTunnelPath(), 'M1-007', a, 'M4-007', b, size);
    // At the crossing's edges (40% and 60% of the ride) the roll is well under
    // way; a core route holds it back until it is inside the core.
    expect(tunnelRideTwistAt(path, path.legArc0[2])).toBeGreaterThan(0.1);
    expect(tunnelRideTwistAt(path, path.legArc0[4])).toBeLessThan(0.9);
    const core = makeTunnelPath(), ea = anchorOf(a, size), eb = anchorOf(b, size);
    buildTunnelPathInto(core, ea.v, ea.n, eb.v, eb.n);
    expect(tunnelRideTwistAt(core, core.legArc0[2])).toBe(0);
    expect(tunnelRideTwistAt(path, 0)).toBe(0);
    expect(tunnelRideTwistAt(path, path.total)).toBe(1);
  });
});

import { makeCorePassage, updateCorePassage } from '../3d/corePassage.js';

describe('the core on a trefoil ride', () => {
  it('opens no passage or mirror room, and opens again for a core ride of the same tunnel', () => {
    const [tunnel] = allTunnels(5, 0, 1);
    const passage = makeCorePassage();
    setTunnelRouteMode('trefoil');
    try {
      updateCorePassage(passage, tunnel, 5, 0);
      expect(passage.uniforms.uPassageOpen.value).toBe(0);
      updateCorePassage(passage, tunnel, 5, 0);
      expect(passage.uniforms.uPassageOpen.value).toBe(0);
    } finally {
      setTunnelRouteMode('core');
    }
    updateCorePassage(passage, tunnel, 5, 0);
    expect(passage.uniforms.uPassageOpen.value).toBe(1);
  });
});

describe('a ride from the far mouth', () => {
  // useWormCrawler.resolveTunnel hands the sim the tunnel reversed. A copy that
  // swapped the mouths but not the grid IDs had the sim, camera and worm ride
  // the mirror branch while the band drew the true one: the worm rode beside
  // no band. reverseTunnel swaps everything that names a mouth.
  it('rides exactly the route the band draws, in reverse', () => {
    setTunnelRouteMode('trefoil');
    try {
      for (const [size, turns] of [[3, 0], [5, 0], [5, 14], [8, 20], [2, 9]]) {
        for (const tunnel of allTunnels(size, turns, size + turns)) {
          const band = makeTunnelPath(), ride = makeTunnelPath();
          buildTunnelPathForTunnel(band, tunnel, size, 0);
          buildTunnelPathForTunnel(ride, reverseTunnel(tunnel), size, 0);
          expect(ride.total).toBeCloseTo(band.total, 6);
          for (let k = 0; k <= 12; k++) {
            tunnelPathArcPointInto(_p, band, band.total * k / 12);
            tunnelPathArcPointInto(_q, ride, ride.total * (1 - k / 12));
            expect(_p.distanceTo(_q)).toBeLessThan(1e-4);
          }
        }
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('swaps every field that names a mouth, and nothing else', () => {
    const [tunnel] = allTunnels(4, 6, 2);
    const back = reverseTunnel(tunnel);
    expect(back.entry).toBe(tunnel.exit);
    expect(back.exit).toBe(tunnel.entry);
    expect(back.entryGridId).toBe(tunnel.exitGridId);
    expect(back.exitGridId).toBe(tunnel.entryGridId);
    expect(back.pairId).toBe(tunnel.pairId);
    expect(reverseTunnel(back)).toEqual(tunnel);
  });
});

describe('the ridden band', () => {
  // How far each band edge moves along the route for a step of the centreline,
  // at the worst sample: ≤ 0 means an edge runs backwards there, a fold. A band
  // 0.36 across that turns sideways tighter than its half-width folds; the
  // throat corners did on every 2×2 pair, and a 5×5 ride showed it as a V.
  function bandFold(path) {
    const f = makeTunnelRideFrame(), N = 480;
    const c = [], l = [], r = [];
    for (let i = 0; i <= N; i++) {
      const arc = path.total * i / N, half = tunnelRideBandHalfWidthAt(path, arc, TUNNEL_RIDE_WIDTH);
      tunnelRideFrameInto(f, path, arc);
      c.push(f.center.clone());
      l.push(f.floor.clone().addScaledVector(f.right, half));
      r.push(f.floor.clone().addScaledVector(f.right, -half));
    }
    let worst = Infinity;
    for (let i = 1; i <= N; i++) {
      const step = c[i].clone().sub(c[i - 1]), len2 = step.lengthSq();
      for (const edge of [l, r]) worst = Math.min(worst, edge[i].clone().sub(edge[i - 1]).dot(step) / len2);
    }
    return worst;
  }

  it('never folds, solved or scrambled, 2×2 to 8×8', () => {
    setTunnelRouteMode('trefoil');
    try {
      for (const [size, turns] of [[2, 0], [3, 0], [4, 0], [5, 0], [8, 0], [2, 9], [3, 14], [4, 16], [5, 18], [8, 20]]) {
        let worst = Infinity;
        for (const tunnel of allTunnels(size, turns, size * 7 + turns)) {
          const path = makeTunnelPath();
          buildTunnelPathForTunnel(path, { ...tunnel, padHeight: 0.3 }, size, 0);
          worst = Math.min(worst, bandFold(path));
        }
        expect(worst, `${size}×${size} after ${turns} turns`).toBeGreaterThan(BAND_FOLD_FLOOR);
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });
});

describe('scrambled rides have no cusps', () => {
  // Sampled finely enough to catch a reversal a few hundredths long. A scramble
  // can turn a branch so it doubles back under one face (most often on a
  // same-face return): smoothing ate only part of that loop and left a cusp,
  // radius 0.0024 on the 5×5 M1-007 → M4-007 ride on raised pads, and the
  // ride lens jumped a whole unit in a frame there.
  const tightest = path => {
    const N = 1200, h = path.total / N;
    let worst = Infinity;
    for (let i = 0; i <= N; i++) {
      tunnelPathArcTangentInto(_t, path, i * h);
      if (i) {
        const turn = _t.angleTo(_q);
        if (turn > 1e-9) worst = Math.min(worst, h / turn);
      }
      _q.copy(_t);
    }
    return worst;
  };

  it('on flat and raised mouths, 2×2 to 8×8', () => {
    setTunnelRouteMode('trefoil');
    try {
      for (const [size, turns] of [[2, 9], [3, 14], [4, 16], [5, 18], [8, 20]]) {
        for (const pads of [{}, { padHeight: 0.3, padExpansion: wormRaisedAmount(size) }, { padHeight: 0.3, padExpansion: 0.355 }]) {
          let worst = Infinity;
          for (const tunnel of allTunnels(size, turns, size * 31 + turns)) {
            const path = makeTunnelPath();
            buildTunnelPathForTunnel(path, { ...tunnel, ...pads }, size, 0);
            worst = Math.min(worst, tightest(path));
          }
          expect(worst, `${size}×${size} after ${turns} turns, pads ${JSON.stringify(pads)}`).toBeGreaterThan(minBendScrambled(size));
        }
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('the 5×5 same-face return that cusped is smooth, and the same either way', () => {
    setTunnelRouteMode('trefoil');
    try {
      const tunnel = allTunnels(5, 18, 5 * 31 + 18).find(t => t.entryGridId === 'M1-007');
      expect([tunnel.entry.dirKey, tunnel.exit.dirKey]).toEqual(['PY', 'PY']);
      const pads = { padHeight: 0.3, padExpansion: 0.355 };
      const fwd = makeTunnelPath(), back = makeTunnelPath();
      buildTunnelPathForTunnel(fwd, { ...tunnel, ...pads }, 5, 0);
      buildTunnelPathForTunnel(back, { ...reverseTunnel(tunnel), ...pads }, 5, 0);
      expect(tightest(fwd)).toBeGreaterThan(MIN_FILLET);
      expect(back.total).toBeCloseTo(fwd.total, 9);
      for (let k = 0; k <= 20; k++) {
        tunnelPathArcPointInto(_p, fwd, fwd.total * k / 20);
        tunnelPathArcPointInto(_q, back, back.total * (1 - k / 20));
        expect(_p.distanceTo(_q)).toBeLessThan(1e-6);
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });
});

import { coreZoomBoundsInto } from '../3d/antipodalCore.js';
import { wormRaisedAmount } from '../game/raisedCubie.js';
import { makeTunnelCamPose, tunnelCamPoseInto, holdTrefoilLens, TREFOIL_LENS_CORE } from '../worm/tunnelCameraRails.js';

describe('the ride lens on a trefoil ride', () => {
  // A trefoil ride opens no passage in the core, so a lens inside it is inside
  // solid geometry. The lens keeps this far from the core's box.
  const LENS_CORE_GAP = TREFOIL_LENS_CORE;
  const lensGap = (tunnel, size, steps = 200) => {
    const box = coreZoomBoundsInto(new THREE.Box3(), new THREE.Vector3(), size), pose = makeTunnelCamPose();
    let gap = Infinity;
    for (let i = 0; i <= steps; i++) {
      tunnelCamPoseInto(pose, tunnel, i / steps, size);
      gap = Math.min(gap, box.containsPoint(pose.cam) ? -1 : box.distanceToPoint(pose.cam));
    }
    return gap;
  };

  it('holds the finished lens off the core, continuously', () => {
    const size = 3, h = 0.2131, core = new THREE.Box3(new THREE.Vector3(-h, -h, -h), new THREE.Vector3(h, h, h));
    const base = new THREE.Vector3(0, 0.7, 0);
    // A lift of 0.62 toward the centre from 0.7 out would stop inside the core.
    const cam = holdTrefoilLens(new THREE.Vector3(0, 0.08, 0), base, size, core);
    expect(core.distanceToPoint(cam)).toBeGreaterThanOrEqual(TREFOIL_LENS_CORE - 1e-9);
    // Far from the core it is untouched.
    expect(holdTrefoilLens(new THREE.Vector3(0.9, 0.9, 0), base, size, core).toArray()).toEqual([0.9, 0.9, 0]);
    // Continuous: a lens moved a hair moves a hair, everywhere near the core,
    // including round its corners (a cap at the ray's first hit jumped there).
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    let worst = 0;
    for (let i = 0; i < 400; i++) {
      const u = i / 400 * Math.PI * 2, r = 0.05 + 0.6 * ((i * 37) % 400) / 400;
      a.set(Math.cos(u) * r, Math.sin(u) * r, 0.3 * Math.sin(3 * u));
      b.copy(a).addScalar(1e-4);
      holdTrefoilLens(a, base, size, core);
      holdTrefoilLens(b, base, size, core);
      worst = Math.max(worst, a.distanceTo(b));
    }
    expect(worst).toBeLessThan(5e-3);
    // The shell: no further out than 0.18 inside the faces, or than the route point already is.
    expect(holdTrefoilLens(new THREE.Vector3(1.6, 0.9, 0), base, size, core).x).toBeCloseTo(1.5 - 0.18, 9);
    expect(holdTrefoilLens(new THREE.Vector3(1.6, 0.9, 0), new THREE.Vector3(1.45, 0.9, 0), size, core).x).toBeCloseTo(1.45, 9);
  });

  it('never jumps between frames where the route itself is smooth', () => {
    // The lens's own bounds once made it jump: a lift cut to nothing for a frame
    // when it gained a sliver of a component toward a face it was near (0.68 in
    // one frame on a scrambled 2×2), and a cap at the core's first hit (0.26).
    // The scrambled 4×4 and 5×5 rides joined once their routes lost their cusps
    // (a whole unit in one frame on the 5×5 M4-007 → M1-007 ride).
    setTunnelRouteMode('trefoil');
    try {
      for (const [size, turns] of [[2, 0], [3, 0], [4, 0], [5, 0], [2, 9], [3, 14], [4, 16], [5, 18]]) {
        const pose = makeTunnelCamPose(), prev = new THREE.Vector3();
        let worst = 0;
        for (const tunnel of allTunnels(size, turns, size * 31 + turns)) {
          for (const ride of [tunnel, reverseTunnel(tunnel)]) {
            const t = { ...ride, padHeight: 0.3, padExpansion: 0.355 };
            // 600 steps of a ride: about a frame each at 60 Hz.
            for (let i = 0; i <= 600; i++) {
              tunnelCamPoseInto(pose, t, i / 600, size);
              if (i) worst = Math.max(worst, pose.cam.distanceTo(prev));
              prev.copy(pose.cam);
            }
          }
        }
        expect(worst, `${size}×${size} after ${turns} turns`).toBeLessThan(0.08);
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('keeps clear of the core on the solved 3×3 M1-004 ↔ M4-004 ride with raised pads', () => {
    setTunnelRouteMode('trefoil');
    try {
      const size = 3, cubies = makeCubies(size);
      cubies[0][1][2].stickers.PZ.curr = 4;
      cubies[2][1][0].stickers.NZ.curr = 1;
      const hit = buildTunnelLookup(cubies, size, buildManifoldGridMap(cubies, size)).get('0,1,2,PZ');
      expect([hit.tunnel.entryGridId, hit.tunnel.exitGridId]).toEqual(['M1-004', 'M4-004']);
      for (const tunnel of [hit.tunnel, reverseTunnel(hit.tunnel)]) {
        for (const padExpansion of [0, 0.355, 1]) {
          expect(lensGap({ ...tunnel, padHeight: 0.3, padExpansion }, size, 400)).toBeGreaterThanOrEqual(LENS_CORE_GAP - 1e-6);
        }
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });

  it('keeps clear of the core on every ride, either way, solved and scrambled, 2×2–5×5', () => {
    // The whole offset counts: a same-face return's side step, not only the
    // lift, used to carry the lens into the core on scrambled boards.
    setTunnelRouteMode('trefoil');
    try {
      for (const [size, turns] of [[2, 0], [3, 0], [4, 0], [5, 0], [2, 9], [3, 14], [4, 16], [5, 18]]) {
        let gap = Infinity;
        for (const tunnel of allTunnels(size, turns, size * 31 + turns)) {
          for (const ride of [tunnel, reverseTunnel(tunnel)]) {
            gap = Math.min(gap, lensGap({ ...ride, padHeight: 0.3, padExpansion: 0.355 }, size, 120));
          }
        }
        expect(gap, `${size}×${size} after ${turns} turns`).toBeGreaterThanOrEqual(LENS_CORE_GAP - 1e-6);
      }
    } finally {
      setTunnelRouteMode('core');
    }
  });
});
