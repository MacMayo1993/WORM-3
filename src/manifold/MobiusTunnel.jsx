import { tunnelCoreClipUniforms } from './tunnelCoreClip.js';
import { tunnelCameraUniforms, syncTunnelCamera } from './tunnelCameraClearance.js';
import { vertexShader, fragmentShader, bumperVertexShader, bumperFragmentShader } from './mobiusTunnelShaders.js';
import { fillTunnelRideGeometry, tunnelRideCoreArc, TUNNEL_RIDE_WIDTH } from '../utils/tunnelRide.js';
import TunnelTileSurface from './TunnelTileSurface.jsx';
import { makeTunnelVeil, fillTunnelVeil, veilVertexShader, veilFragmentShader } from './tunnelRibbonVeil.js';
import { PLATFORM_FORMATION_SECONDS, platformFormationHeld } from '../worm/platformFormation.js';
import { prefersReducedMotion } from '../utils/device.js';
import { WORM_PAD_HEIGHT } from '../game/raisedCubie.js';
import { padMotion } from '../3d/padMotionBridge.js';
import { useRef, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { burrowPair } from '../worm/burrowBridge.js';
import * as THREE from 'three';
import { TUNNEL_ANCHOR_OFFSET } from '../utils/constants.js';
import { useGameStore, selectEffectiveFlipCap } from '../hooks/useGameStore.js';
import { isTrefoilRoute, makeTrefoilRoute, resolveTrefoilRouteForMeshesInto } from '../utils/trefoilRoute.js';
import {
  makeTunnelPath,
  buildTunnelPathInto,
  buildTrefoilTunnelPathInto,
  tunnelPathRibbonInto,
  tunnelPathRibbonTangentInto, tunnelRibbonSampleU, tunnelCorePoseInto,
  tunnelDockForMeshInto,
  tunnelDockWidth,
  tunnelMouthWidth,
  tunnelGaugeAt
} from '../utils/tunnelPath.js';
import { makeTileGuard, setTileGuard, tileRoom } from './tunnelTileGuard.js';
import { tunnelState } from '../worm/tunnelProgressBridge.js';
import { applyTileFlipMotion, flipWidthPulse } from './tunnelAnchorMotion.js';
import { tunnelCharges, tunnelChargeState } from './chaosStormBridge.js';
import { makeCautionOpeningUniforms, syncCautionOpening } from '../worm/healerWorm/cautionOpening.js';
import { makeTunnelEnergyUniforms, tunnelEnergySeed } from './tunnelEnergy.js';
import { coreRiddenBandWidth } from '../3d/corePassage.js';

// Keep the WORM network readable throughout a ride. The occupied lane is
// highlighted; all other possible routes keep their normal idle brightness.
// Other modes retain the quieter background tier.
const DIM_OPACITY       = 0.22;
const WORM_IDLE_OPACITY = 0.75;
const FULL_OPACITY      = 1.0;
const DIM_LERP_DOWN = 6;   // fade-out speed (× delta)
const DIM_LERP_UP   = 20;  // snap-in speed  (× delta) — nearly instant

const FACE_NORM_LOCAL = {
  PX: [1, 0, 0], NX: [-1, 0, 0],
  PY: [0, 1, 0], NY: [0, -1, 0],
  PZ: [0, 0, 1], NZ: [0, 0, -1],
};

// Band width comes from the shared gauge (tunnelPath.js): exactly the core tile's
// width where the band plugs into the core, flaring gently to its own tile. The
// rails stand a fixed share of the band's width, so a thin band has low rails.
const RIBBON_SEGS    = 96;   // even; enough samples for the curved dock shoulders
const REBUILD_EPS_SQ = 1e-4;
const RAIL_RATIO     = 0.25; // guard-rail height as a share of the band's width

// Module-level cached objects — no per-frame allocation.
const _wPos1         = new THREE.Vector3();
const _wPos2         = new THREE.Vector3();
const _wQuat1        = new THREE.Quaternion();
const _wQuat2        = new THREE.Quaternion();
const _faceNorm1     = new THREE.Vector3();
const _faceNorm2     = new THREE.Vector3();
const _vStart        = new THREE.Vector3();
const _vEnd          = new THREE.Vector3();
const _midA          = new THREE.Vector3();
const _coreCenter    = new THREE.Vector3();
const _midB          = new THREE.Vector3();
const _axis          = new THREE.Vector3();
const _perpBase      = new THREE.Vector3();
const _perpCurrent   = new THREE.Vector3();
const _segTangent    = new THREE.Vector3();
const _surfaceNormal = new THREE.Vector3();
const _up            = new THREE.Vector3(0, 1, 0);
const _side          = new THREE.Vector3(0, 0, 1);
const _whipAxis      = new THREE.Vector3();
const _ribbonPt      = new THREE.Vector3();
// Half-space pair keeping ribbon and rails behind the two stickers they hang off.
const _tileGuard     = makeTileGuard();
// The shared centerline this tunnel's band is swept along. One per module is enough:
// every rebuild fills it and consumes it synchronously inside the same useFrame.
const _tunnelPath    = makeTunnelPath();
const _surge         = { active: false, front: 0, glow: 0, arrived: false };

/**
 * Fill position + UV buffers for the Möbius ribbon.
 *
 * Path: the shared tunnel centerline (src/utils/tunnelPath.js) — a straight throat
 * out of each tile before the arms bend toward the mini-cube, with the core
 * interior skipped at u = 0.5. Sampling the same module the worm and camera ride
 * is what keeps the band welded to the route they take through it.
 *
 * Width runs from `mouthW` at the tile ends to `dockW` — the core tile's own
 * width — where each arm plugs into the core (ribbon u is by arc within each
 * arm, so |2t − 1| is how far along the arm from the dock it is).
 * Cross-section direction (_perpCurrent) rotates π via applyAxisAngle — the Möbius half-twist.
 */
// Each exposed arm owns half the ribbon parameter, but not half the route length.
// Compute before Float32 UV storage rounds the distinct exit dock to 0.5.
const ribbonArcAt = (path, t) => (t <= 0.5 ? t * 2 * path.armALen : path.total - (1 - t) * 2 * path.armBLen);

function fillRibbon(posArray, uvArray, distanceArray, path, axis, perpStart, segs, mouthW, dockW, guard, flipP1 = 0, flipP2 = 0) {
  for (let i = 0; i <= segs; i++) {
    const t = tunnelRibbonSampleU(i, segs);
    const arc = ribbonArcAt(path, t);
    // Swells at whichever end is mid-flip so the ribbon pulses with its tile.
    let w       = 0.5 * tunnelGaugeAt(Math.abs(2.0 * t - 1.0), mouthW, dockW) * flipWidthPulse(t, flipP1, flipP2);

    tunnelPathRibbonInto(_ribbonPt, path, t);
    const cx = _ribbonPt.x, cy = _ribbonPt.y, cz = _ribbonPt.z;

    // Never wider than it is deep — see tunnelTileGuard. The flip pulse above
    // multiplies the width, so this has to come after it or a swelling tile
    // punches the band straight through its own sticker.
    const room = tileRoom(guard, cx, cy, cz);
    if (w > room) w = room;

    _perpCurrent.copy(perpStart).applyAxisAngle(axis, t * Math.PI);
    tunnelPathRibbonTangentInto(_segTangent, path, t);
    _perpCurrent.addScaledVector(_segTangent, -_perpCurrent.dot(_segTangent)).normalize();

    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -w : w;
      const vi   = (i * 2 + side) * 3;
      posArray[vi]     = cx + _perpCurrent.x * sign;
      posArray[vi + 1] = cy + _perpCurrent.y * sign;
      posArray[vi + 2] = cz + _perpCurrent.z * sign;
      const ui = (i * 2 + side) * 2;
      uvArray[ui]     = side;
      uvArray[ui + 1] = t;
      distanceArray[i * 2 + side] = arc;
    }
  }
}

/**
 * Fill left and right bumper geometry buffers, including aTripFrac (t along ribbon)
 * and aDistance (arc length from tile A, matching the spine's).
 *
 * Each bumper is a thin wall that rises from a ribbon edge in the direction of the
 * ribbon's surface normal (= segTangent × perpCurrent).  Because perpCurrent rotates
 * π over the full ribbon length (the Möbius half-twist), the surface normal also
 * rotates π — the bumper that is upright at tile 1 ends inverted at tile 2,
 * demonstrating RP2 non-orientability.
 */
function fillBumpers(
  leftPosArr, rightPosArr, leftHFArr, rightHFArr, leftTFArr, rightTFArr, leftDistArr, rightDistArr,
  path, axis, perpStart, segs, mouthW, dockW, guard
) {
  for (let i = 0; i <= segs; i++) {
    const t = tunnelRibbonSampleU(i, segs);
    const arc = ribbonArcAt(path, t);
    const gauge = tunnelGaugeAt(Math.abs(2.0 * t - 1.0), mouthW, dockW);
    let w       = gauge / 2;
    let bh      = RAIL_RATIO * gauge;

    // Centre position — the same sampler fillRibbon uses, so the rails sit on the
    // band's edges through the throat bend instead of cutting the corner.
    tunnelPathRibbonInto(_ribbonPt, path, t);
    const cx = _ribbonPt.x, cy = _ribbonPt.y, cz = _ribbonPt.z;

    // The rails are the reason this bug was visible at all: they stand off the
    // ribbon along its surface normal, and where the two tiles sit on different
    // axes that normal leans OUT of the face. Spend the available clearance on
    // the band first, then give the rails whatever is left — at the mouth that
    // is nothing, so they emerge from inside the tile instead of straddling it.
    const room = tileRoom(guard, cx, cy, cz);
    if (w > room) w = room;
    const railRoom = room - w;
    if (bh > railRoom) bh = railRoom;

    // Width (cross-section) direction with Möbius half-twist
    _perpCurrent.copy(perpStart).applyAxisAngle(axis, t * Math.PI);
    tunnelPathRibbonTangentInto(_segTangent, path, t);
    _perpCurrent.addScaledVector(_segTangent, -_perpCurrent.dot(_segTangent)).normalize();

    // Surface normal: tangent × perpCurrent — rotates 180° over the ribbon length
    _surfaceNormal.crossVectors(_segTangent, _perpCurrent);
    if (_surfaceNormal.lengthSq() < 0.001) {
      _surfaceNormal.crossVectors(_up, _perpCurrent);
    }
    _surfaceNormal.normalize();

    // Ribbon edge positions
    const lx = cx - _perpCurrent.x * w;
    const ly = cy - _perpCurrent.y * w;
    const lz = cz - _perpCurrent.z * w;

    const rx = cx + _perpCurrent.x * w;
    const ry = cy + _perpCurrent.y * w;
    const rz = cz + _perpCurrent.z * w;

    // Bumper top positions (edge + surface-normal * height)
    const ltx = lx + _surfaceNormal.x * bh;
    const lty = ly + _surfaceNormal.y * bh;
    const ltz = lz + _surfaceNormal.z * bh;

    const rtx = rx + _surfaceNormal.x * bh;
    const rty = ry + _surfaceNormal.y * bh;
    const rtz = rz + _surfaceNormal.z * bh;

    const base = i * 2;
    // Left bumper: bottom (hf=0) then top (hf=1)
    leftPosArr[base * 3]       = lx;  leftPosArr[base * 3 + 1]   = ly;  leftPosArr[base * 3 + 2]   = lz;
    leftHFArr[base]            = 0;   leftTFArr[base]             = t;
    leftPosArr[(base+1)*3]     = ltx; leftPosArr[(base+1)*3 + 1] = lty; leftPosArr[(base+1)*3 + 2] = ltz;
    leftHFArr[base + 1]        = 1;   leftTFArr[base + 1]         = t;

    // Right bumper: bottom (hf=0) then top (hf=1)
    rightPosArr[base * 3]      = rx;  rightPosArr[base * 3 + 1]  = ry;  rightPosArr[base * 3 + 2]  = rz;
    rightHFArr[base]           = 0;   rightTFArr[base]            = t;
    rightPosArr[(base+1)*3]    = rtx; rightPosArr[(base+1)*3 + 1] = rty; rightPosArr[(base+1)*3 + 2] = rtz;
    rightHFArr[base + 1]       = 1;   rightTFArr[base + 1]        = t;
    leftDistArr[base] = leftDistArr[base + 1] = rightDistArr[base] = rightDistArr[base + 1] = arc;
  }
}

function createRibbonGeos(segs, continuous = false) {
  const vertCount = (segs + 1) * 2;

  // Shared quad-strip index pattern (skip the gap at segs/2 hidden by mini-cube body)
  const mainIndices = [];
  const bumpIndices = [];
  for (let i = 0; i < segs; i++) {
    if (!continuous && i === segs / 2) continue;
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    mainIndices.push(a, b, c, b, d, c);
    bumpIndices.push(a, b, c, b, d, c);
  }

  // Main ribbon
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
  geo.setAttribute('uv',       new THREE.BufferAttribute(new Float32Array(vertCount * 2), 2));
  geo.setAttribute('aDistance', new THREE.BufferAttribute(new Float32Array(vertCount), 1));
  geo.setIndex(mainIndices);

  // Both rails are drawn as ONE mesh (one draw, one material) over shared
  // buffers; leftGeo/rightGeo are the CPU-side halves the fills write into, views
  // onto the same memory, so the route code keeps addressing each rail on its own.
  const railGeo = new THREE.BufferGeometry();
  const railPos = new Float32Array(vertCount * 2 * 3);
  const railHeight = new Float32Array(vertCount * 2), railTrip = new Float32Array(vertCount * 2);
  const railDistance = new Float32Array(vertCount * 2);
  railGeo.setAttribute('position',    new THREE.BufferAttribute(railPos, 3));
  railGeo.setAttribute('aHeightFrac', new THREE.BufferAttribute(railHeight, 1));
  railGeo.setAttribute('aTripFrac',   new THREE.BufferAttribute(railTrip, 1));
  railGeo.setAttribute('aDistance',   new THREE.BufferAttribute(railDistance, 1));
  railGeo.setIndex([...bumpIndices, ...bumpIndices.map(i => i + vertCount)]);
  function railHalf(side) {
    const start = side * vertCount, bg = new THREE.BufferGeometry();
    bg.setAttribute('position',    new THREE.BufferAttribute(railPos.subarray(start * 3, (start + vertCount) * 3), 3));
    bg.setAttribute('aHeightFrac', new THREE.BufferAttribute(railHeight.subarray(start, start + vertCount), 1));
    bg.setAttribute('aTripFrac',   new THREE.BufferAttribute(railTrip.subarray(start, start + vertCount), 1));
    bg.setAttribute('aDistance',   new THREE.BufferAttribute(railDistance.subarray(start, start + vertCount), 1));
    return bg;
  }

  return { geo, leftGeo: railHalf(0), rightGeo: railHalf(1), railGeo };
}

/**
 * MobiusTunnel — the FOCUS tier: one Möbius ribbon, two edge rails, and an open translucent veil.
 *
 * This is the expensive, high-fidelity render, and it is deliberately rare. WormholeNetwork
 * mounts at most FOCUS_BUDGET of these — the tunnel the worm is traversing plus the most
 * recent flip events — while every other active pair is drawn by RestingCords as a single
 * merged, cheaply-shaded strand. Nothing here should be made cheaper for density's sake;
 * density is the resting tier's job.
 *
 * The opaque satin spine carries a half-twist. Two translucent curled sides
 * borrow the intro passages' ribs and spiral light while leaving the top open.
 * They reuse the exact ribbon edge and rail frames, with no new travel route.
 *
 * Bumpers on each ribbon edge physically rotate 180° over the ribbon length due to the
 * Möbius half-twist, going from upright to inverted — demonstrating RP2 non-orientability.
 * A bright glow at the halfway point marks the exact flip moment.
 *
 * The actual core sticker is the destination; no floating portal planes cover it.
 */
/** A trefoil band's narrowest width, as a share of its mouth width. */
const TREFOIL_BAND_WAIST = 0.7;

const MobiusTunnel = ({
  meshIdx1, meshIdx2, dirKey1, dirKey2, cubieRefs, flips, color1, color2, tunnelId,
  gridId1, gridId2, tunnelBirths, tunnelPulses, raisedPresentation = false, active1 = true, active2 = true,
  style1 = 'solid', style2 = 'solid',
}) => {
  const flipCap          = useGameStore(selectEffectiveFlipCap);
  const wormMode = useGameStore(s => s.wormHealerMode);
  const detailed = useGameStore(s => !s.perfReducedFX);
  const ribbonMode = wormMode || raisedPresentation;
  const styled = style1 !== 'solid' || style2 !== 'solid';
  const segments = wormMode ? 160 : RIBBON_SEGS;
  const meshRef          = useRef();
  // Warm the on-screen band once, without registering it in the mirror room.
  // Reflecting even exterior arms would fill the otherwise clear center.
  const rootRef = useRef();
  const warmed = useRef(false);
  const gl = useThree(s => s.gl);
  const scene = useThree(s => s.scene);
  const formationAge = useRef(0);
  const trefoilRouteRef = useRef(null);
  if (!trefoilRouteRef.current) trefoilRouteRef.current = makeTrefoilRoute();
  const lastTrefoilRef = useRef(false);
  const pulseT           = useRef(Math.random() * Math.PI * 2);
  const dimRef           = useRef(WORM_IDLE_OPACITY);
  const lastStartRef     = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastEndRef       = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastGaugeRef     = useRef(-1);
  const occupiedGaugeRef = useRef(0);
  const lastDockARef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastDockBRef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));

  const { geo, leftGeo, rightGeo, railGeo } = useMemo(() => createRibbonGeos(segments, ribbonMode), [segments, ribbonMode]);
  const veilGeo = useMemo(() => detailed ? makeTunnelVeil(segments, ribbonMode) : null, [segments, ribbonMode, detailed]);

  // Whip uniforms are created once and spread BY REFERENCE into the ribbon and
  // both bumper materials, so all three read the same {value} objects and stay
  // welded together while the ribbon snaps.
  const whipUniforms = useMemo(() => ({
    uWhipAxis:  { value: new THREE.Vector3(0, 1, 0) },
    uWhipAmp:   { value: 0.0 },
    uWhipPhase: { value: 0.0 },
  }), []);

  // The band's charge (tunnelEnergy.js), shared by reference with rails and veil.
  const energyUniforms = useMemo(() => makeTunnelEnergyUniforms(), []);
  energyUniforms.uEnergySeed.value = tunnelEnergySeed(tunnelId ?? gridId1 ?? '');

  // Keep uniform objects stable; endpoint changes update colors in place.
  const cautionUniforms = useMemo(() => makeCautionOpeningUniforms(), []);
  const uniforms = useMemo(() => ({
    uColorA:      { value: new THREE.Color(color1) },
    uColorB:      { value: new THREE.Color(color2) },
    uOpacity:     { value: 0.92 },
    uRideMode:    { value: 0 },
    uCameraClearance: { value: 0 },
    ...tunnelCameraUniforms,
    uRideCore:    { value: 0.5 },
    uPatternRepeats: { value: 1 },
    uTileCenterA: { value: new THREE.Vector3() },
    uTileCenterB: { value: new THREE.Vector3() },
    uTime:        { value: 0.0 },
    uGrowT:       { value: 1.0 },
    uPulseBoost:  { value: 0.0 },
    uIdlePadProgress: { value: 0 },
    uIdlePadAmp: { value: 0 },
    uSolitonProgress: { value: -1.0 },
    uSolitonAmp:      { value: 0.0 },
    ...tunnelCoreClipUniforms,
    ...cautionUniforms,
    ...whipUniforms,
    ...energyUniforms,
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const railUniforms = useMemo(() => ({
    uColorA: uniforms.uColorA,
    uColorB: uniforms.uColorB,
    uRideCore: uniforms.uRideCore,
    uOpacity: { value: 0.93 },
    uRideMode: uniforms.uRideMode,
    uCameraClearance: uniforms.uCameraClearance,
    ...tunnelCameraUniforms,
    uGrowT: uniforms.uGrowT,
    uTime: uniforms.uTime,
    ...tunnelCoreClipUniforms,
    ...cautionUniforms,
    ...whipUniforms,
    ...energyUniforms,
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const dead = flips >= flipCap;
    const cA = dead ? '#555555' : color1;
    const cB = dead ? '#444444' : color2;
    uniforms.uColorA.value.set(cA);
    uniforms.uColorB.value.set(cB);
  }, [color1, color2, flips, flipCap, uniforms]);

  useEffect(() => {
    lastStartRef.current.set(Infinity, Infinity, Infinity);
    const g = geo, lg = leftGeo, rg = rightGeo, rl = railGeo;
    return () => { g.dispose(); lg.dispose(); rg.dispose(); rl.dispose(); };
  }, [geo, leftGeo, rightGeo, railGeo]);
  useEffect(() => {
    lastStartRef.current.set(Infinity, Infinity, Infinity);
    return () => veilGeo?.dispose();
  }, [veilGeo]);

  useFrame((_state, delta) => {
    const state = useGameStore.getState();
    if (wormMode && tunnelState.active && _state.camera.getWorldDirection) {
      syncTunnelCamera(_state.camera, tunnelState.rideHead, tunnelState.lensLift);
    }
    syncCautionOpening(cautionUniforms, wormMode ? tunnelState.fallOpening : null);
    const occupied = tunnelState.activeTunnelId === tunnelId || tunnelState.occupiedTunnelIds.has(tunnelId);
    // Keep exterior connections visible. Every band is clipped at the core
    // shell; the local lens clearance applies only to the remaining arms.
    uniforms.uRideMode.value = ribbonMode ? 1 : 0;
    uniforms.uCameraClearance.value = wormMode && tunnelState.active ? 1 : 0;
    const root = rootRef.current;
    if (root && wormMode && !warmed.current) {
      // The ride disables desktop AO, so link its on-screen variant before
      // the worm enters. Bands never join the mirror capture's subject layer.
      warmed.current = true;
      gl.compile?.(root, _state.camera, scene);
    }
    if (raisedPresentation && (state.settings?.reducedMotion || prefersReducedMotion())) delta = 0;
    if (state.settings?.reducedMotion || state.settings?.reduceFlashing || prefersReducedMotion() || (wormMode && (state.wormPaused || !state.wormAlive))) delta = 0;
    const mesh1 = cubieRefs[meshIdx1];
    const mesh2 = cubieRefs[meshIdx2];
    if (!mesh1 || !mesh2 || !meshRef.current) return;

    mesh1.getWorldPosition(_wPos1);
    mesh1.getWorldQuaternion(_wQuat1);
    mesh2.getWorldPosition(_wPos2);
    mesh2.getWorldQuaternion(_wQuat2);

    const n1 = FACE_NORM_LOCAL[dirKey1];
    const n2 = FACE_NORM_LOCAL[dirKey2];
    _faceNorm1.set(n1[0], n1[1], n1[2]).applyQuaternion(_wQuat1);
    _faceNorm2.set(n2[0], n2[1], n2[2]).applyQuaternion(_wQuat2);

    const formationState = useGameStore.getState();
    const mouthLift = formationState.wormHealerMode ? WORM_PAD_HEIGHT * (burrowPair(tunnelId)?.openness ?? 1) : 0;
    const cubeLift = raisedPresentation ? Math.max(0, padMotion.get(tunnelId)?.lift ?? 0) : 0;
    // Ribbon anchors: just inside each sticker tile's own surface, so the ribbon
    // reaches the tile the player flipped rather than the far side of its cubie.
    _vStart.copy(_wPos1).addScaledVector(_faceNorm1, TUNNEL_ANCHOR_OFFSET + mouthLift + (active1 ? cubeLift : 0));
    _vEnd  .copy(_wPos2).addScaledVector(_faceNorm2, TUNNEL_ANCHOR_OFFSET + mouthLift + (active2 ? cubeLift : 0));

    // Ride each tile's own flip animation — vibration into the anchors, squash
    // into the width. The anchors change every frame during a flip, so the
    // movement check below rebuilds and the ribbon shakes along with the tile.
    const flipP1 = applyTileFlipMotion(_vStart, _faceNorm1, gridId1);
    const flipP2 = applyTileFlipMotion(_vEnd, _faceNorm2, gridId2);
    const tileFlipping = flipP1 > 0 || flipP2 > 0;

    // Dock on the antipodal core's own tile beneath each mouth (the one showing
    // where the tunnel leads), carried by the cubie's live rotation exactly as
    // the core's copy of its slice is. Flip motion stays on the anchors only.
    tunnelDockForMeshInto(_midA, meshIdx1, dirKey1, state.size, mesh1);
    tunnelDockForMeshInto(_midB, meshIdx2, dirKey2, state.size, mesh2);
    // A head or recorded tail rides the simulation's fixed route. Applying the
    // cosmetic core zoom here would move the track out from under that history
    // and the camera, especially on the crossing and exit arm.
    const coreZoom = wormMode && !occupied ? (tunnelState.coreZoom ?? 1) : 1;
    tunnelCorePoseInto(_midA, coreZoom, tunnelState.coreZoomAnchor);
    tunnelCorePoseInto(_midB, coreZoom, tunnelState.coreZoomAnchor);
    tunnelCorePoseInto(_coreCenter.set(0, 0, 0), coreZoom, tunnelState.coreZoomAnchor);

    // The player's trefoil route (WORM only): round the core on a branch of the
    // pierced trefoil, the same route the sim rides (wormLogic), carried by
    // each cubie's live rotation exactly as the core route's docks are.
    const trefoil = wormMode && isTrefoilRoute() && gridId1 && gridId2
      ? resolveTrefoilRouteForMeshesInto(trefoilRouteRef.current, gridId1, meshIdx1, dirKey1, gridId2, meshIdx2, dirKey2, state.size)
      : null;
    const onTrefoil = !!trefoil?.valid;

    // Unoccupied bands follow the enlarged core. Occupied bands keep their route
    // until the last body segment clears; the one being ridden widens with the
    // opening it dives into, capped to a modest exterior approach width.
    // The sampled crossing remains for alignment but is not drawn in the core.
    const isActive = tunnelState.active && tunnelState.activeTunnelId === tunnelId;
    // Keep the last ridden gauge beneath the trailing body. Switching straight
    // to the tiny resting dock when the head finishes made the floor collapse
    // underneath the tail, even though its route and occupancy were retained.
    if (isActive && wormMode) occupiedGaugeRef.current = coreRiddenBandWidth(state.size, tunnelState.coreZoom ?? 1);
    else if (!occupied) occupiedGaugeRef.current = 0;
    const mouthW = wormMode ? TUNNEL_RIDE_WIDTH : tunnelMouthWidth(state.size);
    // A trefoil band never plugs into a core tile, so it keeps most of its width.
    const dockW = occupied && wormMode
      ? (occupiedGaugeRef.current || coreRiddenBandWidth(state.size, 1))
      : onTrefoil ? mouthW * TREFOIL_BAND_WAIST : tunnelDockWidth(state.size) * coreZoom;

    const routeChanged = onTrefoil !== lastTrefoilRef.current;
    lastTrefoilRef.current = onTrefoil;
    const moved = tileFlipping || routeChanged ||
      lastDockARef.current.distanceToSquared(_midA) > 1e-12 ||
      lastDockBRef.current.distanceToSquared(_midB) > 1e-12 ||
      Math.abs(dockW - lastGaugeRef.current) > 1e-4 ||
      lastStartRef.current.distanceToSquared(_vStart) > REBUILD_EPS_SQ ||
      lastEndRef  .current.distanceToSquared(_vEnd)   > REBUILD_EPS_SQ;

    uniforms.uTime.value += delta;

    if (moved) {
      lastStartRef.current.copy(_vStart);
      lastEndRef  .current.copy(_vEnd);
      lastGaugeRef.current = dockW;
      lastDockARef.current.copy(_midA); lastDockBRef.current.copy(_midB);

      // The route itself — throats along each tile's own world normal, docks on the
      // core tiles beneath them, crossing through the centre. Everything below sweeps this.
      if (onTrefoil) buildTrefoilTunnelPathInto(_tunnelPath, _vStart, _faceNorm1, _vEnd, _faceNorm2, trefoil, state.size, mesh1.quaternion, mesh2.quaternion);
      else buildTunnelPathInto(_tunnelPath, _vStart, _faceNorm1, _vEnd, _faceNorm2, _midA, _midB, _coreCenter);
      uniforms.uPatternRepeats.value = _tunnelPath.total / mouthW;
      energyUniforms.uTunnelLength.value = _tunnelPath.total || 1;
      uniforms.uTileCenterA.value.copy(_wPos1);
      uniforms.uTileCenterB.value.copy(_wPos2);

      // Twist axis: overall start-to-end direction
      _axis.subVectors(_vEnd, _vStart).normalize();

      // Initial cross-section direction: tangent to tile 1's face surface.
      _perpBase.crossVectors(_axis, _faceNorm1);
      if (_perpBase.lengthSq() < 0.001) _perpBase.crossVectors(_axis, _up);
      if (_perpBase.lengthSq() < 0.001) _perpBase.crossVectors(_axis, _side);
      _perpBase.normalize();

      // Whip displacement runs perpendicular to the ribbon SURFACE (axis × width
      // direction). Displacing along _perpBase itself would only widen the band.
      _whipAxis.crossVectors(_axis, _perpBase);
      if (_whipAxis.lengthSq() < 0.001) _whipAxis.set(0, 1, 0);
      _whipAxis.normalize();
      whipUniforms.uWhipAxis.value.copy(_whipAxis);

      // Anchors after flip motion, so a shaking tile carries its own guard plane
      // with it rather than letting the band slip out from behind the sticker.
      setTileGuard(_tileGuard, _vStart, _faceNorm1, _vEnd, _faceNorm2);

      if (ribbonMode) {
        fillTunnelRideGeometry(geo, leftGeo, rightGeo, _tunnelPath, segments, mouthW, dockW);
        uniforms.uRideCore.value = tunnelRideCoreArc(_tunnelPath) / (_tunnelPath.total || 1);
      } else {
        fillRibbon(
          geo.attributes.position.array,
          geo.attributes.uv.array,
          geo.attributes.aDistance.array,
          _tunnelPath,
          _axis, _perpBase,
          RIBBON_SEGS, mouthW, dockW, _tileGuard, flipP1, flipP2
        );
        fillBumpers(
          leftGeo.attributes.position.array,
          rightGeo.attributes.position.array,
          leftGeo.attributes.aHeightFrac.array,
          rightGeo.attributes.aHeightFrac.array,
          leftGeo.attributes.aTripFrac.array,
          rightGeo.attributes.aTripFrac.array,
          leftGeo.attributes.aDistance.array,
          rightGeo.attributes.aDistance.array,
          _tunnelPath,
          _axis, _perpBase,
          RIBBON_SEGS, mouthW, dockW, _tileGuard
        );
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.uv.needsUpdate = true;
      geo.attributes.aDistance.needsUpdate = true;
      geo.computeVertexNormals();
      if (veilGeo) fillTunnelVeil(veilGeo, geo, leftGeo, _tunnelPath, segments, _tileGuard);
      // The halves are views onto the drawn rail's buffers: upload those.
      railGeo.attributes.position.needsUpdate    = true;
      railGeo.attributes.aHeightFrac.needsUpdate = true;
      railGeo.attributes.aTripFrac.needsUpdate   = true;
      railGeo.attributes.aDistance.needsUpdate   = true;
    }

    // Dim system:
    //  • worm traversing this tunnel  → full brightness (snaps in)
    //  • worm traversing another one  → retain its readable idle brightness
    //  • no traversal underway        → all tunnels stay at the comfortable idle level
    const targetDim = isActive
      ? FULL_OPACITY
      : tunnelState.active && !wormMode
        ? DIM_OPACITY
        : WORM_IDLE_OPACITY;
    const lerpSpeed = targetDim > dimRef.current ? DIM_LERP_UP : DIM_LERP_DOWN;
    dimRef.current += (targetDim - dimRef.current) * Math.min(1, delta * lerpSpeed);
    const burrow = burrowPair(tunnelId);
    const openness = burrow?.openness ?? 1;
    const dim = dimRef.current * openness;

    // Subtle opacity pulse, scaled by dim factor
    pulseT.current += delta * 1.5;
    uniforms.uOpacity.value     = (0.90 + Math.sin(pulseT.current) * 0.04) * dim;
    railUniforms.uOpacity.value = (0.92 + Math.sin(pulseT.current) * 0.03) * dim;

    // The charge recedes with the band when another tunnel is being ridden, and
    // eases while the lens is inside this one, so it never fights the worm.
    energyUniforms.uEnergyGain.value = openness * (isActive ? 0.6 : Math.min(1, dimRef.current / WORM_IDLE_OPACITY));
    // Drawn to the flipped tile: the rebound runs to the mouths on flipped tiles.
    const anyFlipped = active1 || active2;
    energyUniforms.uEnergyDrawn.value.set(active1 || !anyFlipped ? 1 : 0, active2 || !anyFlipped ? 1 : 0);

    // Tunnel birth: grow-in from both portal ends toward centre (first flip only)
    const birth = tunnelId ? tunnelBirths?.[tunnelId] : null;
    let whipAmp = 0;
    let whipPhase = 0;
    if (formationState.wormHealerMode) {
      const reduced = formationState.settings?.reducedMotion || formationState.settings?.reduceFlashing || prefersReducedMotion();
      if (reduced) formationAge.current = PLATFORM_FORMATION_SECONDS;
      else if (!platformFormationHeld(formationState)) formationAge.current += Math.min(delta, .05);
      const progress = Math.min(1, formationAge.current / PLATFORM_FORMATION_SECONDS);
      const a = mesh1.userData.wormPlatformFormation;
      const b = mesh2.userData.wormPlatformFormation;
      // A jump that hurried the pieces up hurries the band with them.
      const rushed = a?.rushed || b?.rushed;
      uniforms.uGrowT.value = burrow ? openness : reduced ? 1 : Math.min(rushed ? 1 : progress,
        a?.formationTarget === 1 ? a.formationProgress : 1,
        b?.formationTarget === 1 ? b.formationProgress : 1);

    } else if (birth) {
      const rawT = (performance.now() - birth.startMs) / birth.durationMs;
      uniforms.uGrowT.value = Math.min(1, Math.max(0, rawT));
      // A pair's first identification snaps hardest — this happens at most once
      // per pair, so it can afford to be the biggest movement in the scene.
      if (rawT < 1) {
        const env = Math.sin(Math.max(0, rawT) * Math.PI);
        whipAmp = env * env * 0.30;
        whipPhase = rawT * 26.0;
      }
    } else {
      uniforms.uGrowT.value = 1.0;
    }
    uniforms.uGrowT.value = Math.min(uniforms.uGrowT.value, openness);

    // Tunnel pulse: on a flip, fire a travelling light-soliton from the entry tile
    // (vUv.y=0) through the centre to its antipodal partner (vUv.y=1), plus a small
    // overall brightness burst.
    const pulse = tunnelId ? tunnelPulses?.[tunnelId] : null;
    if (pulse) {
      const rawT = (performance.now() - pulse.startMs) / pulse.durationMs;
      if (rawT < 1) {
        const env = Math.sin(rawT * Math.PI);
        uniforms.uPulseBoost.value = env;
        uniforms.uSolitonProgress.value = rawT; // entry → centre → exit
        uniforms.uSolitonAmp.value = env;       // fade in/out over the trip
        // The whip rides the soliton: peaks at mid-travel and dies at both ends,
        // so the ribbon visibly snaps as the pulse runs through it. Squaring the
        // envelope keeps the movement tight rather than a slow wobble.
        whipAmp = Math.max(whipAmp, env * env * 0.16);
        whipPhase = rawT * 22.0;
      } else {
        uniforms.uPulseBoost.value = 0;
        uniforms.uSolitonAmp.value = 0;
      }
    } else {
      uniforms.uPulseBoost.value = 0;
      uniforms.uSolitonAmp.value = 0;
    }

    // Chaos surge (ChaosStorm owns the clock): the same soliton, run from
    // whichever tile the storm struck, with the ribbon crackling bright and
    // snapping as the charge passes through its twist.
    const surge = tunnelId && tunnelCharges.size ? tunnelCharges.get(tunnelId) : undefined;
    if (surge) {
      const nowMs = performance.now();
      if (tunnelChargeState(surge, nowMs, _surge).active) {
        const env = _surge.glow;
        uniforms.uSolitonProgress.value = surge.fromGridId === gridId2 ? 1 - _surge.front : _surge.front;
        uniforms.uSolitonAmp.value = Math.max(uniforms.uSolitonAmp.value, env);
        uniforms.uPulseBoost.value = Math.max(uniforms.uPulseBoost.value, env * (0.75 + 0.25 * Math.sin(nowMs * 0.06)));
        const surgeWhip = env * env * 0.12;
        if (surgeWhip > whipAmp) {
          whipAmp = surgeWhip;
          whipPhase = _surge.front * 22.0;
        }
      }
    }

    const pad = padMotion.get(tunnelId);
    uniforms.uIdlePadProgress.value = (pad?.cycle ?? 0) * 0.5;
    uniforms.uIdlePadAmp.value = pad?.active && pad.animated && !isActive
      ? Math.sin(Math.PI * pad.cycle) * 0.6 : 0;

    // Shared by reference with both bumper materials — write once.
    whipUniforms.uWhipAmp.value = ribbonMode ? 0 : whipAmp;
    whipUniforms.uWhipPhase.value = whipPhase;
  });

  return (
    <group ref={rootRef}>
      {/* The solid Möbius spine stays readable inside the intro-inspired open curls.
          frustumCulled is off here: vertex positions are written in world
          space into meshes parented at the origin, so the lazily-computed bounding sphere goes
          stale on the first rebuild and culling against it pops the ribbon in and out. */}
      <mesh ref={meshRef} geometry={geo} frustumCulled={false} visible={!styled}>
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          side={THREE.DoubleSide}
          transparent={!ribbonMode}
          depthWrite={ribbonMode}
          toneMapped={false}
          extensions={{ derivatives: true }}
        />
      </mesh>
      {styled && <>
        <TunnelTileSurface geometry={geo} style={style1} color={color1} antiColor={color2} uniforms={uniforms} side={0} rideMode={ribbonMode} />
        <TunnelTileSurface geometry={geo} style={style2} color={color2} antiColor={color1} uniforms={uniforms} side={1} rideMode={ribbonMode} />
      </>}

      {/* Both rails in one draw; they follow the strip's endpoint colors through the core. */}
      <mesh name="tunnel-rails" geometry={railGeo} frustumCulled={false}>
        <shaderMaterial
          uniforms={railUniforms}
          vertexShader={bumperVertexShader}
          fragmentShader={bumperFragmentShader}
          extensions={{ derivatives: true }}
          side={THREE.DoubleSide}
          transparent={!ribbonMode}
          depthWrite={ribbonMode}
          toneMapped={false}
        />
      </mesh>

      {veilGeo && <mesh name="tunnel-open-veil" geometry={veilGeo} frustumCulled={false} renderOrder={1}>
        <shaderMaterial uniforms={uniforms} vertexShader={veilVertexShader} fragmentShader={veilFragmentShader}
          side={THREE.DoubleSide} transparent depthWrite={false} toneMapped={false} extensions={{ derivatives: true }} />
      </mesh>}

    </group>
  );
};

export default MobiusTunnel;
