// ── Trefoil tunnel routes ────────────────────────────────────────────────────
// The player's alternative to the core route (Pause → Settings → Tunnel route).
// The core route docks on the antipodal core and crosses through the centre;
// the trefoil route instead rides one branch of the pierced trefoil from the
// knots site (github.com/MacMayo1993/knots, trefoil-stickers.mjs), which bends
// round the core rather than through it.
//
// On a cube of half-width one, every sticker offset (u, v) names a family: the
// six points (1,u,v), (v,1,u), (u,v,1) and their negatives, which the trefoil,
// warped face by face, visits in the order +X, −Z, +Z, −Y, +Y, −X. Its three
// long arcs join the antipodal pairs, so a pair's route is fixed by its solved
// identity (its manifold grid IDs) alone:
//
//   −Z → +Z  t ∈ [π/6, 2π/3]     −Y → +Y  t ∈ [5π/6, 4π/3]     −X → +X  t ∈ [3π/2, 2π]
//
// Slice turns move the mouths, so the live route turns the solved branch from
// the entry mouth's cube rotation to the exit mouth's along the ride (a slerp,
// which keeps every point's distance from the centre). Both rotations equal (a
// solved cube, a pair carried together, a whole-cube turn), it is the trefoil
// exactly; a move and its inverse restore it; nothing depends on the order of
// the turns. Before it is turned the branch is eased out to clear the core,
// and after, kept inside the shell, joined to straight axial throats at both
// mouths and fitted with a smoothing spline (no hairpins where the face warp
// creases it or a short route has to turn back). It fills the same six-leg path
// every rider, camera and band already samples (tunnelPath.js), so no consumer
// needs to know which route it rides beyond `path.route`.
//
// Pure and allocation-free after the first build of each branch template.

import * as THREE from 'three';

/** Tube radius of the reference torus the trefoil lies on (the knots site's default). */
export const TREFOIL_MINOR = 0.34;
/** Template samples per branch. */
export const TREFOIL_SAMPLES = 64;
/** Distance kept between the route and the antipodal core's surface. */
export const TREFOIL_CORE_CLEAR = 0.24;
/** The core's half-width (TUNNEL_MINI_FACE_R in tunnelPath.js; repeated to avoid an import cycle). */
const CORE_R = 0.2125;
/** Distance kept between the route (away from its mouths) and the outer faces. */
export const TREFOIL_WALL_CLEAR = 0.32;
/** Depth of each mouth's straight throat: TUNNEL_THROAT, capped on small cubes. */
const THROAT_MAX = 0.9;
const THROAT_SHARE = 0.3;

const RADIAL = Math.sqrt(2 / 3);
const TWO_PI = Math.PI * 2;

// ── The reference curve (ported from trefoil-stickers.mjs) ──────────────────

function torusPointInto(out, phi, alpha, minor) {
  const radius = RADIAL - minor / Math.SQRT2 + minor * Math.cos(alpha);
  const u = radius * Math.cos(phi) / Math.sqrt(6);
  const v = radius * Math.sin(phi) / Math.SQRT2;
  const w = RADIAL * Math.sin(alpha) / Math.sqrt(3);
  out[0] = 2 * u + w; out[1] = -u + v + w; out[2] = -u - v + w;
  return out;
}

/** The trefoil at parameter t ∈ [0, 2π), on a cube of half-width one. */
export const trefoilPointInto = (out, t, minor = TREFOIL_MINOR) => torusPointInto(out, 2 * t, Math.PI / 4 - 3 * t, minor);

/**
 * The face-by-face warp that moves the six face-centre visits onto a family's
 * stickers: on each face it fixes the perimeter and slides the centre to the
 * offset, so it is an isotopy of every concentric shell.
 */
export function warpPointInto(p, u, v) {
  if (u === 0 && v === 0) return p;
  const ax = Math.abs(p[0]), ay = Math.abs(p[1]), az = Math.abs(p[2]);
  const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
  const j = (axis + 1) % 3, k = (axis + 2) % 3;
  const abs = axis === 0 ? ax : axis === 1 ? ay : az;
  const gap = Math.sign(p[axis]) * (abs - Math.max(Math.abs(p[j]), Math.abs(p[k])));
  p[j] += gap * u;
  p[k] += gap * v;
  return p;
}

/** The long arc joining each axis's pair, from its negative face to its positive one. */
export const TREFOIL_BRANCHES = [
  [3 * Math.PI / 2, TWO_PI],          // x: −X → +X
  [5 * Math.PI / 6, 4 * Math.PI / 3], // y: −Y → +Y
  [Math.PI / 6, 2 * Math.PI / 3]      // z: −Z → +Z
];

// ── Solved identity from a manifold grid ID ──────────────────────────────────

const FACE_DIRS = { 1: 'PZ', 2: 'NX', 3: 'PY', 4: 'NZ', 5: 'PX', 6: 'NY' };
export const DIR_NORMALS = {
  PX: [1, 0, 0], NX: [-1, 0, 0], PY: [0, 1, 0], NY: [0, -1, 0], PZ: [0, 0, 1], NZ: [0, 0, -1]
};

/**
 * The solved cell and face of a sticker from its grid ID ("M<face>-<index>"),
 * inverting faceRCFor in gridIds.js. Null for anything else.
 */
export function solvedStickerFromGridId(gridId, size) {
  const m = /^M([1-6])-(\d+)$/.exec(gridId ?? '');
  if (!m) return null;
  const dirKey = FACE_DIRS[m[1]];
  const idx = Number(m[2]) - 1;
  const n1 = size - 1, r = Math.floor(idx / size), c = idx % size;
  if (!(idx >= 0) || r >= size) return null;
  let x, y, z;
  if (dirKey === 'PZ') { x = c; y = n1 - r; z = n1; }
  else if (dirKey === 'NZ') { x = n1 - c; y = r; z = 0; }
  else if (dirKey === 'PX') { x = n1; y = n1 - r; z = n1 - c; }
  else if (dirKey === 'NX') { x = 0; y = r; z = c; }
  else if (dirKey === 'PY') { x = c; y = n1; z = r; }
  else { x = n1 - c; y = 0; z = n1 - r; }
  return { x, y, z, dirKey };
}

/** A sticker's position on the unit cube (half-width one), on its face's plane. */
export function unitStickerPosition(cell, size) {
  const k = (size - 1) / 2, h = size / 2;
  const n = DIR_NORMALS[cell.dirKey];
  const p = [(cell.x - k) / h, (cell.y - k) / h, (cell.z - k) / h];
  for (let i = 0; i < 3; i++) if (n[i] !== 0) p[i] = n[i];
  return p;
}

// ── The 24 rotations of the cube ─────────────────────────────────────────────
// Integer matrices, row-major. A mouth's rotation is the one that carries its
// sticker's solved face and cell onto the live ones (unique except for a face's
// exact centre, which a turn of its own face leaves in place: then the rotation
// nearest the identity, so the route there is the solved trefoil).

export const CUBE_ROTATIONS = (() => {
  const out = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const p of perms) {
    for (let s = 0; s < 8; s++) {
      const m = new Array(9).fill(0);
      for (let row = 0; row < 3; row++) m[row * 3 + p[row]] = (s >> row) & 1 ? -1 : 1;
      const det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
      if (det === 1) out.push(m);
    }
  }
  // Identity first, so ties prefer it.
  out.sort((a, b) => (b[0] + b[4] + b[8]) - (a[0] + a[4] + a[8]));
  return out;
})();

/** The same rotations as quaternions. */
export const CUBE_QUATS = CUBE_ROTATIONS.map(m => new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1)));

const applyRot = (m, x, y, z, out, o = 0) => {
  out[o] = m[0] * x + m[1] * y + m[2] * z;
  out[o + 1] = m[3] * x + m[4] * y + m[5] * z;
  out[o + 2] = m[6] * x + m[7] * y + m[8] * z;
  return out;
};

const _rotTmp = [0, 0, 0];
/** Index into CUBE_ROTATIONS carrying a solved sticker (cell, face) onto a live one. */
export function cubeRotationIndex(solved, live, size) {
  const k = (size - 1) / 2;
  const sn = DIR_NORMALS[solved.dirKey], ln = DIR_NORMALS[live.dirKey];
  if (!sn || !ln) return 0;
  let best = 0, bestErr = Infinity;
  for (let i = 0; i < CUBE_ROTATIONS.length; i++) {
    const m = CUBE_ROTATIONS[i];
    applyRot(m, sn[0], sn[1], sn[2], _rotTmp);
    if (_rotTmp[0] !== ln[0] || _rotTmp[1] !== ln[1] || _rotTmp[2] !== ln[2]) continue;
    applyRot(m, solved.x - k, solved.y - k, solved.z - k, _rotTmp);
    const err = (_rotTmp[0] - live.x + k) ** 2 + (_rotTmp[1] - live.y + k) ** 2 + (_rotTmp[2] - live.z + k) ** 2;
    if (err < bestErr - 1e-9) { best = i; bestErr = err; }
  }
  return best;
}

// ── Route identity ───────────────────────────────────────────────────────────

/** Allocate a reusable route record. Fill it with resolveTrefoilRouteInto. */
export const makeTrefoilRoute = () => ({ valid: false, axis: 0, u: 0, v: 0, forward: true, rotA: 0, rotB: 0, size: 0, meshKey: null });

/**
 * Which grid ID of a tunnel descriptor sits at which mouth: its own
 * entryGridId/exitGridId, which must swap whenever its mouths do (reverseTunnel
 * in wormLogic.js). They cannot be checked against the cells: the far sticker is
 * always carried exactly onto either mouth by some half-turn, so a stale pair
 * fits as well as the true one and rides the mirror branch. Only a descriptor
 * without them falls back to its sorted pairId, taking the assignment that fits
 * the cells (an unscrambled pair always fits its own mouths by the identity).
 */
function tunnelGridIds(tunnel, size) {
  if (tunnel.entryGridId && tunnel.exitGridId) return [tunnel.entryGridId, tunnel.exitGridId];
  const ids = typeof tunnel.pairId === 'string' ? tunnel.pairId.split('|') : null;
  if (!ids || ids.length !== 2) return null;
  const straight = mouthFit(ids[0], tunnel.entry, size) + mouthFit(ids[1], tunnel.exit, size);
  const swapped = mouthFit(ids[1], tunnel.entry, size) + mouthFit(ids[0], tunnel.exit, size);
  return swapped < straight - 1e-9 ? [ids[1], ids[0]] : ids;
}

/** How far the nearest-to-identity rotation that lands `gridId`'s face on `live`'s misses its cell. */
function mouthFit(gridId, live, size) {
  const solved = solvedStickerFromGridId(gridId, size);
  if (!solved || !live || !DIR_NORMALS[live.dirKey]) return Infinity;
  const m = CUBE_ROTATIONS[cubeRotationIndex(solved, live, size)];
  const k = (size - 1) / 2;
  applyRot(m, solved.x - k, solved.y - k, solved.z - k, _rotTmp);
  return (_rotTmp[0] - live.x + k) ** 2 + (_rotTmp[1] - live.y + k) ** 2 + (_rotTmp[2] - live.z + k) ** 2;
}

/**
 * Fill `out` with the trefoil route between two live mouths (`{ x, y, z, dirKey }`)
 * whose stickers are `gridIdA` and `gridIdB`. `valid` is false when they are not
 * an antipodal pair of this size.
 */
export function resolveTrefoilRouteInto(out, gridIdA, liveA, gridIdB, liveB, size) {
  out.valid = false;
  const a = solvedStickerFromGridId(gridIdA, size), b = solvedStickerFromGridId(gridIdB, size);
  if (!a || !b || !liveA || !liveB || !DIR_NORMALS[liveA.dirKey] || !DIR_NORMALS[liveB.dirKey]) return out;
  const pa = unitStickerPosition(a, size), pb = unitStickerPosition(b, size);
  if (Math.abs(pa[0] + pb[0]) > 1e-9 || Math.abs(pa[1] + pb[1]) > 1e-9 || Math.abs(pa[2] + pb[2]) > 1e-9) return out;
  const na = DIR_NORMALS[a.dirKey];
  const axis = na[0] !== 0 ? 0 : na[1] !== 0 ? 1 : 2;
  const sign = na[axis];
  out.axis = axis;
  // The family is the sticker's in-face position in cyclic order, signed by its face.
  out.u = sign * pa[(axis + 1) % 3];
  out.v = sign * pa[(axis + 2) % 3];
  out.forward = sign < 0;
  out.rotA = cubeRotationIndex(a, liveA, size);
  out.rotB = cubeRotationIndex(b, liveB, size);
  out.size = size;
  out.valid = true;
  return out;
}

/** The same, from a tunnel descriptor (entry/exit cells plus grid IDs or pairId). */
export function resolveTrefoilRouteForTunnelInto(out, tunnel, size) {
  out.valid = false;
  const ids = tunnel ? tunnelGridIds(tunnel, size) : null;
  if (!ids) return out;
  return resolveTrefoilRouteInto(out, ids[0], tunnel.entry, ids[1], tunnel.exit, size);
}

const _cellA = { x: 0, y: 0, z: 0, dirKey: 'PX' }, _cellB = { x: 0, y: 0, z: 0, dirKey: 'PX' };
const cellOfMesh = (out, idx, dirKey, size) => {
  out.x = Math.floor(idx / (size * size)); out.y = Math.floor(idx / size) % size; out.z = idx % size; out.dirKey = dirKey;
  return out;
};

/**
 * The same, for two cubie meshes by their CubeAssembly index (x-major:
 * idx = x·N² + y·N + z) and live sticker keys, as the bands and cords know
 * them. Cached on `out`: unchanged inputs cost a few comparisons a frame.
 */
export function resolveTrefoilRouteForMeshesInto(out, gridIdA, meshIdxA, dirKeyA, gridIdB, meshIdxB, dirKeyB, size) {
  const key = out.meshKey ?? (out.meshKey = [null, -1, null, null, -1, null, 0]);
  if (key[0] === gridIdA && key[1] === meshIdxA && key[2] === dirKeyA && key[3] === gridIdB
    && key[4] === meshIdxB && key[5] === dirKeyB && key[6] === size) return out;
  key[0] = gridIdA; key[1] = meshIdxA; key[2] = dirKeyA; key[3] = gridIdB; key[4] = meshIdxB; key[5] = dirKeyB; key[6] = size;
  return resolveTrefoilRouteInto(out, gridIdA, cellOfMesh(_cellA, meshIdxA, dirKeyA, size), gridIdB, cellOfMesh(_cellB, meshIdxB, dirKeyB, size), size);
}

// ── Branch templates ─────────────────────────────────────────────────────────

const templates = new Map();
const _tp = [0, 0, 0];
/**
 * The solved branch of a family on the unit cube, negative face first:
 * TREFOIL_SAMPLES + 1 points, uniform in the curve's parameter.
 */
export function trefoilBranchTemplate(axis, u, v) {
  const key = `${axis}|${u.toFixed(9)}|${v.toFixed(9)}`;
  let t = templates.get(key);
  if (t) return t;
  t = new Float64Array((TREFOIL_SAMPLES + 1) * 3);
  const [t0, t1] = TREFOIL_BRANCHES[axis];
  for (let i = 0; i <= TREFOIL_SAMPLES; i++) {
    trefoilPointInto(_tp, t0 + (t1 - t0) * (i / TREFOIL_SAMPLES));
    warpPointInto(_tp, u, v);
    t[i * 3] = _tp[0]; t[i * 3 + 1] = _tp[1]; t[i * 3 + 2] = _tp[2];
  }
  // The visits are exact sticker positions: pin out float noise at the ends.
  const end = TREFOIL_SAMPLES * 3;
  for (let c = 0; c < 3; c++) {
    t[c] = Math.round(t[c] * 1e9) / 1e9;
    t[end + c] = Math.round(t[end + c] * 1e9) / 1e9;
  }
  templates.set(key, t);
  return t;
}

// ── Fitting the live route ───────────────────────────────────────────────────

const N_S = TREFOIL_SAMPLES;
const _guide = new Float64Array((N_S + 1) * 3);
const _guideArc = new Float64Array(N_S + 1);
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qs = new THREE.Quaternion();
const _v = new THREE.Vector3();
const smoothstep01 = s => s * s * (3 - 2 * s);

/**
 * Radius about the centre that keeps the route clear of the core: the sphere
 * round the core's box grown by TREFOIL_CORE_CLEAR (the head and a margin).
 */
export const CORE_CLEAR_RADIUS = Math.sqrt(3) * CORE_R + TREFOIL_CORE_CLEAR;
/** Points nearer than this are eased outward; farther ones are untouched. */
const INFLATE_REACH = CORE_CLEAR_RADIUS + 0.35;
const INFLATE_POWER = INFLATE_REACH / (INFLATE_REACH - CORE_CLEAR_RADIUS);

/**
 * Ease a point out to at least CORE_CLEAR_RADIUS from the centre along its own
 * direction: smooth and monotone in the radius, with a continuous derivative at
 * INFLATE_REACH. Applied to the solved branch before it is turned, so the
 * rotation (which keeps every distance from the centre) needs no push after it.
 */
function inflate(v) {
  const r = v.length();
  if (r >= INFLATE_REACH || r < 1e-9) return v;
  const g = CORE_CLEAR_RADIUS + (INFLATE_REACH - CORE_CLEAR_RADIUS) * Math.pow(r / INFLATE_REACH, INFLATE_POWER);
  return v.multiplyScalar(g / r);
}
const _inflate = new THREE.Vector3();

/** Smoothly keep a point at most `outer` (box norm): untouched below `outer − band`. */
function keepInside(p, o, outer, band) {
  const start = outer - band;
  if (!(start > 0)) return;
  for (let c = 0; c < 3; c++) {
    const a = Math.abs(p[o + c]);
    if (a <= start) continue;
    p[o + c] = Math.sign(p[o + c]) * (start + band * (1 - Math.exp(-(a - start) / band)));
  }
}


/**
 * Write the live guide for `route` between the mouths into module scratch.
 * `qA`/`qB` carry each mouth's live slice rotation (cube space), or null.
 */
function buildGuide(route, vStart, vEnd, halfWidth, qA, qB) {
  const t = trefoilBranchTemplate(route.axis, route.u, route.v);
  // Each mouth's whole rotation: its cube rotation, then any live slice turn.
  _qa.copy(CUBE_QUATS[route.rotA]); if (qA) _qa.premultiply(qA);
  _qb.copy(CUBE_QUATS[route.rotB]); if (qB) _qb.premultiply(qB);
  // Turn the branch from the entry's rotation to the exit's along the ride.
  // Rotating (rather than averaging two rotated copies) keeps every point at the
  // trefoil's own distance from the centre, so a scramble can never fold the
  // route through the core, and equal rotations give the trefoil exactly.
  for (let i = 0; i <= N_S; i++) {
    const src = (route.forward ? i : N_S - i) * 3;
    _qs.slerpQuaternions(_qa, _qb, smoothstep01(i / N_S));
    _v.set(t[src] * halfWidth, t[src + 1] * halfWidth, t[src + 2] * halfWidth);
    inflate(_v);
    _v.applyQuaternion(_qs);
    const o = i * 3;
    _guide[o] = _v.x; _guide[o + 1] = _v.y; _guide[o + 2] = _v.z;
  }
  // Meet the live mouths exactly, spreading the (small) residual along the ride.
  const end = N_S * 3;
  const ex = vStart.x - _guide[0], ey = vStart.y - _guide[1], ez = vStart.z - _guide[2];
  const fx = vEnd.x - _guide[end], fy = vEnd.y - _guide[end + 1], fz = vEnd.z - _guide[end + 2];
  for (let i = 0; i <= N_S; i++) {
    const s = i / N_S, o = i * 3;
    _guide[o] += ex * (1 - s) + fx * s;
    _guide[o + 1] += ey * (1 - s) + fy * s;
    _guide[o + 2] += ez * (1 - s) + fz * s;
  }
  // Away from the mouths, inside the shell (the core is already clear: see inflate).
  const outer = halfWidth - TREFOIL_WALL_CLEAR;
  for (let i = 1; i < N_S; i++) {
    const o = i * 3;
    // Fade the correction in from the mouths, which must stay where they are.
    const s = i / N_S, edge = smoothstep01(Math.min(1, Math.min(s, 1 - s) / 0.2));
    const x = _guide[o], y = _guide[o + 1], z = _guide[o + 2];
    keepInside(_guide, o, outer, Math.max(0.05, Math.min(0.5, outer - CORE_CLEAR_RADIUS) * 0.5));
    _guide[o] = x + (_guide[o] - x) * edge;
    _guide[o + 1] = y + (_guide[o + 1] - y) * edge;
    _guide[o + 2] = z + (_guide[o + 2] - z) * edge;
  }
  _guideArc[0] = 0;
  for (let i = 1; i <= N_S; i++) {
    const o = i * 3, p = o - 3;
    _guideArc[i] = _guideArc[i - 1] + Math.hypot(_guide[o] - _guide[p], _guide[o + 1] - _guide[p + 1], _guide[o + 2] - _guide[p + 2]);
  }
}

/**
 * How much of a fillet a cube of this half-width gets, 0 to 1: none on a 2×2 or
 * 3×3 (there is no room to round the turn without squeezing the rest of the
 * route), half on a 4×4, all of it from 5×5 up.
 */
const filletShare = halfWidth => smoothstep01(Math.min(1, Math.max(0, halfWidth - 1.5)));

/**
 * How far below its throat's end the guide is lowered beside each mouth, so the
 * turn from the straight throat into the trefoil's sweep has room to round. The
 * band is TUNNEL_RIDE_WIDTH (0.36) across, so a turn much under twice its half
 * width pinches the inner edge: a radius of 0.16 folded the band through itself
 * on a 5×5, and 0.27 still pinched it into a visible V.
 */
export const trefoilFilletRadius = halfWidth => Math.min(1.0, 0.3 * halfWidth * filletShare(halfWidth));

/** How deep a trefoil mouth's straight throat runs on a cube of this half-width. */
export const trefoilThroatDepth = halfWidth => Math.min(THROAT_MAX, THROAT_SHARE * halfWidth);

// ── The ridden curve ─────────────────────────────────────────────────────────
// Legs 1–4 of a trefoil path follow one centripetal Catmull-Rom spline through
// CURVE_SEGMENTS + 1 points: throatA, a step down its axis, the guide (lowered
// near each mouth to the throat's depth) resampled evenly by length, a step up
// the exit's axis, throatB. A phantom point on each throat's axis beyond its
// end makes the spline leave and meet the straight throats along their axes.
// The free points are a smoothing spline of the guide (SMOOTH_LENGTH), clear of
// the core and inside the shell; every step treats both ends alike, so the
// route is the same ridden either way. The landmarks (midA, core, midB) sit at
// 40/50/60% of the length, so the crossing takes the share of the ride's
// seconds that tunnelTiming gives it at an even pace.

/** Segments of the ridden curve. */
export const CURVE_SEGMENTS = 48;
/** The curve keeps this far inside the outer faces, away from its throats. */
export const CURVE_WALL_CLEAR = 0.2;
const SMOOTH_ROUNDS = 4;
/** Length scale of the smoothing spline (world units). */
const SMOOTH_LENGTH = 0.35;
/** Share of the guide, from each mouth, over which it is lowered to the throat's depth. */
const DEPTH_RAMP = 0.3;
/** Arc share of each landmark along the ridden curve (the crossing is legs 2–3). */
const LANDMARKS = [0.4, 0.5, 0.6];

const K = CURVE_SEGMENTS;
const _raw = new Float64Array((N_S + 5) * 3);
const _rawArc = new Float64Array(N_S + 5);
const _inTan = new THREE.Vector3(), _outTan = new THREE.Vector3();

/** Allocate the trefoil curve storage on a path (once per path object). */
function curveOf(path) {
  if (!path.trefoil) {
    path.trefoil = {
      // Points −1 … K + 1 (phantoms at both ends), and each point's knot value.
      pts: new Float64Array((K + 3) * 3),
      knot: new Float64Array(K + 3),
      // Leg 1–4 ranges in knot value.
      g0: new Float64Array(6),
      g1: new Float64Array(6)
    };
  }
  return path.trefoil;
}

const P = (c, i) => (i + 1) * 3; // offset of point i (−1 … K + 1) in c.pts
const setPoint = (pts, o, base, dir, along) => {
  pts[o] = base.x + dir.x * along; pts[o + 1] = base.y + dir.y * along; pts[o + 2] = base.z + dir.z * along;
};

function constrain(pts, o, halfWidth, i) {
  inflate(_inflate.set(pts[o], pts[o + 1], pts[o + 2]));
  pts[o] = _inflate.x; pts[o + 1] = _inflate.y; pts[o + 2] = _inflate.z;
  // Fade the shell clamp in from the throats, as the guide's is: a throat runs
  // through the face by design, and on a 2×2 its end lies past the clamp, which
  // yanked the next points inward into an S-kink beside it.
  const x = pts[o], y = pts[o + 1], z = pts[o + 2];
  keepInside(pts, o, halfWidth - CURVE_WALL_CLEAR, Math.min(0.3, Math.max(0.05, (halfWidth - CURVE_WALL_CLEAR - CORE_CLEAR_RADIUS) * 0.4)));
  const edge = smoothstep01(Math.min(1, Math.min(i, K - i) / (K * 0.2)));
  pts[o] = x + (pts[o] - x) * edge; pts[o + 1] = y + (pts[o + 1] - y) * edge; pts[o + 2] = z + (pts[o + 2] - z) * edge;
}

// The smoothing spline: the points 2 … K − 2 that minimise
//   Σ w_i |P_i − G_i|² + (ℓ / h)⁴ Σ |P_{j−1} − 2 P_j + P_{j+1}|²
// for target G (the constrained guide), points 0, 1, K − 1, K held on the
// throats, spacing h and smoothing length ℓ. The system is symmetric positive
// definite (banded), solved by Cholesky into preallocated storage; it is the
// same system whichever mouth the route is built from.
const F = K - 3;
const _M = new Float64Array(F * F);
const _rhs = new Float64Array(F * 3);
const _target = new Float64Array((K + 1) * 3);
const _coef = [1, -2, 1];

// How closely the spline holds the guide (w_i above): loosely near each throat,
// fully over the trefoil's body. The throat runs straight down while the
// trefoil leaves along the face, so a curve that held the guide there met its
// throat in a near-square corner (radius 0.16 on a 5×5, a visible fold in the
// band); held loosely, the bending term rounds that corner into a fillet.
const FIT_END = 0.002;
const FIT_RELAX = 0.22;
function fitWeight(i) {
  const share = Math.min(i, K - i) / K;
  return FIT_END + (1 - FIT_END) * smoothstep01(Math.min(1, share / FIT_RELAX));
}

// Where the guide doubles back on itself (a scrambled same-face return can
// sweep out and back under one face, and a 2×2's loop round the core is wider
// than its cube), smoothing eats only part of the loop: its points bunch up
// and the curve reverses on the spot, a cusp. Such a stretch is cut: its
// points are laid on the chord across it, widening each round it still bends
// too tightly, and the next round of smoothing rounds the cut's ends.
const _cut = new Uint8Array(K + 1);
const _best = new Float64Array((K + 3) * 3);
/** A point whose turn is tighter than this radius (from its shorter step) marks a fold. */
const FOLD_RADIUS = 0.1;
const FOLD_ROUNDS = 12;
/** The bend radius at point i, from its turn and its shorter step (small where points bunch). */
function pointRadius(pts, o) {
  const ax = pts[o] - pts[o - 3], ay = pts[o + 1] - pts[o - 2], az = pts[o + 2] - pts[o - 1];
  const bx = pts[o + 3] - pts[o], by = pts[o + 4] - pts[o + 1], bz = pts[o + 5] - pts[o + 2];
  const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz);
  const turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / Math.max(1e-12, la * lb))));
  return turn > 1e-9 ? Math.min(la, lb) / turn : Infinity;
}
/** The tightest bend over the free points. */
function tightestBend(c) {
  let r = Infinity;
  for (let i = 2; i <= K - 2; i++) r = Math.min(r, pointRadius(c.pts, P(c, i)));
  return r;
}
/**
 * Mark the stretch round every point that bends tighter than FOLD_RADIUS (a
 * point already cut widens its whole cut stretch), then lay each marked
 * stretch on its chord. Points are tested before any is marked, and earlier
 * stretches are read from the mask as it stood before this pass, so the route
 * and its reverse cut alike. False when nothing bends that tightly.
 */
const _fold = new Uint8Array(K + 1);
const _prevCut = new Uint8Array(K + 1);
function cutFolds(c) {
  const pts = c.pts;
  let found = false;
  for (let i = 2; i <= K - 2; i++) {
    _fold[i] = pointRadius(pts, P(c, i)) < FOLD_RADIUS ? 1 : 0;
    if (_fold[i]) found = true;
  }
  if (!found) return false;
  // Earlier rounds' stretches and how far each widens are read from a copy that
  // this pass's marks never touch, so folds give the same marks in any order.
  _prevCut.set(_cut);
  for (let i = 2; i <= K - 2; i++) {
    if (!_fold[i]) continue;
    let lo = i, hi = i;
    while (lo > 2 && _prevCut[lo - 1]) lo--;
    while (hi < K - 2 && _prevCut[hi + 1]) hi++;
    const grow = _prevCut[i] ? 2 : 1;
    for (let j = Math.max(2, lo - grow); j <= Math.min(K - 2, hi + grow); j++) _cut[j] = 2;
  }
  for (let lo = 2; lo <= K - 2; lo++) {
    if (_cut[lo] !== 2) continue;
    let hi = lo;
    while (hi < K - 2 && _cut[hi + 1] === 2) hi++;
    const a = P(c, lo - 1), b = P(c, hi + 1), span = hi - lo + 2;
    for (let j = lo; j <= hi; j++) {
      const f = (j - lo + 1) / span, o = P(c, j);
      for (let k = 0; k < 3; k++) pts[o + k] = pts[a + k] + (pts[b + k] - pts[a + k]) * f;
      _cut[j] = 1;
    }
    lo = hi;
  }
  return true;
}

function smoothingSpline(c, h, length) {
  const pts = c.pts;
  for (let i = 0; i <= K; i++) { const o = P(c, i), q = i * 3; _target[q] = pts[o]; _target[q + 1] = pts[o + 1]; _target[q + 2] = pts[o + 2]; }
  const beta = Math.pow(length / Math.max(1e-6, h), 4);
  _M.fill(0);
  for (let a = 0; a < F; a++) {
    const w = fitWeight(a + 2);
    _M[a * F + a] = w;
    const q = (a + 2) * 3;
    _rhs[a * 3] = w * _target[q]; _rhs[a * 3 + 1] = w * _target[q + 1]; _rhs[a * 3 + 2] = w * _target[q + 2];
  }
  for (let j = 1; j <= K - 1; j++) {
    for (let u = 0; u < 3; u++) {
      const ia = j - 1 + u;
      if (ia < 2 || ia > K - 2) continue;
      const fa = ia - 2;
      for (let v = 0; v < 3; v++) {
        const ib = j - 1 + v, cc = beta * _coef[u] * _coef[v];
        if (ib >= 2 && ib <= K - 2) _M[fa * F + ib - 2] += cc;
        else {
          const q = ib * 3;
          _rhs[fa * 3] -= cc * _target[q]; _rhs[fa * 3 + 1] -= cc * _target[q + 1]; _rhs[fa * 3 + 2] -= cc * _target[q + 2];
        }
      }
    }
  }
  // Cholesky (lower triangle in place); the band is five wide, so stop early.
  for (let r = 0; r < F; r++) {
    for (let col = Math.max(0, r - 2); col <= r; col++) {
      let sum = _M[r * F + col];
      for (let k = Math.max(0, r - 2); k < col; k++) sum -= _M[r * F + k] * _M[col * F + k];
      _M[r * F + col] = r === col ? Math.sqrt(Math.max(sum, 1e-12)) : sum / _M[col * F + col];
    }
  }
  for (let d = 0; d < 3; d++) {
    for (let r = 0; r < F; r++) {
      let sum = _rhs[r * 3 + d];
      for (let k = Math.max(0, r - 2); k < r; k++) sum -= _M[r * F + k] * _rhs[k * 3 + d];
      _rhs[r * 3 + d] = sum / _M[r * F + r];
    }
    for (let r = F - 1; r >= 0; r--) {
      let sum = _rhs[r * 3 + d];
      for (let k = r + 1; k <= Math.min(F - 1, r + 2); k++) sum -= _M[k * F + r] * _rhs[k * 3 + d];
      _rhs[r * 3 + d] = sum / _M[r * F + r];
    }
  }
  for (let a = 0; a < F; a++) {
    const o = P(c, a + 2);
    pts[o] = _rhs[a * 3]; pts[o + 1] = _rhs[a * 3 + 1]; pts[o + 2] = _rhs[a * 3 + 2];
  }
}

const _spaceArc = new Float64Array(K + 1);
const _next = new Float64Array((K + 1) * 3);
/** Move points 2 … K − 2 to even spacing along the current polyline (ends kept). */
function respace(c) {
  const pts = c.pts;
  _spaceArc[0] = 0;
  for (let i = 1; i <= K; i++) {
    const o = P(c, i);
    _spaceArc[i] = _spaceArc[i - 1] + Math.hypot(pts[o] - pts[o - 3], pts[o + 1] - pts[o - 2], pts[o + 2] - pts[o - 1]);
  }
  for (let i = 0; i <= K; i++) { const o = P(c, i), q = i * 3; _next[q] = pts[o]; _next[q + 1] = pts[o + 1]; _next[q + 2] = pts[o + 2]; }
  // Points 1 and K − 1 are the throat steps; space the rest evenly between them.
  const a0 = _spaceArc[1], a1 = _spaceArc[K - 1];
  let j = 1;
  for (let i = 2; i <= K - 2; i++) {
    const a = a0 + (a1 - a0) * (i - 1) / (K - 2);
    while (j < K - 2 && _spaceArc[j + 1] < a) j++;
    const span = _spaceArc[j + 1] - _spaceArc[j], f = span > 0 ? (a - _spaceArc[j]) / span : 0;
    const o = P(c, i), q = j * 3;
    for (let k = 0; k < 3; k++) pts[o + k] = _next[q + k] + (_next[q + 3 + k] - _next[q + k]) * f;
  }
  return (a1 - a0) / (K - 2);
}

/**
 * Fill a path's trefoil curve and landmarks. Legs 0 and 5 stay the straight
 * throats; legs 1–4 are read through trefoilLegPointInto / trefoilLegTangentInto.
 */
export function writeTrefoilControlPoints(path, route, vStart, n1, vEnd, n2, size, qA = null, qB = null) {
  const halfWidth = size / 2;
  buildGuide(route, vStart, vEnd, halfWidth, qA, qB);
  const depth = trefoilThroatDepth(halfWidth);
  path.vStart.copy(vStart);
  path.vEnd.copy(vEnd);
  path.nStart.copy(n1).normalize();
  path.nEnd.copy(n2).normalize();
  path.throatA.copy(vStart).addScaledVector(path.nStart, -depth);
  path.throatB.copy(vEnd).addScaledVector(path.nEnd, -depth);
  _inTan.copy(path.nStart).negate();
  _outTan.copy(path.nEnd);

  // The guide between the throats: drop what lies within a throat's depth (plus
  // a step) of its mouth, where the straight throat takes over.
  const gTotal = _guideArc[N_S];
  const step = Math.max(0.04, gTotal / K);
  const skip = depth + step;
  let n = 0;
  const put = (x, y, z) => { _raw[n * 3] = x; _raw[n * 3 + 1] = y; _raw[n * 3 + 2] = z; n++; };
  put(path.throatA.x, path.throatA.y, path.throatA.z);
  // The trefoil leaves each sticker almost along the face and hugs it before it
  // dives; the throat goes straight down. Lower the guide near each mouth to at
  // least the throat's depth, fading out along the ride, so the route leaves the
  // throat and sweeps on under the face instead of climbing back up to it.
  const ramp = DEPTH_RAMP * gTotal, floor = depth + Math.max(step, trefoilFilletRadius(halfWidth));
  const from = skip * filletShare(halfWidth);
  for (let i = 1; i < N_S; i++) {
    const a = _guideArc[i], b = gTotal - a;
    if (a < skip || b < skip) continue;
    let x = _guide[i * 3], y = _guide[i * 3 + 1], z = _guide[i * 3 + 2];
    // Full depth where the throat ends, fading out from there (from the mouth,
    // it was half gone by the time the guide cleared the throat); 2×2 and 3×3,
    // with no fillet, keep fading from the mouth.
    const wA = 1 - smoothstep01(Math.min(1, (a - from) / ramp)), wB = 1 - smoothstep01(Math.min(1, (b - from) / ramp));
    const dA = (vStart.x - x) * path.nStart.x + (vStart.y - y) * path.nStart.y + (vStart.z - z) * path.nStart.z;
    if (wA > 0 && dA < floor * wA) { const by = floor * wA - dA; x -= path.nStart.x * by; y -= path.nStart.y * by; z -= path.nStart.z * by; }
    const dB = (vEnd.x - x) * path.nEnd.x + (vEnd.y - y) * path.nEnd.y + (vEnd.z - z) * path.nEnd.z;
    if (wB > 0 && dB < floor * wB) { const by = floor * wB - dB; x -= path.nEnd.x * by; y -= path.nEnd.y * by; z -= path.nEnd.z * by; }
    put(x, y, z);
  }
  put(path.throatB.x, path.throatB.y, path.throatB.z);
  _rawArc[0] = 0;
  for (let i = 1; i < n; i++) {
    const o = i * 3;
    _rawArc[i] = _rawArc[i - 1] + Math.hypot(_raw[o] - _raw[o - 3], _raw[o + 1] - _raw[o - 2], _raw[o + 2] - _raw[o - 1]);
  }

  // Resample evenly: K + 1 points; the second and second-last sit a step down
  // each throat's own axis so the spline joins the throats straight.
  const c = curveOf(path), pts = c.pts;
  const rawTotal = _rawArc[n - 1];
  const h = rawTotal / K;
  setPoint(pts, P(c, 0), path.throatA, path.nStart, 0);
  setPoint(pts, P(c, 1), path.throatA, path.nStart, -h);
  setPoint(pts, P(c, K - 1), path.throatB, path.nEnd, -h);
  setPoint(pts, P(c, K), path.throatB, path.nEnd, 0);
  let j = 0;
  for (let i = 2; i <= K - 2; i++) {
    const a = rawTotal * i / K;
    while (j < n - 2 && _rawArc[j + 1] < a) j++;
    const span = _rawArc[j + 1] - _rawArc[j], f = span > 0 ? (a - _rawArc[j]) / span : 0;
    const o = P(c, i), r = j * 3;
    for (let k = 0; k < 3; k++) pts[o + k] = _raw[r + k] + (_raw[r + 3 + k] - _raw[r + k]) * f;
    constrain(pts, o, halfWidth, i);
  }

  // Smooth at SMOOTH_LENGTH, keep the clearances, and again: a short route (two
  // mouths a step apart) gets a rounded U-turn, a big cube's trefoil stays put.
  _cut.fill(0);
  let best = -1;
  for (let round = 0; round < SMOOTH_ROUNDS + FOLD_ROUNDS; round++) {
    if (round >= SMOOTH_ROUNDS) {
      // Keep the smoothest round: a cut that runs outside the shell is flattened
      // by the clamp, and later rounds can end a little tighter than an earlier one.
      const bend = tightestBend(c);
      if (bend > best) { best = bend; _best.set(pts); }
      if (!cutFolds(c)) break;
      // The cut shortened the route: step down each throat by the new spacing,
      // or the spline leaves it faster than it can travel and doubles back.
      let len = 0;
      for (let i = 1; i <= K; i++) { const o = P(c, i); len += Math.hypot(pts[o] - pts[o - 3], pts[o + 1] - pts[o - 2], pts[o + 2] - pts[o - 1]); }
      setPoint(pts, P(c, 1), path.throatA, path.nStart, -len / K);
      setPoint(pts, P(c, K - 1), path.throatB, path.nEnd, -len / K);
    }
    const spacing = respace(c);
    smoothingSpline(c, spacing, Math.max(SMOOTH_LENGTH, 2 * spacing));
    for (let i = 2; i <= K - 2; i++) constrain(pts, P(c, i), halfWidth, i);
  }
  if (best > tightestBend(c)) pts.set(_best);

  // Phantoms on each throat's axis, then centripetal knot values.
  const h0 = Math.hypot(pts[P(c, 1)] - pts[P(c, 0)], pts[P(c, 1) + 1] - pts[P(c, 0) + 1], pts[P(c, 1) + 2] - pts[P(c, 0) + 2]);
  setPoint(pts, P(c, -1), path.throatA, path.nStart, h0);
  setPoint(pts, P(c, K + 1), path.throatB, path.nEnd, h0);
  c.knot[0] = 0;
  for (let i = 0; i <= K + 1; i++) {
    const o = P(c, i - 1), d = Math.hypot(pts[o + 3] - pts[o], pts[o + 4] - pts[o + 1], pts[o + 5] - pts[o + 2]);
    c.knot[i + 1] = c.knot[i] + Math.max(1e-6, Math.sqrt(d));
  }

  // Landmarks by length along the curve, then each leg's knot range.
  let curveLen = 0;
  _rawArc[0] = 0;
  for (let i = 1; i <= K; i++) {
    const o = P(c, i);
    curveLen += Math.hypot(pts[o] - pts[o - 3], pts[o + 1] - pts[o - 2], pts[o + 2] - pts[o - 1]);
    _rawArc[i] = curveLen;
  }
  const full = curveLen + 2 * depth;
  const landmark = share => {
    const a = Math.max(0, Math.min(curveLen, share * full - depth));
    let i = 0;
    while (i < K - 1 && _rawArc[i + 1] < a) i++;
    const span = _rawArc[i + 1] - _rawArc[i];
    return knotAt(c, i) + (span > 0 ? (a - _rawArc[i]) / span : 0) * (knotAt(c, i + 1) - knotAt(c, i));
  };
  const gA = landmark(LANDMARKS[0]), gC = landmark(LANDMARKS[1]), gB = landmark(LANDMARKS[2]);
  c.g0[1] = knotAt(c, 0); c.g1[1] = gA;
  c.g0[2] = gA; c.g1[2] = gC;
  c.g0[3] = gC; c.g1[3] = gB;
  c.g0[4] = gB; c.g1[4] = knotAt(c, K);
  curvePointInto(path.midA, c, gA);
  curvePointInto(path.core, c, gC);
  curvePointInto(path.midB, c, gB);
  return path;
}

const knotAt = (c, i) => c.knot[i + 1];

/** Segment i (point i → i + 1) holding knot value g. */
function segmentAt(c, g) {
  let lo = 0, hi = K - 1;
  if (g <= knotAt(c, 0)) return 0;
  if (g >= knotAt(c, K)) return K - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (knotAt(c, mid) <= g) lo = mid; else hi = mid - 1; }
  return lo;
}

// Centripetal Catmull-Rom (Barry–Goldman pyramid) on segment i at knot value g,
// writing the point and, if asked, the derivative.
function evalCurve(out, deriv, c, g) {
  const i = segmentAt(c, g), pts = c.pts;
  const t0 = knotAt(c, i - 1), t1 = knotAt(c, i), t2 = knotAt(c, i + 1), t3 = knotAt(c, i + 2);
  const o0 = P(c, i - 1), o1 = o0 + 3, o2 = o0 + 6, o3 = o0 + 9;
  for (let k = 0; k < 3; k++) {
    const p0 = pts[o0 + k], p1 = pts[o1 + k], p2 = pts[o2 + k], p3 = pts[o3 + k];
    const a1 = ((t1 - g) * p0 + (g - t0) * p1) / (t1 - t0);
    const a2 = ((t2 - g) * p1 + (g - t1) * p2) / (t2 - t1);
    const a3 = ((t3 - g) * p2 + (g - t2) * p3) / (t3 - t2);
    const b1 = ((t2 - g) * a1 + (g - t0) * a2) / (t2 - t0);
    const b2 = ((t3 - g) * a2 + (g - t1) * a3) / (t3 - t1);
    const v = ((t2 - g) * b1 + (g - t1) * b2) / (t2 - t1);
    if (k === 0) out.x = v; else if (k === 1) out.y = v; else out.z = v;
    if (deriv) {
      const da1 = (p1 - p0) / (t1 - t0), da2 = (p2 - p1) / (t2 - t1), da3 = (p3 - p2) / (t3 - t2);
      const db1 = (a2 - a1) / (t2 - t0) + ((t2 - g) * da1 + (g - t0) * da2) / (t2 - t0);
      const db2 = (a3 - a2) / (t3 - t1) + ((t3 - g) * da2 + (g - t1) * da3) / (t3 - t1);
      const dv = (b2 - b1) / (t2 - t1) + ((t2 - g) * db1 + (g - t1) * db2) / (t2 - t1);
      if (k === 0) deriv.x = dv; else if (k === 1) deriv.y = dv; else deriv.z = dv;
    }
  }
  return out;
}
const curvePointInto = (out, c, g) => evalCurve(out, null, c, g);
const _dummy = new THREE.Vector3();

/** A trefoil path's leg 1–4 at local parameter t ∈ [0, 1]. */
export function trefoilLegPointInto(out, path, leg, t) {
  const c = path.trefoil;
  return curvePointInto(out, c, c.g0[leg] + (c.g1[leg] - c.g0[leg]) * t);
}

/** Unit tangent of a trefoil path's leg 1–4 at local parameter t. */
export function trefoilLegTangentInto(out, path, leg, t) {
  const c = path.trefoil;
  evalCurve(_dummy, out, c, c.g0[leg] + (c.g1[leg] - c.g0[leg]) * t);
  return out.lengthSq() > 1e-20 ? out.normalize() : out.subVectors(path.legB[leg], path.legA[leg]).normalize();
}

/** The raw guide's world points (for tests and the inspector): a copy of the scratch. */
export function trefoilGuideSamples(route, vStart, vEnd, size, qA = null, qB = null) {
  buildGuide(route, vStart, vEnd, size / 2, qA, qB);
  return Float64Array.from(_guide);
}

// ── Which route is ridden ────────────────────────────────────────────────────
// A presentation bridge like wormExpansion: App publishes the player's setting
// (settings.wormTunnelRoute) and every path builder reads it.

export const TUNNEL_ROUTES = ['core', 'trefoil'];
export const tunnelRoute = { mode: 'core' };
export const normalizeTunnelRoute = value => (value === 'trefoil' ? 'trefoil' : 'core');
export function setTunnelRouteMode(value) { tunnelRoute.mode = normalizeTunnelRoute(value); }
export const isTrefoilRoute = () => tunnelRoute.mode === 'trefoil';
