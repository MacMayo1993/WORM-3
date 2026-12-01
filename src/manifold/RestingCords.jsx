import { padMotion } from '../3d/padMotionBridge.js';
import { useRef, useEffect, useMemo } from 'react';
import { burrowPair } from '../worm/burrowBridge.js';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TUNNEL_ANCHOR_OFFSET } from '../utils/constants.js';
import { useGameStore, selectEffectiveFlipCap } from '../hooks/useGameStore.js';
import { makeTileGuard, setTileGuard, tileRoom } from './tunnelTileGuard.js';
import { tunnelState } from '../worm/tunnelProgressBridge.js';
import { applyTileFlipMotion, flipWidthPulse } from './tunnelAnchorMotion.js';
import { isTrefoilRoute, makeTrefoilRoute, resolveTrefoilRouteForMeshesInto } from '../utils/trefoilRoute.js';
import { tunnelDockForMeshInto, tunnelDockWidth, tunnelGaugeAt, makeTunnelPath, buildTunnelPathInto, buildTrefoilTunnelPathInto, tunnelPathRibbonInto, tunnelPathRibbonTangentInto, tunnelRibbonSampleU, tunnelCorePoseInto } from '../utils/tunnelPath.js';
import { tunnelCharges, tunnelChargeState } from './chaosStormBridge.js';

/**
 * RestingCords — the whole wormhole network as ONE draw call.
 *
 * Every active antipodal pair used to render a full Möbius ribbon plus two
 * bumper walls plus two portal quads (5 transparent meshes running a fragment
 * shader with dFdx/dFdy fresnel). At ~27 pairs on a 3×3 that is ~135 stacked
 * transparent draws, all converging on the single mini-cube focus — which is
 * what produced the white blow-out at the centre of the screen and the "too
 * busy" read.
 *
 * This component draws the resting majority instead: one merged buffer, one
 * trivial shader, normal alpha blending (not additive, so overlapping cords
 * cannot accumulate to white), and a density-scaled alpha ramp that hollows
 * each cord out before it reaches the core. That ramp is driven by how many
 * cords are actually live: with a handful there is no pile-up to prevent and
 * they cross the core intact, and only as the network fills does the middle
 * drop out, so the N² pile-up is never drawn but a lone tunnel still visibly
 * threads the centre.
 *
 * Full Möbius detail is reserved for the focus tier (see WormholeNetwork).
 *
 * Cords are camera-facing: the vertex shader expands the centerline into a
 * screen-facing strip, so a hairline cord keeps a constant apparent width
 * instead of vanishing when viewed edge-on. The Möbius half-twist is not
 * legible at this width anyway — the focus tier carries it.
 */

// Must be even: the segment at CORD_SEGS/2 is the gap hidden by the mini-cube body.
const CORD_SEGS = 32;
const VERTS_PER_STRAND   = (CORD_SEGS + 1) * 2;
const INDICES_PER_STRAND = (CORD_SEGS - 1) * 6;

// A cord narrows toward the core the way the full ribbon does, to the width of
// the core tile it docks on (tunnelGaugeAt), which reads as "diving in" without
// the old fixed taper taking it to sub-pixel width in the middle of the screen.

// Width ramp by flip count. A resting cord stays quiet; a pair one flip from
// FLIP_CAP is visibly fat and hot. This is the visual rank the old render
// lacked entirely — every strand looked identical regardless of its state.
// The floor is what a freshly-opened pair gets, so it has to be legible on its
// own: at 1 of 6 flips the previous 0.05/0.20 ramp produced a 0.075-wide
// strand that was effectively invisible.
const CORD_W_MIN = 0.15;
const CORD_W_MAX = 0.30;

// Density at which the core-crossing fade reaches full strength. The fade
// exists to stop N cords piling up alpha on the one point they all share; with
// only a handful active there is no pile-up to prevent, and hiding the crossing
// throws away the very thing the tunnel is demonstrating.
const MID_FADE_FROM = 3;   // at or below this many cords: no fade at all
const MID_FADE_FULL = 12;  // at or above this many: full fade

const REBUILD_EPS_SQ = 1e-4;

// Rewritten whenever a strand moves. aSide is fixed per vertex at creation.
const DYNAMIC_ATTRS = ['position', 'aTangent', 'aColor', 'aT', 'aWidth', 'aHeat', 'aCharge', 'aFront', 'aSurgeColor'];

// Cords recede while the worm is inside a tunnel so the active ribbon reads.
const IDLE_OPACITY = 1.0;
const DIM_OPACITY  = 0.28;
const DIM_LERP     = 6;

const FACE_NORM_LOCAL = {
  PX: [1, 0, 0], NX: [-1, 0, 0],
  PY: [0, 1, 0], NY: [0, -1, 0],
  PZ: [0, 0, 1], NZ: [0, 0, -1],
};

// Module-level scratch — this runs every frame over every strand, so nothing
// here may allocate.
const _wPos1     = new THREE.Vector3();
const _wPos2     = new THREE.Vector3();
const _wQuat1    = new THREE.Quaternion();
const _wQuat2    = new THREE.Quaternion();
const _faceNorm1 = new THREE.Vector3();
const _faceNorm2 = new THREE.Vector3();
const _vStart    = new THREE.Vector3();
const _vEnd      = new THREE.Vector3();
const _midA      = new THREE.Vector3();
const _midB      = new THREE.Vector3();
const _coreCenter = new THREE.Vector3();
const _colorA    = new THREE.Color();
const _colorB    = new THREE.Color();
const _charge    = { active: false, front: 0, glow: 0, arrived: false };
// The colour a surge carries (the flipped tile's); electric blue when none is given.
const _surgeColor = { r: 0.42, g: 0.78, b: 1 };
// Half-space pair keeping each cord behind the two stickers it hangs off.
const _tileGuard = makeTileGuard();

const vertexShader = `
  attribute float aSide;      // -1 / +1 across the strip width
  attribute float aT;         // 0→1 along the strand
  attribute vec3  aTangent;   // local direction along the curved strand
  attribute float aWidth;     // world-space strip width for this vertex
  attribute vec3  aColor;
  attribute float aHeat;      // flips / effective flip cap
  attribute float aCharge;    // chaos surge brightness; sign = which end it entered
  attribute float aFront;     // how far the surge has run, 0 → 1 from its entry end
  attribute vec3  aSurgeColor; // the flipped tile's colour the surge carries

  varying float vSide;
  varying float vT;
  varying vec3  vColor;
  varying float vHeat;
  varying float vCharge;
  varying float vFront;
  varying vec3  vSurgeColor;

  void main() {
    vSurgeColor = aSurgeColor;
    vSide   = aSide;
    vT      = aT;
    vColor  = aColor;
    vHeat   = aHeat;
    vCharge = aCharge;
    vFront  = aFront;

    vec4 mv = modelViewMatrix * vec4(position, 1.0);

    // Expand the centerline into a screen-facing strip. In view space the
    // camera looks down -Z, so crossing the tangent with Z gives the on-screen
    // perpendicular. Guard the degenerate case where the strand points almost
    // straight at the camera (cross length → 0, normalize would produce NaN).
    vec3  tView = normalize(mat3(modelViewMatrix) * aTangent);
    vec3  c     = cross(tView, vec3(0.0, 0.0, 1.0));
    float cl    = length(c);
    vec3  perp  = cl > 1e-4 ? c / cl : vec3(1.0, 0.0, 0.0);

    mv.xyz += perp * (aSide * aWidth * 0.5);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uMidFade;   // 0 = draw straight through the core, 1 = full fade

  varying float vSide;
  varying float vT;
  varying vec3  vColor;
  varying float vHeat;
  varying float vCharge;
  varying float vFront;
  varying vec3  vSurgeColor;

  void main() {
    // A chaos surge running through this cord. It crosses the core intact —
    // the crossing is the point of the surge — so it relaxes the core fade.
    float glow = abs(vCharge);

    // Fade out before the core. This is what kills the starburst: the middle
    // ~30% of every resting cord is never rasterised, so the one point all 27
    // strands share stops accumulating alpha.
    //
    // Scaled by density (uMidFade). At low tunnel counts there is no pile-up to
    // prevent, and the crossing is the whole point of the mechanic — so the
    // cord is drawn intact and only starts hollowing out as the network fills.
    float d       = abs(vT - 0.5);
    float midFade = mix(1.0, smoothstep(0.14, 0.34, d), uMidFade * (1.0 - glow));
    if (midFade <= 0.001) discard;

    // Soft edges across the width so a thin cord reads as a filament rather
    // than a hard-edged band.
    float u        = vSide * 0.5 + 0.5;
    float edgeFade = smoothstep(0.0, 0.42, u) * smoothstep(1.0, 0.58, u);

    // Single scroll layer travelling toward the core from each end. No second
    // parallax layer, no fresnel, no derivatives — this tier is fill-rate
    // bound on mobile and the detail is invisible at hairline width anyway.
    float halfPos = vT < 0.5 ? vT * 2.0 : (1.0 - vT) * 2.0;
    float scroll  = fract(halfPos * 3.0 - uTime * 0.55);
    float spark   = (1.0 - smoothstep(0.0, 0.13, scroll)) * 0.5;

    // Heat ladder: cold pairs sit quieter and duller so they stay background,
    // hot pairs saturate and brighten toward the cap. The floors here matter as
    // much as the ramp — a pair at 1 of 6 flips still has to be a thing you can
    // see, or the whole tier reads as switched off.
    float luma = dot(vColor, vec3(0.299, 0.587, 0.114));
    vec3  col  = mix(vec3(luma), vColor, 0.55 + vHeat * 0.45);

    // One flip from death the cord becomes unstable and crackles.
    float danger  = smoothstep(0.72, 1.0, vHeat);
    float crackle = 1.0 + danger * 0.45 * sin(uTime * 26.0 + vT * 34.0);

    float intensity = (0.80 + spark + vHeat * 0.6) * crackle;
    col *= intensity;

    float alpha = (0.42 + vHeat * 0.38) * midFade * edgeFade * uOpacity;

    // Electrified span: everything behind the surge front crackles in the flipped
    // tile's colour, and the front itself burns white as it travels tile → core → twin.
    if (glow > 0.001) {
      float along   = vCharge > 0.0 ? vT : 1.0 - vT;
      float lit     = 1.0 - smoothstep(vFront - 0.03, vFront + 0.03, along);
      float head    = exp(-pow((along - vFront) / 0.07, 2.0));
      float arc     = 0.62 + 0.38 * sin(uTime * 57.0 + vT * 93.0 + vSide * 3.0);
      vec3  electric = mix(vSurgeColor, vec3(1.0), head);
      float amount  = glow * max(lit * arc * 0.85, head);
      col   = mix(col, electric * 1.7, clamp(amount, 0.0, 1.0));
      alpha = max(alpha, glow * (lit * 0.7 * arc + head) * edgeFade * uOpacity);
    }
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Allocate the merged geometry once at max capacity.
 *
 * The index buffer is static: every slot gets the same quad-strip pattern
 * (minus the mini-cube gap) offset by its base vertex. Per frame we pack the
 * visible strands into slots 0..n-1 and clamp the draw range, so hidden or
 * unused slots cost nothing beyond the memory.
 */
function createCordGeometry(maxStrands) {
  const vertCount = maxStrands * VERTS_PER_STRAND;
  const geo = new THREE.BufferGeometry();

  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
  geo.setAttribute('aTangent', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
  geo.setAttribute('aColor',   new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
  geo.setAttribute('aSide',    new THREE.BufferAttribute(new Float32Array(vertCount),     1));
  geo.setAttribute('aT',       new THREE.BufferAttribute(new Float32Array(vertCount),     1));
  geo.setAttribute('aWidth',   new THREE.BufferAttribute(new Float32Array(vertCount),     1));
  geo.setAttribute('aHeat',    new THREE.BufferAttribute(new Float32Array(vertCount),     1));
  geo.setAttribute('aCharge',  new THREE.BufferAttribute(new Float32Array(vertCount),     1));
  geo.setAttribute('aFront',   new THREE.BufferAttribute(new Float32Array(vertCount),     1));
  geo.setAttribute('aSurgeColor', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));

  const side = geo.attributes.aSide.array;
  for (let v = 0; v < vertCount; v++) side[v] = v % 2 === 0 ? -1 : 1;
  for (const name of DYNAMIC_ATTRS) geo.attributes[name].setUsage(THREE.DynamicDrawUsage);

  const indices = new Uint32Array(maxStrands * INDICES_PER_STRAND);
  let w = 0;
  for (let k = 0; k < maxStrands; k++) {
    const base = k * VERTS_PER_STRAND;
    for (let i = 0; i < CORD_SEGS; i++) {
      if (i === CORD_SEGS / 2) continue; // gap hidden by the mini-cube body
      const a = base + i * 2, b = a + 1, c = a + 2, dd = a + 3;
      indices[w++] = a; indices[w++] = b; indices[w++] = c;
      indices[w++] = b; indices[w++] = dd; indices[w++] = c;
    }
  }
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.setDrawRange(0, 0);
  return geo;
}

/**
 * Write one strand into slot `slot`.
 *
 * Path matches MobiusTunnel.fillRibbon: startPos → midA (first arm), gap,
 * midB → endPos (second arm), narrowing to `dockWidth` (the core tile's width)
 * where it plugs in. Both arms follow the same smooth shoulders as the focus band.
 */
const cordPath = makeTunnelPath();
const _trefoilCord = { route: null, size: 0, qA: null, qB: null };
const cordPoint = new THREE.Vector3(), cordTangent = new THREE.Vector3();
function fillCord(attrs, slot, startPos, midAPos, midBPos, endPos, width, dockWidth, colorA, colorB, heat, guard, flipP1 = 0, flipP2 = 0, charge = 0, front = 0, surge = _surgeColor, trefoil = null) {
  const { pos, tan, col, tt, wid, heatArr, chargeArr, frontArr, surgeArr } = attrs;
  const halfSegs = CORD_SEGS / 2;
  const base = slot * VERTS_PER_STRAND;

  // The player's trefoil route rounds the core, so it keeps its width there.
  if (trefoil) buildTrefoilTunnelPathInto(cordPath, startPos, _faceNorm1, endPos, _faceNorm2, trefoil.route, trefoil.size, trefoil.qA, trefoil.qB);
  else buildTunnelPathInto(cordPath, startPos, _faceNorm1, endPos, _faceNorm2, midAPos, midBPos, _coreCenter);
  if (trefoil) dockWidth = width;

  for (let i = 0; i <= CORD_SEGS; i++) {
    const t = tunnelRibbonSampleU(i, CORD_SEGS);
    // Swell at whichever end is mid-flip, so the cord pulses with the tile
    // rather than only being dragged around by it.
    let w       = tunnelGaugeAt(Math.abs(2.0 * t - 1.0), width, Math.min(width, dockWidth)) * flipWidthPulse(t, flipP1, flipP2);
    // A charged cord swells with the surge, most where the front is right now.
    if (charge !== 0) {
      const along = charge > 0 ? t : 1 - t;
      w *= 1 + Math.abs(charge) * (0.35 + 0.9 * Math.exp(-(((along - front) / 0.1) ** 2)));
    }

    tunnelPathRibbonInto(cordPoint, cordPath, t);
    tunnelPathRibbonTangentInto(cordTangent, cordPath, t);
    const { x: cx, y: cy, z: cz } = cordPoint;
    const { x: nx, y: ny, z: nz } = cordTangent;

    // The strip is expanded camera-facing in the vertex shader, so which way it
    // spreads is not known here — but the offset is always aWidth/2 long, and a
    // displacement of that length can breach a plane by at most that much. Cap
    // it against the clearance to the tiles (see tunnelTileGuard) and the cord
    // cannot cross its own sticker from any viewing angle.
    const room = 2 * tileRoom(guard, cx, cy, cz);
    if (w > room) w = room;

    // Each half carries its own tile's colour — same convention as the ribbon.
    const c = i <= halfSegs ? colorA : colorB;

    for (let sgn = 0; sgn < 2; sgn++) {
      const vi = base + i * 2 + sgn;
      const p3 = vi * 3;
      pos[p3] = cx; pos[p3 + 1] = cy; pos[p3 + 2] = cz;
      tan[p3] = nx; tan[p3 + 1] = ny; tan[p3 + 2] = nz;
      col[p3] = c.r; col[p3 + 1] = c.g; col[p3 + 2] = c.b;
      tt[vi]      = t;
      wid[vi]     = w;
      heatArr[vi] = heat;
      chargeArr[vi] = charge;
      frontArr[vi]  = front;
      surgeArr[p3] = surge.r; surgeArr[p3 + 1] = surge.g; surgeArr[p3 + 2] = surge.b;
    }
  }
}

const RestingCords = ({ tunnels, cubieRefs, focusIds, maxStrands, raisedPresentation = false }) => {
  const flipCap = useGameStore(selectEffectiveFlipCap);
  const meshRef = useRef();
  const dimRef  = useRef(IDLE_OPACITY);
  // Cached endpoints keyed by slot-independent strand index, so we can skip the
  // buffer upload entirely on frames where nothing moved.
  const lastEndpointsRef = useRef(new Float32Array(0));
  const forceRebuildRef  = useRef(true);
  // Slots drawn last upload, so a strand that drops out is overwritten once.
  const uploadedSlotsRef = useRef(0);

  const geo = useMemo(() => createCordGeometry(maxStrands), [maxStrands]);

  const attrs = useMemo(() => ({
    pos:     geo.attributes.position.array,
    tan:     geo.attributes.aTangent.array,
    col:     geo.attributes.aColor.array,
    tt:      geo.attributes.aT.array,
    wid:     geo.attributes.aWidth.array,
    heatArr: geo.attributes.aHeat.array,
    chargeArr: geo.attributes.aCharge.array,
    frontArr: geo.attributes.aFront.array,
    surgeArr: geo.attributes.aSurgeColor.array,
  }), [geo]);
  // Last surge value written per slot, so a cord is rewritten on the frame its
  // charge ends as well as while it runs.
  const chargeCacheRef = useRef(new Float32Array(maxStrands));

  const previousZoom = useRef(1);
  // The trefoil route (WORM only): one route record per cord slot, and the mode last drawn.
  const trefoilRoutesRef = useRef([]);
  const lastTrefoilRef = useRef(false);
  const uniforms = useMemo(() => ({
    uTime:    { value: 0 },
    uOpacity: { value: IDLE_OPACITY },
    uMidFade: { value: 0 },
  }), []);

  useEffect(() => {
    if (lastEndpointsRef.current.length < tunnels.length * 6) {
      lastEndpointsRef.current = new Float32Array(tunnels.length * 6);
    }
    forceRebuildRef.current = true;
  }, [tunnels, focusIds]);

  useEffect(() => () => geo.dispose(), [geo]);

  useFrame((_state, delta) => {
    if (!meshRef.current) return;

    uniforms.uTime.value += delta;

    const target = tunnelState.active ? DIM_OPACITY : IDLE_OPACITY;
    dimRef.current += (target - dimRef.current) * Math.min(1, delta * DIM_LERP);
    uniforms.uOpacity.value = dimRef.current;

    const cache = lastEndpointsRef.current;
    let moved = forceRebuildRef.current;
    let slot  = 0;
    const nowMs = tunnelCharges.size ? performance.now() : 0;
    const state = useGameStore.getState(), size = state.size;
    const coreZoom = state.wormHealerMode ? (tunnelState.coreZoom ?? 1) : 1;
    const onTrefoil = state.wormHealerMode && isTrefoilRoute();
    if (onTrefoil !== lastTrefoilRef.current) moved = true;
    lastTrefoilRef.current = onTrefoil;
    tunnelCorePoseInto(_coreCenter.set(0, 0, 0), coreZoom, tunnelState.coreZoomAnchor);
    if (coreZoom !== previousZoom.current) moved = true;
    previousZoom.current = coreZoom;
    if (chargeCacheRef.current.length < maxStrands) chargeCacheRef.current = new Float32Array(maxStrands);
    const chargeCache = chargeCacheRef.current;

    for (let i = 0; i < tunnels.length && slot < maxStrands; i++) {
      const t = tunnels[i];
      if (focusIds.has(t.pairId)) continue; // drawn at full detail by the focus tier
      const burrow = burrowPair(t.pairId);
      const openness = burrow?.openness ?? 1;
      if (burrow) moved = true; // Includes the last frame of an opening/retreat.
      if (openness <= 0) continue;

      const mesh1 = cubieRefs[t.meshIdx1];
      const mesh2 = cubieRefs[t.meshIdx2];
      if (!mesh1 || !mesh2) continue;

      mesh1.getWorldPosition(_wPos1);
      mesh1.getWorldQuaternion(_wQuat1);
      mesh2.getWorldPosition(_wPos2);
      mesh2.getWorldQuaternion(_wQuat2);

      const n1 = FACE_NORM_LOCAL[t.dirKey1];
      const n2 = FACE_NORM_LOCAL[t.dirKey2];
      _faceNorm1.set(n1[0], n1[1], n1[2]).applyQuaternion(_wQuat1);
      _faceNorm2.set(n2[0], n2[1], n2[2]).applyQuaternion(_wQuat2);

      const lift = raisedPresentation ? Math.max(0, padMotion.get(t.pairId)?.lift ?? 0) : 0;
      _vStart.copy(_wPos1).addScaledVector(_faceNorm1, TUNNEL_ANCHOR_OFFSET + (t.active1 ? lift : 0));
      _vEnd.copy(_wPos2).addScaledVector(_faceNorm2, TUNNEL_ANCHOR_OFFSET + (t.active2 ? lift : 0));

      // Ride the tiles' own flip animation. The anchors move every frame while a
      // flip runs, so the movement check below sees them and rebuilds — the cord
      // shakes in lockstep with the tile instead of staying welded to a still point.
      const flipP1 = applyTileFlipMotion(_vStart, _faceNorm1, t.id);
      const flipP2 = applyTileFlipMotion(_vEnd, _faceNorm2, t.gridId2);
      if (flipP1 > 0 || flipP2 > 0) moved = true;

      // Chaos surge through this pair (ChaosStorm owns the clock). The sign says
      // which end it entered by: + from this cord's first tile, − from its twin.
      let charge = 0;
      let front = 0;
      const surge = nowMs ? tunnelCharges.get(t.pairId) : undefined;
      if (surge && tunnelChargeState(surge, nowMs, _charge).active) {
        charge = _charge.glow * (surge.fromGridId === t.gridId2 ? -1 : 1);
        front = _charge.front;
        if (charge === 0) charge = 1e-4;
      }
      const surgeColor = surge?.r != null ? surge : _surgeColor;
      if (charge !== 0 || chargeCache[slot] !== 0) moved = true;
      chargeCache[slot] = charge;

      // Dock on the antipodal core's tiles beneath each mouth, matching the ribbon.
      tunnelDockForMeshInto(_midA, t.meshIdx1, t.dirKey1, size, mesh1);
      tunnelDockForMeshInto(_midB, t.meshIdx2, t.dirKey2, size, mesh2);
      tunnelCorePoseInto(_midA, coreZoom, tunnelState.coreZoomAnchor);
      tunnelCorePoseInto(_midB, coreZoom, tunnelState.coreZoomAnchor);

      const c = slot * 6;
      if (!moved) {
        const dx1 = cache[c] - _vStart.x, dy1 = cache[c + 1] - _vStart.y, dz1 = cache[c + 2] - _vStart.z;
        const dx2 = cache[c + 3] - _vEnd.x, dy2 = cache[c + 4] - _vEnd.y, dz2 = cache[c + 5] - _vEnd.z;
        if (dx1 * dx1 + dy1 * dy1 + dz1 * dz1 > REBUILD_EPS_SQ ||
            dx2 * dx2 + dy2 * dy2 + dz2 * dz2 > REBUILD_EPS_SQ) {
          moved = true;
        }
      }

      if (moved) {
        cache[c]     = _vStart.x; cache[c + 1] = _vStart.y; cache[c + 2] = _vStart.z;
        cache[c + 3] = _vEnd.x;   cache[c + 4] = _vEnd.y;   cache[c + 5] = _vEnd.z;

        const heat  = Math.min(1, t.flips / flipCap);
        const width = (CORD_W_MIN + (CORD_W_MAX - CORD_W_MIN) * heat) * openness;
        _colorA.set(t.color1);
        _colorB.set(t.color2);
        // Anchors after flip motion, so a shaking tile carries its guard plane.
        setTileGuard(_tileGuard, _vStart, _faceNorm1, _vEnd, _faceNorm2);
        let trefoil = null;
        if (onTrefoil) {
          const routes = trefoilRoutesRef.current;
          while (routes.length <= slot) routes.push(makeTrefoilRoute());
          const route = resolveTrefoilRouteForMeshesInto(routes[slot], t.id, t.meshIdx1, t.dirKey1, t.gridId2, t.meshIdx2, t.dirKey2, size);
          if (route.valid) {
            _trefoilCord.route = route; _trefoilCord.size = size; _trefoilCord.qA = mesh1.quaternion; _trefoilCord.qB = mesh2.quaternion;
            trefoil = _trefoilCord;
          }
        }
        fillCord(attrs, slot, _vStart, _midA, _midB, _vEnd, width, tunnelDockWidth(size) * coreZoom, _colorA, _colorB, heat, _tileGuard, flipP1, flipP2, charge, front, surgeColor, trefoil);
      }
      slot++;
    }

    if (moved) {
      // Upload only the live slots. The buffers are sized for MAX_TUNNELS, and
      // sending the whole pool every frame while pads bounce was ~0.5 MB a frame
      // for the twenty-odd cords a storm actually draws.
      const span = Math.max(slot, uploadedSlotsRef.current) * VERTS_PER_STRAND;
      if (span > 0) {
        for (const name of DYNAMIC_ATTRS) {
          const a = geo.attributes[name];
          a.clearUpdateRanges();
          a.addUpdateRange(0, span * a.itemSize);
          a.needsUpdate = true;
        }
      }
      uploadedSlotsRef.current = slot;
      forceRebuildRef.current = false;
    }

    geo.setDrawRange(0, slot * INDICES_PER_STRAND);

    // Density-driven core fade: only hollow the cords out once enough of them
    // share the core for the pile-up to actually matter.
    uniforms.uMidFade.value = Math.min(1, Math.max(0,
      (slot - MID_FADE_FROM) / (MID_FADE_FULL - MID_FADE_FROM)
    ));
  });

  return (
    // Positions are written in world space into a mesh at the origin, so the
    // geometry's bounding sphere is meaningless — culling against it would pop
    // strands in and out. Disable it explicitly.
    <mesh ref={meshRef} geometry={geo} frustumCulled={false}>
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        side={THREE.DoubleSide}
        transparent
        depthWrite={false}
        blending={THREE.NormalBlending}
      />
    </mesh>
  );
};

export default RestingCords;
