import { bumpTileRolls } from './tileStyleIdentity.js';
import { tunnelState } from '../worm/tunnelProgressBridge.js';
import { createExteriorPortals, exteriorPortalWarmupMaterial } from './exteriorPortals.js';
import { rideXrayAmount, rideXrayTarget, stepRideXray } from './rideXray.js';
import { megaChassisLayout } from './megaChassis.js';
import { CubieBodyBatchProvider } from './CubieBodyBatches.jsx';
import { wormExpansion, currentExplosion, rescaleExpandedCubies } from '../worm/wormExpansion.js';
import { getViewPowerDef } from '../worm/healerWorm/viewPowerups.js';
import { bodyMaterialProps } from './cubeViewStyles.js';
import { raisedCubieExtent } from './raisedCubieMotion.js';
import { cubeExpansionMultiplier, cubeExpansionScale } from '../game/cubeWorldGeometry.js';
import React, { useRef, useState, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import PuzzleOrbitControls from './PuzzleOrbitControls.jsx';
import { MAX_DISTANCE_BY_SIZE } from './cameraLimits.js';
import * as THREE from 'three';
import gsap from 'gsap';
import Cubie from './Cubie.jsx';
import { createCubieTicks, CubieTicksProvider } from './cubieTicks.js';
import VoidCore from './VoidCore.jsx';
// DragGuide removed - real-time rotation provides visual feedback
import CursorHighlight from '../components/overlays/CursorHighlight.jsx';
import ActionPairPreview from '../components/overlays/ActionPairPreview.jsx';
import SolveHighlight from '../components/overlays/SolveHighlight.jsx';
import WormholeNetwork from '../manifold/WormholeNetwork.jsx';
import ChaosStorm from '../manifold/ChaosStorm.jsx';
import ChaosIgnitionMarker from '../manifold/ChaosIgnitionMarker.jsx';
import { ignitionTileAt } from '../game/chaosIgnition.js';
import { flipTurnsLocked } from '../game/flipRelapse.js';
import { feel } from '../utils/feel.js';
import FlipPropagationWave from '../manifold/FlipPropagationWave.jsx';
import { vibrate } from '../utils/audio.js';
import { warmFlipPortal } from './flipPortal.js';
import { createStickerPortalWarmupMaterials } from './stickerPortalShaders.js';
import { updateSharedTime, updateSharedTremor, updateSharedSpin, updateSharedGaze, updateDiceRoll, setDiceCellState, warmUpDefaultStyles } from './styles/TileStyleMaterials.jsx';
import { StickerInstanceProvider } from './StickerInstances.jsx';
import StickerAnimationDriver from './StickerAnimationDriver.jsx';
import CameraFlipKick from './CameraFlipKick.jsx';
import { useGameStore, selectEffectiveFlipCap } from '../hooks/useGameStore.js';
import { useShallow } from 'zustand/react/shallow';
import { resolveColors } from '../utils/colorSchemes.js';
import { liveRotation, setLiveRotation, resetLiveRotation, syncRotationFrame } from '../worm/liveRotation.js';
import { createOpeningTurn, advanceOpeningTurn } from '../worm/healerWorm/openingRotation.js';
const jumpRescueActive = () => {
  const state = useGameStore.getState();
  return state.wormJumpRescueActive || state.wormPhase === 'falling';
};
// Scratch layer/angle lists handed to setLiveRotation every frame — it copies out
// of them, so they are reused rather than reallocated per frame.
const _liveLayers = [];
const _liveAngles = [];
import { tunnelCameraInside } from '../worm/tunnelVisibility.js';
import { tunnelMouthGlow } from '../worm/tunnelMouthGlow.js';
import { liveCubies } from '../worm/liveCubies.js';
import { wormSegments } from '../worm/wormSegments.js';
import InspectionViews from './InspectionViews.jsx';
import { getManifoldGridId } from '../game/gridIds.js';
import { recordChaosHealing } from '../game/chaosExperience.js';
import { collectHealWave, healTilePair, isHealable } from '../game/chaosHeal.js';
import { buildManifoldGridMap } from '../game/manifoldLogic.js';
import { EARN_DISPARITY_TILE_RESTORE } from '../utils/economyConstants.js';
import { pruneExpiredFx } from '../utils/transientFx.js';

// Reusable axis vectors and quaternion (allocated once, never recreated)
const _axisCol = new THREE.Vector3(1, 0, 0);
const _axisRow = new THREE.Vector3(0, 1, 0);
const _axisDepth = new THREE.Vector3(0, 0, 1);
const _rotQuat = new THREE.Quaternion();

// Scratch vectors for getBasis() — pre-allocated to avoid GC pressure during drag events.
const _basisF = new THREE.Vector3();
const _basisR = new THREE.Vector3();
const _basisU = new THREE.Vector3();
// Scratch vectors for mapSwipe() — avoids per-call allocations.
const _swipe = new THREE.Vector3();
const _projected = new THREE.Vector3();
const _rotAxis = new THREE.Vector3();
// Scratch objects for normalFromEvent() — avoids a Matrix3/Matrix4 allocation
// on every pointer-down event (the resulting Vector3 must stay an owned clone;
// see comment at its usage site).
const _normalMat3 = new THREE.Matrix3();
const _identityMat4 = new THREE.Matrix4();

// Pre-allocated pool for live drag base positions/rotations.
// Mega Mode supports size 15, so a rotated slice can contain up to 15² = 225 cubies.
const _MAX_SLICE = 225;
const _dragPosPool = Array.from({ length: _MAX_SLICE }, () => new THREE.Vector3());
const _dragRotPool = Array.from({ length: _MAX_SLICE }, () => new THREE.Quaternion());
const _dragBasePositions = new Map();
const _dragBaseRotations = new Map();

// Mobile detection
const isTouchDevice = typeof window !== 'undefined' && (
  'ontouchstart' in window ||
  navigator.maxTouchPoints > 0 ||
  window.matchMedia('(pointer: coarse)').matches
);

// Drag threshold - small for immediate response
const DRAG_THRESHOLD = isTouchDevice ? 8 : 5;

// Max camera distance per cube size — defined once at module scope to avoid
// creating a new object literal on every CubeAssembly render.

// Pixels of drag to complete a 90° rotation
const PIXELS_PER_90DEG = 100;

const CubeAssembly = React.memo(({
  size, cubies, onMove, onTapFlip, animState, onAnimComplete,
  onCascadeComplete, manifoldMap,
  onSelectTile, onClearTileSelection, onFlipWaveComplete,
  solveHighlights,
  onFaceRotationMode,
}) => {
  // ── State from store (batched with useShallow to reduce subscription count) ──
  const {
    explosionFactor,
    cursor,
    showCursor,
    flipMode,
    flipWaveOrigins,
    wormHealerMode,
    wormViewPower,
    wormTunnelActive,
    isBiomeMode,
    rotationEpoch,
    settings,
    chaosLevel,
    chaosIgnitionShown,
    cameraOrbitRequest,
    cameraOrbitDir,
    demoStep,
  } = useGameStore(
    useShallow(s => ({
      explosionFactor: s.explosionT,
      // Chaos bolts are NOT subscribed here: ChaosStorm reads them from its own
      // render-only channel, so a bolt no longer re-renders the whole assembly.
      cursor: s.cursor,
      showCursor: s.showCursor,
      flipMode: s.flipMode,
      flipWaveOrigins: s.flipWaveOrigins,
      wormHealerMode: s.wormHealerMode,
      wormViewPower: s.wormViewPower,
      // Cubie swaps Random-mode view/material types when the adaptive tier
      // changes. Re-render this owner too so its post-child layout pass patches
      // the replacement materials before a tunnel can expose the aperture.
      perfReducedFX: s.perfReducedFX,
      // Keep puzzle controls disabled through the tunnel ride. Exterior visibility
      // is handled per frame from the lens position below.
      wormTunnelActive: s.wormHealerMode && s.wormPhase === 'tunnel',
      isBiomeMode: s.settings?.biomeMode?.enabled,
      rotationEpoch: s.rotationEpoch,
      settings: s.settings,
      chaosLevel: s.chaosLevel,
      // The first-strike pick: its marker is only mounted while the round waits.
      chaosIgnitionShown: s.chaosLevel === 0 && (s.chaosIgnitionPicking || !!s.chaosIgnition),
      cameraOrbitRequest: s.cameraOrbitRequest,
      cameraOrbitDir: s.cameraOrbitDir,
      demoStep: s.demoMode ? s.demoStep : null,
    }))
  );
  const powerView = wormHealerMode ? getViewPowerDef(wormViewPower)?.view : null;
  const exteriorRef = useRef(null);
  const exteriorPortals = useMemo(() => createExteriorPortals(), []);
  // Retire old material hooks before a replacement attempt patches its meshes.
  useLayoutEffect(() => () => exteriorPortals.dispose(), [exteriorPortals]);
  // Cube/style commits refresh materials, without scanning the scene each frame.
  useLayoutEffect(() => { exteriorPortals.apply(exteriorRef.current); });
  const rideXray = useRef(0);
  useFrame(({ camera }, delta) => {
    const state = useGameStore.getState();
    exteriorPortals.update(state.wormHealerMode ? tunnelState.portalTunnel : null, size, wormExpansion.amount,
      state.wormHealerMode ? tunnelState.fallOpening : null);
    // A ride watched from outside sees through the shell to the core (rideXray.js).
    rideXray.current = stepRideXray(rideXray.current, rideXrayTarget(state, tunnelState), delta);
    exteriorPortals.xray(rideXrayAmount(rideXray.current), camera.position);
    tunnelState.mouthGlow = state.wormHealerMode && state.wormAlive &&
      ['entering', 'exiting', 'windout'].includes(state.wormPhase)
      ? tunnelMouthGlow(camera.position, tunnelState.portalTunnel, size, wormExpansion.amount) : 0;
    if (exteriorRef.current) exteriorRef.current.visible = !state.wormHealerMode ||
      !tunnelCameraInside(camera.position, size, state.wormPhase, tunnelState.portalTunnel);
  }, -0.24); // after the chase camera (-0.25), before tile batches sample visibility
  const cubieRefs = useRef([]);
  // Expose cubie refs + size to ParityOrbs so orbs can read live cubie transforms each frame.
  liveCubies.refs = cubieRefs.current;
  liveCubies.size = size;
  const controlsRef = useRef();
  const controlsEnabledRef = useRef(true); // Track controls state with ref for immediate updates
  const cubeGroupRef = useRef(null);
  const gsapAnimRef = useRef(null);
  const openingTurnRef = useRef(null);
  const pendingTurnCompleteRef = useRef(null);
  const renderedFinalTurnRef = useRef(null);
  // Freeze an in-flight layer synchronously with the rescue transition. A React
  // render alone can arrive after GSAP has advanced another gameplay frame.
  useEffect(() => useGameStore.subscribe(
    s => s.wormJumpRescueActive || s.wormPhase === 'falling',
    held => gsapAnimRef.current?.paused(held)
  ), []);
  const initializedMoveRef = useRef(null);
  const animProgressRef = useRef({ value: 0 });
  const { camera, gl, scene } = useThree();
  const [dragStart, setDragStart] = useState(null);
  const dragStartRef = useRef(null); // Ref version for immediate access in listeners
  const longPressTimerRef = useRef(null);
  const longPressTriggeredRef = useRef(false);

  // Live drag rotation state - tracks real-time rotation as user drags
  const liveDragRef = useRef(null); // { axis, sliceIndex, angle, dir, basePositions, baseRotations }
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const skipNextAnimRef = useRef(false); // Skip animState animation after live drag

  // Pre-computed set of ref indices that belong to the current animation slice.
  // Computed ONCE when animation starts from the canonical grid positions,
  // so it's immune to floating-point drift from incremental rotations.
  const sliceIndicesRef = useRef(null);

  // Mega Mode only: the chassis boxes beneath each rotating plane spin in lock-step
  // with that plane (in ITS own direction — the two hazard planes turn opposite
  // ways) so the swept side-stickers always stay in front of their black backing.
  // One group ref per rotating plane; their quaternions are written every frame by
  // the priority -1 useFrame. megaChassisRef mirrors the current chassis descriptor
  // so that frame loop can read the per-band directions without a stale closure.
  const megaBandRefs = useRef([]);
  const megaChassisGroupRef = useRef(null);
  const megaChassisRef = useRef(null);
  // Per-cubie-index turn direction for the active animation (a slice pair can turn
  // its two planes in opposite directions), built alongside sliceIndicesRef.
  const sliceDirByIdxRef = useRef(null);

  const getBasis = () => {
    camera.getWorldDirection(_basisF).normalize();
    _basisR.crossVectors(camera.up, _basisF).normalize();
    _basisU.crossVectors(_basisF, _basisR).normalize();
    return { right: _basisR, upScreen: _basisU };
  };

  // Result is stored in dragData.n and read across the full pointermove gesture
  // (not consumed immediately), so it must be an owned Vector3, not shared scratch.
  // This only runs once per pointer-down, not per frame, so the allocation is cheap.
  const normalFromEvent = e => {
    const n = (e?.face?.normal || new THREE.Vector3(0, 0, 1)).clone();
    _normalMat3.getNormalMatrix(e?.object?.matrixWorld ?? _identityMat4);
    n.applyNormalMatrix(_normalMat3).normalize();
    return n;
  };

  const sgn = v => v >= 0 ? 1 : -1;

  const mapSwipe = (faceN, dx, dy, isFaceTwist = false) => {
    // If face twist mode, rotate around the face normal itself
    if (isFaceTwist) {
      const ax = Math.abs(faceN.x), ay = Math.abs(faceN.y), az = Math.abs(faceN.z);
      const m = Math.max(ax, ay, az);
      let axis, twistDir;
      if (m === ax) { axis = 'col'; twistDir = -sgn(faceN.x) * sgn(dx); } // Flipped
      else if (m === ay) { axis = 'row'; twistDir = -sgn(faceN.y) * sgn(-dy); } // Flipped
      else { axis = 'depth'; twistDir = -sgn(faceN.z) * sgn(dx); } // Flipped
      return { axis, dir: twistDir };
    }
    // Normal slice rotation
    const { right, upScreen } = getBasis();
    _swipe.set(0, 0, 0).addScaledVector(right, dx).addScaledVector(upScreen, dy);
    _projected.copy(_swipe).projectOnPlane(faceN);
    if (_projected.lengthSq() < 1e-6) return null;
    _rotAxis.crossVectors(_projected, faceN).normalize();
    const ra = _rotAxis;
    const ax = Math.abs(ra.x), ay = Math.abs(ra.y), az = Math.abs(ra.z);
    if (ax >= ay && ax >= az) return { axis: 'col', dir: sgn(ra.x) };
    if (ay >= ax && ay >= az) return { axis: 'row', dir: sgn(ra.y) };
    return { axis: 'depth', dir: sgn(ra.z) };
  };

  const dirFromNormal = n => {
    const a = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)], m = Math.max(...a);
    if (m === a[0]) return n.x >= 0 ? 'PX' : 'NX';
    if (m === a[1]) return n.y >= 0 ? 'PY' : 'NY';
    return n.z >= 0 ? 'PZ' : 'NZ';
  };

  // Stable callback ref pattern: avoids recreating the function on every render,
  // which would defeat React.memo on all Cubie children.
  const animStateRef = useRef(animState);
  animStateRef.current = animState;
  const prevRotationEpochRef = useRef(rotationEpoch);
  const flipModeRef = useRef(flipMode);
  flipModeRef.current = flipMode;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onTapFlipRef = useRef(onTapFlip);
  onTapFlipRef.current = onTapFlip;
  const onSelectTileRef = useRef(onSelectTile);
  onSelectTileRef.current = onSelectTile;
  const onFaceRotationModeRef = useRef(onFaceRotationMode);
  onFaceRotationModeRef.current = onFaceRotationMode;
  const onClearTileSelectionRef = useRef(onClearTileSelection);
  onClearTileSelectionRef.current = onClearTileSelection;

  const onPointerDown = useCallback(({ pos, worldPos, event }) => {
    if (useGameStore.getState().wormHealerMode || jumpRescueActive()) return;
    if (animStateRef.current) return;
    if (gsapAnimRef.current) return;

    // Get the native event - R3F wraps it
    const nativeEvent = event.nativeEvent || event;

    // Get coordinates - try multiple sources for compatibility
    let screenX, screenY;
    if (nativeEvent.touches && nativeEvent.touches.length > 0) {
      screenX = nativeEvent.touches[0].clientX;
      screenY = nativeEvent.touches[0].clientY;
    } else if (nativeEvent.clientX !== undefined) {
      screenX = nativeEvent.clientX;
      screenY = nativeEvent.clientY;
    } else if (event.clientX !== undefined) {
      screenX = event.clientX;
      screenY = event.clientY;
    } else {
      // Fallback to pointer coordinates from R3F event
      screenX = event.pointer?.x * window.innerWidth / 2 + window.innerWidth / 2;
      screenY = -event.pointer?.y * window.innerHeight / 2 + window.innerHeight / 2;
    }

    // Prevent default to stop touch scrolling and other gestures
    if (nativeEvent.preventDefault) nativeEvent.preventDefault();
    if (event.stopPropagation) event.stopPropagation();

    // Immediately clear any tile selection UI when touching the cube
    if (onClearTileSelectionRef.current) onClearTileSelectionRef.current();

    const n = normalFromEvent(event);

    // Reject hits that don't land on the outer face for the computed direction.
    // When the worm camera is inside the cube (tunnel traversal), R3F's ray can
    // intersect the back face of an outer cubie mesh, producing an inward-pointing
    // normal and therefore the wrong dirKey. Checking that the cubie's grid position
    // actually sits on the surface for that direction is a robust guard against this.
    const s = sizeRef.current;
    const dirKey = dirFromNormal(n);
    const isOuterFace = (
      (dirKey === 'PX' && pos.x === s - 1) ||
      (dirKey === 'NX' && pos.x === 0) ||
      (dirKey === 'PY' && pos.y === s - 1) ||
      (dirKey === 'NY' && pos.y === 0) ||
      (dirKey === 'PZ' && pos.z === s - 1) ||
      (dirKey === 'NZ' && pos.z === 0)
    );
    if (!isOuterFace) return;

    const dragData = {
      pos, worldPos, event,
      screenX,
      screenY,
      n,
      shiftKey: nativeEvent.shiftKey || event.shiftKey,
      isRightClick: (nativeEvent.button === 2) || (event.button === 2)
    };

    dragStartRef.current = dragData; // Set ref immediately for listeners
    setDragStart(dragData);
    longPressTriggeredRef.current = false;

    // Disable camera controls immediately so TrackballControls never processes this touch.
    // If controls stay enabled through pointerdown, THREE.TrackballControls adds the pointer
    // to its internal _pointers array. When we later disable mid-drag, its onPointerUp never
    // runs to clean up, leaving a stale entry. On the next touch THREE sees 2 pointers and
    // enters zoom mode instead of orbit mode — breaking every subsequent rotation gesture.
    controlsEnabledRef.current = false;
    if (controlsRef.current) controlsRef.current.enabled = false;
  }, []);

  // Mega replaces 1,178 individual body meshes with one chassis. Convert a hit
  // on that box back into the same grid coordinate a Cubie would have supplied,
  // retaining tile taps and slice drags without rebuilding per-cubie hit meshes.
  const onMegaChassisPointerDown = useCallback((event) => {
    if (currentExplosion(useGameStore.getState()) > 0 || !cubeGroupRef.current || !event.point || !event.face?.normal) return;
    const s = sizeRef.current;
    const k = (s - 1) / 2;
    const local = cubeGroupRef.current.worldToLocal(event.point.clone());
    const clampIndex = value => Math.max(0, Math.min(s - 1, Math.round(value + k)));
    const pos = {
      x: clampIndex(local.x),
      y: clampIndex(local.y),
      z: clampIndex(local.z),
    };
    const n = event.face.normal;
    if (Math.abs(n.x) > 0.5) pos.x = n.x > 0 ? s - 1 : 0;
    else if (Math.abs(n.y) > 0.5) pos.y = n.y > 0 ? s - 1 : 0;
    else pos.z = n.z > 0 ? s - 1 : 0;
    onPointerDown({ pos, worldPos: event.point, event });
  }, [onPointerDown]);


  // Set up global move/up listeners once - use refs for immediate access
  useEffect(() => {
    const getClientCoords = (e) => {
      if (e.touches && e.touches.length > 0) {
        return { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
      }
      return { clientX: e.clientX, clientY: e.clientY };
    };

    const move = e => {
      if (useGameStore.getState().wormHealerMode || jumpRescueActive()) return;
      const ds = dragStartRef.current;
      if (!ds) return;
      e.preventDefault();
      const { clientX, clientY } = getClientCoords(e);
      const dx = clientX - ds.screenX, dy = clientY - ds.screenY;
      const dist = Math.hypot(dx, dy);

      if (dist > DRAG_THRESHOLD && longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      // Start live drag if threshold exceeded
      if (!liveDragRef.current && dist >= DRAG_THRESHOLD) {
        {
          // Standalone Disparity mode auto-shuffles and is played by healing tiles,
          // not manual turns, so block manual rotation there. Story levels are
          // always solved with real turns and flips (they no longer use chaos), so
          // never block rotation while a story level is active.
          const _cs = useGameStore.getState();
          if (_cs.chaosLevel > 0 && !_cs.currentLevelData) return;
          // Aiming the first strike: a turn here would scramble the board out
          // from under the round's scripted unshuffle. Taps still aim.
          if (_cs.chaosIgnitionPicking) return;
          // A flip level holding its turns (first-flip highlight, relapse lesson,
          // opening, win) must not start a drag it would refuse to commit.
          if (flipTurnsLocked(_cs)) return;
        }
        if (gsapAnimRef.current) return;
        const m = mapSwipe(ds.n, dx, dy, ds.shiftKey);
        if (m) {
          if (onClearTileSelectionRef.current) onClearTileSelectionRef.current();
          const sliceIndex = ds.pos[m.axis === 'col' ? 'x' : m.axis === 'row' ? 'y' : 'z'];
          const sliceIndices = new Set();
          const n = sizeRef.current * sizeRef.current * sizeRef.current;
          for (let idx = 0; idx < n; idx++) {
            const z = idx % sizeRef.current;
            const y = Math.floor(idx / sizeRef.current) % sizeRef.current;
            const x = Math.floor(idx / (sizeRef.current * sizeRef.current));
            if ((m.axis === 'col' && x === sliceIndex) ||
              (m.axis === 'row' && y === sliceIndex) ||
              (m.axis === 'depth' && z === sliceIndex)) {
              sliceIndices.add(idx);
            }
          }
          _dragBasePositions.clear();
          _dragBaseRotations.clear();
          let _poolIdx = 0;
          sliceIndices.forEach(idx => {
            const g = cubieRefs.current[idx];
            if (g) {
              _dragPosPool[_poolIdx].copy(g.position);
              _dragRotPool[_poolIdx].copy(g.quaternion);
              _dragBasePositions.set(idx, _dragPosPool[_poolIdx]);
              _dragBaseRotations.set(idx, _dragRotPool[_poolIdx]);
              _poolIdx++;
            }
          });
          // mappingDir encodes camera/face correction only (not drag direction).
          // dir from mapSwipe flips sign with the drag direction, so multiplying
          // it by the drag displacement would make both directions snap the same way.
          // Normalise it out: mappingDir = dir * sign(initial_drag_in_dominant_axis).
          const isDomHoriz = Math.abs(dx) >= Math.abs(dy);
          const mappingDir = isDomHoriz ? m.dir * Math.sign(dx) : m.dir * Math.sign(-dy);
          liveDragRef.current = {
            axis: m.axis, sliceIndex, sliceIndices, basePositions: _dragBasePositions, baseRotations: _dragBaseRotations,
            startDx: dx, startDy: dy, dir: m.dir, mappingDir
          };
          sliceIndicesRef.current = sliceIndices;
          // Belt-and-suspenders: also disable here in case the ref was stale at pointerdown.
          controlsEnabledRef.current = false;
          if (controlsRef.current) controlsRef.current.enabled = false;
        }
      }

      // Update angle during live drag
      if (liveDragRef.current) {
        const ld = liveDragRef.current;
        // Use mappingDir (camera/face correction only) so that opposite drag
        // directions produce opposite angles rather than the same sign.
        const dragDist = Math.abs(dx) > Math.abs(dy)
          ? (dx - ld.startDx) * ld.mappingDir
          : (ld.startDy - dy) * ld.mappingDir;  // Flip Y since screen Y is inverted
        ld.angle = (dragDist / PIXELS_PER_90DEG) * (Math.PI / 2);
      }
    };

    const up = e => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (longPressTriggeredRef.current) {
        longPressTriggeredRef.current = false;
        dragStartRef.current = null;
        setDragStart(null);
        controlsEnabledRef.current = true; if (controlsRef.current) controlsRef.current.enabled = true;
        return;
      }

      const ds = dragStartRef.current;
      if (!ds) return;

      if (jumpRescueActive() && !liveDragRef.current) {
        dragStartRef.current = null;
        setDragStart(null);
        controlsEnabledRef.current = true;
        if (controlsRef.current) controlsRef.current.enabled = true;
        return;
      }

      // Handle live drag release
      if (liveDragRef.current) {
        const ld = liveDragRef.current;
        const currentAngle = ld.angle || 0;
        const quarterTurn = Math.PI / 2;

        // Calculate how many quarter turns to snap to (round to nearest)
        const quarterTurns = Math.round(currentAngle / quarterTurn);
        // A lock that began mid-drag (the relapse lesson, a win) snaps the layer
        // back: onMove would refuse the turn after the meshes were already written.
        const shouldComplete = quarterTurns !== 0 && !flipTurnsLocked(useGameStore.getState());

        if (shouldComplete) {
          const savedPos = ds.pos;
          const savedAxis = ld.axis;
          const numTurns = Math.abs(quarterTurns);
          const gameDir = quarterTurns > 0 ? 1 : -1;
          const targetAngle = quarterTurns * quarterTurn;

          // Single-turn: signal the animState useEffect to skip its own GSAP anim,
          // Single-turn: signal the animState useEffect to skip its own GSAP anim,
          // since we are handling the visual here and will call onMove on complete.
          if (numTurns === 1) skipNextAnimRef.current = true;

          // GSAP animates ld.angle only — useFrame remains the single cubie writer,
          // so there is no conflict between two systems touching g.position/quaternion.
          // Duration is proportional to the remaining angle, not the total turn count.
          const remaining = Math.abs(targetAngle - currentAngle);
          const snapDuration = Math.max(0.06, (remaining / quarterTurn) * 0.15);
          gsapAnimRef.current = gsap.to(ld, {
            paused: jumpRescueActive(),
            angle: targetAngle,
            duration: snapDuration,
            ease: 'power3.out',
            onComplete: () => {
              gsapAnimRef.current = null;

              // Write final rotated positions imperatively to Three.js objects NOW,
              // before clearing liveDragRef. This ensures there is zero gap frames
              // between "liveDragRef cleared" and "useLayoutEffect commits new cubies".
              // useFrame at priority -1 will no longer touch these cubies (liveDragRef
              // is about to be null), and useLayoutEffect will overwrite with the same
              // correct grid positions once the new cubies land.
              const ld = liveDragRef.current;
              if (ld) {
                const worldAxis =
                  ld.axis === 'col' ? _axisCol :
                    ld.axis === 'row' ? _axisRow :
                      _axisDepth;
                ld.sliceIndices.forEach(idx => {
                  const g = cubieRefs.current[idx];
                  if (g && ld.basePositions.has(idx)) {
                    const basePos = ld.basePositions.get(idx);
                    const baseRot = ld.baseRotations.get(idx);
                    g.position.copy(basePos).applyAxisAngle(worldAxis, ld.angle);
                    g.quaternion.copy(baseRot);
                    _rotQuat.setFromAxisAngle(worldAxis, ld.angle);
                    g.quaternion.premultiply(_rotQuat);
                  }
                });
              }

              liveDragRef.current = null;
              sliceIndicesRef.current = null;
              resetLiveRotation();
              // trigger onMove (which now always sets animState for 1 turn).
              onMoveRef.current(savedAxis, gameDir, savedPos, numTurns);
            }
          });
        } else {
          // Snap back to zero — proportional duration so a tiny overswing snaps back fast.
          const snapBackDuration = Math.max(0.06, (Math.abs(currentAngle) / quarterTurn) * 0.15);
          gsapAnimRef.current = gsap.to(ld, {
            paused: jumpRescueActive(),
            angle: 0,
            duration: snapBackDuration,
            ease: 'power3.out',
            onComplete: () => {
              gsapAnimRef.current = null;
              liveDragRef.current = null;
              sliceIndicesRef.current = null;
              resetLiveRotation();
            }
          });
        }
        dragStartRef.current = null;
        setDragStart(null);
        controlsEnabledRef.current = true; if (controlsRef.current) controlsRef.current.enabled = true;
        return;
      }

      // Handle tap
      const { clientX, clientY } = getClientCoords(e);
      const dx = clientX - ds.screenX, dy = clientY - ds.screenY;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        const pickStore = useGameStore.getState();
        if (pickStore.chaosIgnitionPicking) {
          // Choosing chaos's first strike: the tap aims it, whatever Flip is set
          // to. Tapping another tile moves the aim; nothing flips until GO.
          const { x, y, z } = ds.pos;
          // This listener is installed once, before the wizard changes size.
          // Grid IDs must use the same live board as the tap and target marker.
          const tile = ignitionTileAt(pickStore.cubies, pickStore.size, x, y, z, dirFromNormal(ds.n));
          if (tile) {
            pickStore.setChaosIgnition(tile);
            feel('chaosZap', { combo: 3, priority: 1 });
          }
        } else if (flipModeRef.current) {
          const { x, y, z } = ds.pos;
          const dirKey = dirFromNormal(ds.n);
          const store = useGameStore.getState();

          // Disparity chaos mode: tapping a flipped tile wave-heals outward.
          // Wave 0 = tapped tile (fires immediately), wave N = tiles N steps away
          // on the same face. Each wave heals + pops its cubies outward.
          if (store.chaosLevel > 0) {
            if (store.disparityWinner) return;
            const size = store.size;
            const healRoundId = store.disparityRoundId;
            const healExperience = store.chaosExperience;
            const liveCubs = store.cubies;
            const flipCap = selectEffectiveFlipCap(store);
            const tapped = liveCubs[x]?.[y]?.[z]?.stickers[dirKey];
            if (isHealable(tapped, flipCap)) {
              // Build manifold map once from the snapshot so antipodal lookups are fast.
              const manifoldMap = buildManifoldGridMap(liveCubs, size);
              // BFS over the MANIFOLD neighbourhood (not just the tapped face) so the
              // heal follows damage across seams onto adjacent sides — chaos chains
              // spread cross-face, so a face-only heal left orphaned damage on the
              // neighbouring faces it had jumped to. Dead tiles neither heal nor
              // conduct the wave: see collectHealWave.
              const waves = collectHealWave(liveCubs, size, { x, y, z, dirKey }, flipCap);
              waves.forEach((tiles, waveIdx) => {
                const fire = () => {
                  const now = performance.now();
                  const live = useGameStore.getState();
                  if (live.chaosLevel <= 0 || live.size !== size || live.disparityWinner || live.disparityRoundId !== healRoundId || live.chaosExperience?.startedAt !== healExperience?.startedAt) return;
                  const cap = selectEffectiveFlipCap(live);
                  let updated = live.cubies;
                  const pops = {};
                  let healed = 0;
                  const healedIds = [];
                  for (const t of tiles) {
                    // Re-check against the CURRENT cube, not the tap-time snapshot:
                    // later waves fire up to a second after the tap, and a tile the
                    // chaos worker capped in the meantime is a tombstone now. Healing
                    // it here would resurrect it on the render thread only, leaving a
                    // healthy-looking tile the simulation had already buried.
                    // healTilePair applies the same guard to the antipodal partner.
                    const step = healTilePair(updated, size, manifoldMap, t, cap);
                    if (!step.healed.length) continue;
                    updated = step.cubies;
                    // The cubie-pop is the only feedback: the tile simply springs
                    // back to its true color. No white particle burst / seal overlay
                    // here; that read as a white tile slapped over the sticker and
                    // broke immersion.
                    for (const h of step.healed) {
                      const sticker = updated[h.x][h.y][h.z].stickers[h.dirKey];
                      healedIds.push(getManifoldGridId(sticker, size));
                      pops[`${h.x},${h.y},${h.z}`] = { startMs: now, durationMs: 500 };
                    }
                    healed++;
                  }
                  if (healed === 0) return;
                  useGameStore.setState((s) => ({
                    cubies: updated,
                    cubiePops: { ...pruneExpiredFx(s.cubiePops, now), ...pops },
                    disparityParityScore: s.disparityParityScore + healed * EARN_DISPARITY_TILE_RESTORE,
                    chaosExperience: recordChaosHealing(s.chaosExperience, healedIds, healed * EARN_DISPARITY_TILE_RESTORE),
                  }));
                  // The chaos worker simulates on its own private copy of the cube.
                  // Push this edit to it, or it keeps spreading damage the player
                  // just paid to clear and its death ledger drifts away from the
                  // board the player is looking at.
                  useGameStore.getState().requestChaosResync();
                };
                if (waveIdx === 0) fire(); else setTimeout(fire, waveIdx * 130);
              });
              return;
            }
          }

          onTapFlipRef.current(ds.pos, dirKey);
        } else if (onSelectTileRef.current) {
          onSelectTileRef.current(ds.pos, dirFromNormal(ds.n));
        }
      }

      dragStartRef.current = null;
      setDragStart(null);
      controlsEnabledRef.current = true; if (controlsRef.current) controlsRef.current.enabled = true;
    };

    // Use pointer events only - they handle mouse, touch, and pen uniformly
    // Adding both pointer and touch events causes double-firing on touch devices
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []); // Run once - use refs for all state

  // PuzzleOrbitControls unmounts while chase mode owns the camera. Pointer
  // cleanup must never be able to reactivate a dormant orbit controller.

  // Programmatic camera orbit for mobile view-rotation buttons.
  // Rotates the camera position 45° around the world Y axis so the user can
  // inspect all sides of the cube without needing empty canvas space to drag.
  const prevCameraOrbitRequestRef = useRef(cameraOrbitRequest);
  useEffect(() => {
    if (cameraOrbitRequest === prevCameraOrbitRequestRef.current) return;
    prevCameraOrbitRequestRef.current = cameraOrbitRequest;
    if (!cameraOrbitDir || wormHealerMode) return;
    const angle = cameraOrbitDir === 'cw' ? -Math.PI / 4 : Math.PI / 4;
    camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    camera.lookAt(0, 0, 0);
    if (controlsRef.current) controlsRef.current.update();
  }, [cameraOrbitRequest, cameraOrbitDir, wormHealerMode, camera]);

  // Store refs for values accessed in useFrame to avoid stale closures
  const onAnimCompleteRef = useRef(onAnimComplete);
  onAnimCompleteRef.current = onAnimComplete;
  const explosionFactorRef = useRef(explosionFactor);
  explosionFactorRef.current = currentExplosion(useGameStore.getState());
  const appliedExpansionRef = useRef(explosionFactorRef.current);
  // Simulation advances at -0.5. Move the lattice immediately afterwards,
  // before raised pieces (-0.4), pads (-0.35), camera (-0.25) and stickers (0).
  useFrame(() => {
    const state = useGameStore.getState();
    const amount = currentExplosion(state);
    // A continuous box cannot back separated pieces. Swap it for the ordinary
    // body instances on the same frame that the live lattice starts opening,
    // and restore it only when closing has completely finished.
    if (megaChassisGroupRef.current) megaChassisGroupRef.current.visible = amount === 0;
    if (!state.wormHealerMode) return;
    rescaleExpandedCubies(cubieRefs.current, size, appliedExpansionRef.current, amount);
    appliedExpansionRef.current = explosionFactorRef.current = amount;
  }, -0.45);
  // Every cubie's lift, kick and pop offsets in one callback over the moving ones
  // (cubieTicks.js). WORM: after live expansion, before tunnel anchors (-0.4) and
  // pad stalks (-0.35); elsewhere where each cubie's own callback ran.
  const cubieTicks = useMemo(() => createCubieTicks(), []);
  useFrame((_state, delta) => cubieTicks.run(delta), wormHealerMode ? -0.41 : -0.75);

  // The warmed copies hold their programs for the cube's life (a disposed material
  // releases its program); freed with the cube.
  const cubeEffectWarmup = useRef(null);
  useEffect(() => () => {
    const w = cubeEffectWarmup.current;
    if (!w) return;
    w.materials.forEach(m => m.dispose());
    w.geometry.dispose();
  }, []);

  // Pre-compile default tile style shaders on mount to prevent first-use stalls.
  // warmUpDefaultStyles calls renderer.compile() which triggers GLSL compilation
  // before any user interaction, eliminating the ~200 ms hitch on first style pick.
  useEffect(() => {
    const state = useGameStore.getState();
    // Worm uses the same instanced portal face as Flip Cube, including Remix.
    // Warm it before the constrained-style early return to avoid a first-flip hitch.
    warmFlipPortal(gl, camera, scene);
    // Outside WORM (which warms its own), a flip mounts the tile's spin-reveal,
    // eyelid and crack overlays under the exterior portal bore: warm those patched
    // programs now and keep the copies alive, or the first flip links them in its
    // frame (Flip Cube levels showed the spin-reveal linking on the first flip).
    if (!state.wormHealerMode) {
      const geometry = new THREE.PlaneGeometry(0.1, 0.1);
      const warm = new THREE.Scene();
      const materials = createStickerPortalWarmupMaterials().map(m => { const bored = exteriorPortalWarmupMaterial(m); m.dispose(); return bored; });
      materials.forEach(material => warm.add(new THREE.Mesh(geometry, material)));
      try { gl.compile(warm, camera, scene); } catch { /* a lost context compiles nothing */ }
      warm.clear();
      cubeEffectWarmup.current = { geometry, materials };
    }
    // Constrained Remix and Numbers tiles use solid surfaces, including backs.
    // Compiling unused decorative shaders here defeats their startup fallback.
    if (state.wormHealerMode && (state.randomMode || state.visualMode === 'sudokube')
      && (isTouchDevice || state.perfReducedFX)) return;
    const fc = resolveColors(settings, settings?.biomeMode?.faceAssignment);
    const colors = fc ? Object.values(fc) : [];
    if (colors.length === 0) return;
    // Also warm the per-face styles currently equipped so the first flip of
    // each face never pays a material-creation/compile stall mid-game.
    const equippedStyles = Object.values(settings?.manifoldStyles ?? {});
    warmUpDefaultStyles(gl, camera, colors, equippedStyles);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- intentional one-shot on mount

  // Camera auto-zoom: push camera out while explosion animates so the cube stays in view.
  // Once ef settles (animation complete) we stop overriding the camera so the user
  // can freely scroll/pinch to zoom. The auto-push also runs in reverse during collapse
  // so the camera smoothly returns to the pre-explosion distance.
  const preExplodeDist = useRef(0);
  const wasExploding = useRef(false);
  const prevEfRef2 = useRef(0);
  const reframeTime = useRef(0);
  useLayoutEffect(() => {
    // Each lesson gets its own camera framing. A still-settling pad from the
    // previous lesson must not restore its old close-up over CameraManager.
    preExplodeDist.current = 0;
    wasExploding.current = false;
    prevEfRef2.current = 0;
    reframeTime.current = 0;
  }, [demoStep]);

  // Spin-energy tracking for reactive tile styles (orbChamber): derive the
  // rotation's angular speed from liveRotation.angle frame-to-frame, feed it to
  // the shared `spin` uniform with a fast attack / slow decay so the tiles keep
  // jostling briefly after the turn settles.
  const spinEnergyRef = useRef(0);
  const prevRotAngleRef = useRef(0);
  const wasRotActiveRef = useRef(false);
  const prevSpinTxnRef = useRef(-1);
  const prevSpinTimeRef = useRef(0);
  const latchedSpinAxisRef = useRef(0);
  const latchedSpinSliceRef = useRef(0);

  // Per-piece dice-roll state: indexed by original home cell, bumped for all
  // turning pieces. A piece keeps its count through the grid remap at commit.
  // Rebuilt when the cube size changes.
  const cellRollTexRef = useRef(null);
  const cellRollDataRef = useRef(null);
  useEffect(() => {
    const w = size * size, h = size;
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 255; // opaque
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    cellRollDataRef.current = data;
    cellRollTexRef.current = tex;
    setDiceCellState(tex, size, (size - 1) / 2);
    return () => tex.dispose();
  }, [size]);


  useFrame((_state, delta) => {
    const ef = Math.max(explosionFactorRef.current, wormHealerMode ? 0 : raisedCubieExtent());
    const isExploding = ef > 0;

    // Capture camera distance the frame explosion starts
    if (isExploding && !wasExploding.current && preExplodeDist.current === 0) {
      preExplodeDist.current = camera.position.length();
    }
    wasExploding.current = isExploding;

    // Reframe during expansion and briefly finish the interpolation afterward.
    // This also handles reduced motion, where expansion changes in a single frame.
    const efAnimating = Math.abs(ef - prevEfRef2.current) > 0.001;
    prevEfRef2.current = ef;

    if (efAnimating) reframeTime.current = 0.4;
    if (!wormHealerMode && preExplodeDist.current > 0 && reframeTime.current > 0) {
      reframeTime.current = Math.max(0, reframeTime.current - Math.min(delta, 0.05));
      const explosionMultiplier = cubeExpansionMultiplier(size);
      const zoomFactor = 1 + ef * explosionMultiplier * 0.55;
      const targetDist = preExplodeDist.current * zoomFactor;
      const currentDist = camera.position.length();

      if (Math.abs(currentDist - targetDist) > 0.05) {
        camera.position.setLength(currentDist + (targetDist - currentDist) * (1 - Math.exp(-12 * Math.min(delta, 0.05))));
      }

      if (reframeTime.current === 0) camera.position.setLength(targetDist);

      // Done collapsing — clear saved distance so we stop nudging the camera
      if (ef === 0 && (reframeTime.current === 0 || Math.abs(currentDist - preExplodeDist.current) < 0.1)) {
        camera.position.setLength(preExplodeDist.current);
        preExplodeDist.current = 0;
      }
    }
  }); // Default priority 0: drei's TrackballControls runs at -1, so we naturally run after it

  // Track the previous animation progress for incremental rotation
  const prevProgressRef = useRef(0);

  // Start the render-clock opening or the ordinary GSAP turn.
  useEffect(() => {
    initializedMoveRef.current = null;
    openingTurnRef.current = null;
    pendingTurnCompleteRef.current = null;
    renderedFinalTurnRef.current = null;
    if (useGameStore.getState().animState !== animState) return;
    if (!animState) {
      // Reset progress refs when animation ends
      animProgressRef.current.value = 0;
      prevProgressRef.current = 0;
      return;
    }

    // Skip animation if this came from a drag commit (visual already at target)
    if (skipNextAnimRef.current) {
      skipNextAnimRef.current = false;
      // Reset progress refs so the -1 useFrame doesn't apply a stale delta
      animProgressRef.current.value = 0;
      prevProgressRef.current = 0;

      // Immediately complete without animation - handleAnimComplete clears animState
      vibrate(14);
      onAnimCompleteRef.current();
      return;
    }

    // Kill any existing animation
    if (gsapAnimRef.current) {
      gsapAnimRef.current.kill();
      gsapAnimRef.current = null;
    }

    // Reset progress for new animation
    animProgressRef.current.value = 0;
    prevProgressRef.current = 0;

    initializedMoveRef.current = animState;

    // Use GSAP to animate the progress value with snappy easing
    // Shuffle moves use faster, crisper animations
    const isShuffle = !!animState?.isShuffle;
    const isWormScramble = !!animState?.wormScramble;
    const isFast = isShuffle;
    // Worm-mode hazard rotations (the auto inverse-turns that grind through the worm)
    // run far slower than a normal turn so the planes menacingly creep through instead
    // of snapping — the slow execution itself is the "looming danger" payoff after the
    // warning beam counts down. Only the live hazard turns qualify (not the fast
    // opening scramble, not normal solving).
    const isWormHazard = !isFast && !isWormScramble && useGameStore.getState().wormHealerMode;
    const baseDuration = isFast ? 0.12 : 0.35;
    const complete = () => {
      if (useGameStore.getState().animState !== animState) return;
      gsapAnimRef.current = null;
      sliceIndicesRef.current = null;
      const layers = animState.sliceIndices?.length ? animState.sliceIndices : [animState.sliceIndex];
      const dirs = animState.sliceDirs?.length ? animState.sliceDirs : layers.map(() => animState.dir);
      const finalAngle = Math.PI / 2 * (animState.numTurns ?? 1);
      setLiveRotation(animState.axis, layers, dirs.map(d => d * finalAngle), animState.sliceIndex, animState.dir * finalAngle);
      resetLiveRotation();
      // A scramble turns silently under the hand (see cubeShuffleTurn); only a
      // player's own turn ticks the motor.
      if (!isFast) vibrate(14);
      onAnimCompleteRef.current();
    };
    if (isShuffle && isWormScramble) {
      openingTurnRef.current = createOpeningTurn(size, complete);
      return () => { openingTurnRef.current = null; };
    }
    gsapAnimRef.current = gsap.to(animProgressRef.current, {
      value: 1,
      paused: jumpRescueActive(),
      duration: animState.teachSlow ? 0.8 : isWormHazard ? baseDuration * 4.0 : baseDuration,
      ease: isFast ? "power2.out" : "power2.inOut",
      // The render loop must display the exact final pose before the logical
      // grid moves; GSAP can finish between two WebGL frames.
      onComplete: () => { pendingTurnCompleteRef.current = complete; }
    });

    return () => {
      if (gsapAnimRef.current) {
        gsapAnimRef.current.kill();
        gsapAnimRef.current = null;
      }
    };
  }, [animState, size]);

  // Complete only after a frame has displayed the final pose. The store changes
  // synchronously here, but React's replacement sticker materials do not. Keep
  // the displayed layer at its final angle until the layout effect below commits
  // BOTH the incoming stickers and their grid transforms before the next draw.
  useFrame(() => {
    if (pendingTurnCompleteRef.current &&
        renderedFinalTurnRef.current === initializedMoveRef.current &&
        useGameStore.getState().animState === initializedMoveRef.current && !jumpRescueActive()) {
      const complete = pendingTurnCompleteRef.current;
      pendingTurnCompleteRef.current = null;
      renderedFinalTurnRef.current = null;
      complete();
    }
    const opening = openingTurnRef.current;
    if (opening && opening.elapsed >= opening.duration && !jumpRescueActive() &&
        useGameStore.getState().animState === initializedMoveRef.current) {
      // The previous frame displayed the exact 90° pose.
      openingTurnRef.current = null;
      opening.complete();
    }
  }, -2);

  // useFrame applies live drag rotation and GSAP-driven animations.
  // Priority -1: runs before all priority-0 subscribers (StickerPlane animations
  // and StickerInstanceProvider matrix sampling) so that cubieRef positions and
  // quaternions are fully updated before StickerInstances reads matrixWorld.
  useFrame((state, delta) => {
    // Update shared time uniform for animated tile styles
    updateSharedTime(state.clock.elapsedTime);
    // Pre-compute tremor surge once so all StickerPlane instances read a shared
    // value instead of each independently running 3×sin + pow + max per frame.
    updateSharedTremor(state.clock.elapsedTime);

    // Derive spin energy from the rotation in progress (reads liveRotation as
    // filled by the previous frame — one-frame lag is imperceptible). Angular
    // speed is normalized so a brisk quarter-turn saturates the effect; energy
    // attacks instantly and decays smoothly so orbChamber balls keep bouncing
    // for a moment after the layer settles.
    {
      const now = state.clock.elapsedTime;
      const dt = Math.max(1e-3, now - prevSpinTimeRef.current);
      prevSpinTimeRef.current = now;
      const rotActive = liveRotation.active;
      let angSpeed = 0;
      const newTurn = rotActive && liveRotation.txnId !== prevSpinTxnRef.current;
      if (rotActive && wasRotActiveRef.current && !newTurn) {
        angSpeed = Math.abs(liveRotation.angle - prevRotAngleRef.current) / dt;
      }
      prevRotAngleRef.current = rotActive ? liveRotation.angle : 0;
      // Every turning plane rolls its physical pieces once per transaction,
      // even when consecutive turns have no idle render frame between them.
      if (newTurn && cellRollDataRef.current) {
        bumpTileRolls(cellRollDataRef.current, useGameStore.getState().cubies, size,
          liveRotation.axis, liveRotation.sliceIndices);
        cellRollTexRef.current.needsUpdate = true;
      }
      if (rotActive) prevSpinTxnRef.current = liveRotation.txnId;
      wasRotActiveRef.current = rotActive;
      // ~6 rad/s (a fast quarter-turn) → full energy.
      const target = rotActive ? Math.min(1, angSpeed / 6) : 0;
      const e = spinEnergyRef.current;
      spinEnergyRef.current = e < target ? target : e * Math.exp(-3.08 * dt);

      // Latch which slice is turning (world coord along its axis) while active,
      // and hold it through the energy decay so the just-moved tiles keep
      // jostling. Cubie centers sit at (index - k) * expansionFactor; the slice's
      // axis coordinate is invariant under its own rotation, so this identifies
      // exactly the tiles that moved.
      if (rotActive) {
        latchedSpinAxisRef.current =
          liveRotation.axis === 'row' ? 1 : liveRotation.axis === 'depth' ? 2 : 0;
        const kCenter = (size - 1) / 2;
        const exp = cubeExpansionScale(size, explosionFactorRef.current);
        latchedSpinSliceRef.current = (liveRotation.sliceIndex - kCenter) * exp;
      }
      updateSharedSpin(spinEnergyRef.current, latchedSpinAxisRef.current, latchedSpinSliceRef.current);
      updateDiceRoll(dt, spinEnergyRef.current);
      // Eye tiles watch the worm's head while one is on the cube (WormBody
      // publishes it every frame; resets, deaths and unmount clear it).
      const seg = wormSegments.positions;
      updateSharedGaze(seg[0], seg[1], seg[2], wormSegments.count > 0);
    }


    // Apply live drag rotation - instant, follows finger
    if (liveDragRef.current && liveDragRef.current.basePositions) {
      const ld = liveDragRef.current;
      const worldAxis = ld.axis === 'col' ? _axisCol : ld.axis === 'row' ? _axisRow : _axisDepth;
      const angle = ld.angle || 0;

      ld.sliceIndices.forEach(idx => {
        const g = cubieRefs.current[idx];
        if (g && ld.basePositions.has(idx)) {
          const basePos = ld.basePositions.get(idx);
          const baseRot = ld.baseRotations.get(idx);
          // Apply rotation from base position (not incremental)
          g.position.copy(basePos).applyAxisAngle(worldAxis, angle);
          g.quaternion.copy(baseRot);
          _rotQuat.setFromAxisAngle(worldAxis, angle);
          g.quaternion.premultiply(_rotQuat);
        }
      });
      // A drag turns exactly one plane, so the layer list is that one plane.
      _liveLayers.length = 1; _liveAngles.length = 1;
      _liveLayers[0] = ld.sliceIndex; _liveAngles[0] = angle;
      setLiveRotation(ld.axis, _liveLayers, _liveAngles, ld.sliceIndex, angle);
      return; // Skip animState processing during live drag
    }

    // Handle GSAP snap animation (completing rotation after release)
    if (!syncRotationFrame(useGameStore.getState().animState, initializedMoveRef.current)) return;

    const opening = openingTurnRef.current;
    if (opening) {
      if (jumpRescueActive()) return;
      animProgressRef.current.value = advanceOpeningTurn(opening, delta);
    }

    const { axis, dir, sliceIndex } = animState;
    const worldAxis = axis === 'col' ? _axisCol : axis === 'row' ? _axisRow : _axisDepth;

    // On animation start, pre-compute each in-slice ref index → its plane direction.
    // The slice/direction lists are only needed here, so they are built inside the
    // guard rather than allocated afresh on every frame of the tween.
    if (!sliceIndicesRef.current) {
      const animatedSlices = animState.sliceIndices?.length ? animState.sliceIndices : [sliceIndex];
      // Per-plane directions (parallel to animatedSlices). A worm hazard turn spins two
      // non-adjacent planes in OPPOSITE directions, so each cubie must rotate by its own
      // plane's direction rather than a single shared `dir`.
      const animatedDirs = animState.sliceDirs?.length ? animState.sliceDirs : animatedSlices.map(() => dir);
      const indices = new Set();
      const dirByIdx = new Map();
      // Walk only the cells of the turning planes (planes × size²) instead of the
      // whole cube (size³) — 450 cells rather than 3,375 on a 15×15 board.
      for (let li = 0; li < animatedSlices.length; li++) {
        const coord = animatedSlices[li];
        if (coord < 0 || coord >= size) continue;
        const ldir = animatedDirs[li];
        for (let a = 0; a < size; a++) {
          for (let b = 0; b < size; b++) {
            // idx = x*size² + y*size + z, matching the cubieRefs layout.
            const idx = axis === 'col' ? coord * size * size + a * size + b
              : axis === 'row' ? a * size * size + coord * size + b
                : a * size * size + b * size + coord;
            // First plane listed wins, matching the old indexOf() lookup if a
            // sequence ever repeats a slice index.
            if (indices.has(idx)) continue;
            indices.add(idx);
            dirByIdx.set(idx, ldir);
          }
        }
      }
      sliceIndicesRef.current = indices;
      sliceDirByIdxRef.current = dirByIdx;
    }

    // Calculate incremental rotation from GSAP progress
    const currentProgress = animProgressRef.current.value;
    const animTurns = animState.numTurns ?? 1;
    const quarterTurns = (Math.PI / 2) * animTurns;
    const baseAngle = currentProgress * quarterTurns; // unsigned; each plane applies its own sign
    // Publish EVERY turning plane with its own signed angle. A hazard turn spins two
    // planes opposite ways, and a consumer handed only the anchor cannot see the
    // second one at all — the worm, its body samples and the orbs on that plane sit
    // still through the tween and jump at commit.
    const animLayers = animState.sliceIndices?.length ? animState.sliceIndices : [sliceIndex];
    const animDirs = animState.sliceDirs?.length ? animState.sliceDirs : animLayers.map(() => dir);
    _liveLayers.length = animLayers.length;
    _liveAngles.length = animLayers.length;
    for (let li = 0; li < animLayers.length; li++) {
      _liveLayers[li] = animLayers[li];
      _liveAngles[li] = baseAngle * (animDirs[li] ?? dir);
    }
    setLiveRotation(axis, _liveLayers, _liveAngles, sliceIndex, baseAngle * dir);
    // Mega: spin each band chassis with its own plane so it backs the rotating tiles
    // (in the right direction) instead of the static full box occluding them.
    const mc = megaChassisRef.current;
    if (mc && !mc.rest && mc.bands) {
      for (let bi = 0; bi < mc.bands.length; bi++) {
        const bg = megaBandRefs.current[bi];
        if (bg) bg.quaternion.setFromAxisAngle(worldAxis, baseAngle * mc.bands[bi].dir);
      }
    }
    const deltaProgress = currentProgress - prevProgressRef.current;
    prevProgressRef.current = currentProgress;

    const dRot = deltaProgress * quarterTurns;

    // Apply rotation only to cubies in the slice, each by its own plane direction.
    const sliceSet = sliceIndicesRef.current;
    const dirByIdx = sliceDirByIdxRef.current;
    if (sliceSet && dRot !== 0) {
      sliceSet.forEach(idx => {
        const g = cubieRefs.current[idx];
        if (!g) return;
        const sdir = dirByIdx?.get(idx) ?? dir;
        g.position.applyAxisAngle(worldAxis, dRot * sdir);
        g.rotateOnWorldAxis(worldAxis, dRot * sdir);
      });
    }
    if (currentProgress >= 1) renderedFinalTurnRef.current = initializedMoveRef.current;
  }, -1);

  // Stable ref callbacks so that passing ref={fn} doesn't defeat React.memo on Cubie.
  // We create one callback per index, memoized by size.
  const maxCubies = size * size * size;
  const cubieRefCallbacks = useMemo(() => {
    return Array.from({ length: maxCubies }, (_, idx) => (el) => {
      cubieRefs.current[idx] = el;
    });
  }, [maxCubies]);

  const k = (size - 1) / 2;

  // Cache position arrays so they're stable references across cubies updates.
  // Always use regular grid-centered positions: mirror mode only changes box
  // *dimensions* (handled per-cubie in Cubie.jsx), not the lattice positions.
  // This keeps the animation applyAxisAngle math correct — a 90° turn of
  // [x-k, y-k, z-k] always lands exactly on another valid lattice slot.
  const positionCache = useMemo(() => {
    const cache = [];
    for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) for (let z = 0; z < size; z++) {
      cache.push([x - k, y - k, z - k]);
    }
    return cache;
  }, [size, k]);

  const items = useMemo(() => {
    // Guard against size/cubies mismatch during size transitions
    if (cubies.length !== size) return [];
    const arr = []; let i = 0;
    for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) for (let z = 0; z < size; z++) {
      arr.push({ key: i, pos: positionCache[i], cubie: cubies[x][y][z] });
      i++;
    }
    return arr;
  }, [cubies, size, positionCache]);

  // StickerPlane commits its materials, artwork orientation and instance colors
  // in this same React commit. Reset transforms here, never from a frame that
  // merely sees the newer store epoch: that frame still renders the old stickers
  // and would visibly undo the turn for one draw. An epoch change also handles
  // queued turns whose idle state was batched away before React could render it.
  useLayoutEffect(() => {
    const epochChanged = rotationEpoch !== prevRotationEpochRef.current;
    prevRotationEpochRef.current = rotationEpoch;
    if (!animState || epochChanged) {
      sliceIndicesRef.current = null;
      sliceDirByIdxRef.current = null;
      // Reduce explosion distance by 15% for larger cubes (4x4, 5x5)
      const amount = currentExplosion(useGameStore.getState());
      appliedExpansionRef.current = amount;
      const expansionFactor = cubeExpansionScale(size, amount);
      items.forEach((it, idx) => {
        const g = cubieRefs.current[idx];
        if (g) {
          g.position.set(
            it.pos[0] * expansionFactor,
            it.pos[1] * expansionFactor,
            it.pos[2] * expansionFactor
          );
          g.rotation.set(0, 0, 0);
        }
      });
    }
  }, [animState, rotationEpoch, items, explosionFactor, size, wormHealerMode]);

  // ── Mega Mode chassis geometry (megaChassis.js) ───────────────────────────
  // One dark box backs the sticker grid at rest; a turn carves it into static
  // slabs and a band box per plane that spins with its slice (megaBandRefs).
  const megaChassis = useMemo(() => megaChassisLayout(size, animState), [size, animState]);
  // Mirror into a ref so the priority -1 useFrame can read per-band directions.
  megaChassisRef.current = megaChassis;
  // One chassis material per look, shared by the resting box and a turn's slabs
  // and bands, for the cube's life. They were created per mount, so every turn
  // and every view-power swap and restore rebuilt them, and a look whose program
  // nothing else held was released and relinked mid-run.
  const megaMaterials = useMemo(() => new Map(), []);
  useEffect(() => () => megaMaterials.forEach(material => material.dispose()), [megaMaterials]);
  const megaMaterial = megaChassis ? megaViewMaterial(megaMaterials, powerView) : null;

  return (
    <StickerInstanceProvider exteriorPortals={exteriorPortals}>
      <StickerAnimationDriver />
      <group ref={cubeGroupRef} name="game-cube">
        <InspectionViews cubeRef={cubeGroupRef} exteriorRef={exteriorRef} manifoldMap={manifoldMap} />
        <WormholeNetwork
          manifoldMap={manifoldMap}
          cubieRefs={cubieRefs.current}
        />
        {/* VoidCore: the antipodal cube at the centre. It copies the live cubie
            meshes (slice turns included) and every tunnel docks on its tiles. */}
        <VoidCore cubieRefs={cubieRefs.current} />
        {/* Keep cubies mounted for stable anchors; hide the exterior only while the
            lens is inside. The ribbons and VoidCore remain visible throughout. */}
        <group ref={exteriorRef}>
          <group ref={megaChassisGroupRef} name="mega-chassis" visible={currentExplosion(useGameStore.getState()) === 0}>
          {megaChassis && megaChassis.rest && (
            /* Mega omits 1,178 individual rounded cubie bodies for performance,
               but still needs a continuous dark chassis beneath the sticker grid.
               One inset box restores the black seams, silhouette, and Rubik's-cube
               volume for a single draw call; this parent group hides it during
               tunnel transit just like the old per-cubie bodies. This is keyed
               to size—not the delayed Worm flag—so the Mobi intro and New Game
               wizard never build the expensive body shell first. */
            <mesh
              castShadow={false}
              receiveShadow={false}
              onPointerDown={onMegaChassisPointerDown}
              visible={powerView !== 'gap'}
              material={megaMaterial}
            >
              {/* The sticker face begins 0.51 units from its cubie centre and its
                  footprint can sink 0.03584 units at maximum spring overshoot. Keep
                  the chassis face at 0.46 so depressed tiles remain in front of
                  its depth buffer instead of vanishing at the start of a run. */}
              <boxGeometry args={[megaChassis.full, megaChassis.full, megaChassis.full]} />
              {/* Unlit + opaque is intentional: this is the Rubik's-cube plastic
                  visible in the grid channels, not another shaded face. Ambient
                  light and background bleed made the previous transparent standard
                  material read gray and erased the black cubie perimeter. */}
            </mesh>
          )}
          {megaChassis && !megaChassis.rest && (
            /* Rotation: static slabs fill the stationary regions between/around the
               turning planes, and each turning plane gets a band box that spins with
               it (megaBandRefs[i], in that plane's own direction). DoubleSide keeps
               every inner wall opaque black so the seams that open mid-turn read as
               cube interior, never a hole to the background. */
            <>
              {megaChassis.slabs.map((s, si) => (
                <mesh key={`slab-${si}`} visible={powerView !== 'gap'} castShadow={false} receiveShadow={false} position={s.pos}
                  material={megaMaterial}>
                  <boxGeometry args={s.args} />
                </mesh>
              ))}
              {megaChassis.bands.map((b, bi) => (
                <group key={`band-${bi}`} ref={(el) => { megaBandRefs.current[bi] = el; }} position={b.pos}>
                  <mesh visible={powerView !== 'gap'} castShadow={false} receiveShadow={false} material={megaMaterial}>
                    <boxGeometry args={b.args} />
                  </mesh>
                </group>
              ))}
            </>
          )}
          </group>
          {chaosIgnitionShown && <ChaosIgnitionMarker cubieRefs={cubieRefs.current} size={size} />}
          {/* Chaos lightning: bolts, wormhole surges and impacts, all aimed at
              live cubies so they follow pieces that rise, spring and turn. */}
          {!isBiomeMode && chaosLevel > 0 && (
            <ChaosStorm
              cubieRefs={cubieRefs.current}
              size={size}
              onCascadeComplete={onCascadeComplete}
            />
          )}
          {flipWaveOrigins && flipWaveOrigins.length > 0 && (
            <FlipPropagationWave
              origins={flipWaveOrigins}
              onComplete={onFlipWaveComplete}
            />
          )}
          {/* Every mode batches its plain bodies; only WORM's are portal-bored. */}
          <CubieBodyBatchProvider enabled materialFor={wormHealerMode ? exteriorPortals.materialFor : undefined}>
          <CubieTicksProvider value={cubieTicks}>
          <group>
            {items.map((it, idx) => {
              // Skip the center cubie on odd-sized cubes — the antipodal core (VoidCore) occupies that space
              const isCenterVoid = size % 2 !== 0 &&
                it.pos[0] === 0 && it.pos[1] === 0 && it.pos[2] === 0;
              if (isCenterVoid) return null;
              // Skip fully interior cubies — they are never visible from any camera angle.
              // pos is in centered coords; a cubie is interior when all axes are strictly
              // between -(size-1)/2 and +(size-1)/2 (i.e. it touches no face).
              const half = (size - 1) / 2;
              if (Math.abs(it.pos[0]) < half && Math.abs(it.pos[1]) < half && Math.abs(it.pos[2]) < half) return null;
              return (
                <Cubie
                  key={it.key}
                  ref={cubieRefCallbacks[idx]}
                  position={it.pos}
                  cubie={it.cubie}
                  size={size}
                  wormMode={wormHealerMode}
                  hideBody={false}
                  // Mega Mode's individual rounded bodies account for more than
                  // a thousand transparent draw calls and R3F geometry nodes. The
                  // stickers remain the complete surface; the chassis (and its
                  // spinning band box during a turn) supplies the black backing, so
                  // only a selectively raised cubie restores its own body. Keying this to size alone —
                  // rather than restoring bodies for the rotating slice every turn —
                  // stops ~170 RoundedBox mounts/unmounts per rotation, which was the
                  // main source of the mid-turn stutter.
                  // WORM keeps dormant body instances, toggled with the live
                  // expansion amount; other modes restore their ordinary meshes.
                  omitBody={size >= 15 && (wormHealerMode || explosionFactor === 0)}
                  onPointerDown={onPointerDown}
                />
              );
            })}
          </group>
          </CubieTicksProvider>
          </CubieBodyBatchProvider>
          <ActionPairPreview />
          {showCursor && cursor && (
            <CursorHighlight />
          )}
          {solveHighlights && solveHighlights.length > 0 && (
            <SolveHighlight
              highlights={solveHighlights}
            />
          )}
          {/* DragGuide removed - real-time cube rotation provides visual feedback */}
          <PuzzleOrbitControls
            chaseActive={wormHealerMode}
            controlsRef={controlsRef}
            noPan={true}
            noZoom={false}
            noRotate={false}
            minDistance={5}
            maxDistance={MAX_DISTANCE_BY_SIZE[size] || 28}
            enabled={!wormHealerMode && !animState && !dragStart && controlsEnabledRef.current && !wormTunnelActive}
            staticMoving={false}
            dynamicDampingFactor={isTouchDevice ? 0.15 : 0.08}
            rotateSpeed={isTouchDevice ? 0.8 : 1.2}
          />
          {/* Micro-kicks the camera along the flipped tile's normal on each flip. */}
          <CameraFlipKick controlsRef={controlsRef} enabled={!wormHealerMode} />
        </group>
      </group>
    </StickerInstanceProvider>
  );
});

export default CubeAssembly;

// Preserve the one-draw Mega chassis while letting temporary looks reach it.
function megaViewMaterial(cache, view) {
  const key = view ?? '';
  let material = cache.get(key);
  if (!material) {
    material = view ? new THREE.MeshStandardMaterial({ ...bodyMaterialProps(view), side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ color: '#000000', side: THREE.DoubleSide });
    cache.set(key, material);
  }
  return material;
}
