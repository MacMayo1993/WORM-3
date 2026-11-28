// src/3d/GameScene.jsx
/**
 * GameScene — all 3D content for the main game (lights, backgrounds, CubeAssembly, effects).
 * Lives permanently inside the single Canvas in App.jsx, rendered when showWelcome is false.
 * Reads most state directly from useGameStore to reduce prop drilling.
 */

import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import ErrorBoundary3D from './ErrorBoundary3D.jsx';
import { useFrame, useThree } from '@react-three/fiber';
import { FogExp2 } from 'three';
import SafeEnvironment from './SafeEnvironment.jsx';
import { CUBE_LIGHT_RIG, usesCubeLightRig, needsCubeReflections } from './cubeLighting.js';
import { aimStudioRig, releaseStudioRig, setStudioRigLights } from './studioRig.js';
const SceneEffects = React.lazy(() => import('./SceneEffects.jsx'));
import { useGameStore } from '../hooks/useGameStore.js';
import { useShallow } from 'zustand/react/shallow';
import { isMobile } from '../utils/device.js';
import { opaqueCubePasses, updateCubeShadowCadence } from './glassViewQuality.js';
import CubeAssembly from './CubeAssembly.jsx';
import BlackHoleEnvironment from './BlackHoleEnvironment.jsx';
import NebulaEnvironment from './NebulaEnvironment.jsx';
import { BACKGROUNDS, getBackgroundUrl, STORY_ENVIRONMENTS } from '../utils/backgrounds.js';
import TurnGuide from '../teach/TurnGuide.jsx';
import AntipodalPairHighlight, { PairHighlightWarmup } from './AntipodalPairHighlight.jsx';
import FlipCheckMarks from './FlipCheckMarks.jsx';
import { flipFreeplayActive } from '../game/flipRelapse.js';
import WormholeWarpFX from './WormholeWarpFX.jsx';
import { usesWormRideCamera } from '../worm/wormCameraMode.js';
import AntipodalPiP from './AntipodalPiP.jsx';
import InteractivePhotoBackground from './InteractivePhotoBackground.jsx';
import BackgroundAmbience from './BackgroundAmbience.jsx';
import TeachViewOffset from './TeachViewOffset.jsx';
import SceneReadySignal from './SceneReadySignal.jsx';
const ProjectiscopeBackground = React.lazy(() => import('../projectiscope/ProjectiscopeBackground.jsx'));

const HealerWormMode3DWrapper = React.lazy(() =>
  import('../worm/HealerWormMode.jsx').then((mod) => ({ default: mod.HealerWormMode3DWrapper }))
);

const PHOTO_PRESETS = new Set([
  'sunset', 'forest', 'city', 'dawn', 'night',
  'apartment', 'studio', 'park', 'warehouse', 'lobby',
]);

/**
 * Depth fog, owned imperatively.
 *
 * This was `{fogEnabled && <fogExp2 attach="fog" />}`, which attaches fine but
 * does not reliably clear `scene.fog` when the flag flips back to false. Nothing
 * caught it while only dark scenes were fogged, but the transition it breaks is
 * common: the menu runs fogged, so entering ANY photo-panorama game from the
 * menu kept the fog attached — and at density 0.028 the 100-unit sky sphere
 * renders essentially 100% fog colour, i.e. a black background where a panorama
 * should be. Setting scene.fog directly makes the off state real.
 */
function SceneFog({ enabled }) {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    scene.fog = enabled ? new FogExp2('#05050f', 0.028) : null;
    return () => { scene.fog = null; };
  }, [scene, enabled]);
  return null;
}



// The studio rig turns with the camera (studioRig.js): after the camera rigs
// (-0.25), before body/effects (0).
function CameraRelativeRig({ lights }) {
  useEffect(() => releaseStudioRig, []);
  useFrame(({ camera }) => {
    setStudioRigLights(lights[0].current, lights[1].current, lights[2].current);
    aimStudioRig(camera.quaternion);
  }, -0.24);
  return null;
}

/**
 * GameScene renders all in-game 3D content.
 *
 * Props (ephemeral callbacks + computed hook data that isn't raw store state):
 *   onMove, onTapFlip, onAnimComplete, onCascadeComplete,
 *   onSelectTile, onClearTileSelection, onFlipWaveComplete, onFaceRotationMode
 *   animState        — from useAnimation hook (also in store, but kept as prop per plan)
 *   manifoldMap      — computed in useCubeState
 *   teachModeActive  — from useTeachMode
 *   layerHighlight   — from teachMode.layerHighlight
 */
// Reduced FX and tunnel rides redraw the shadow map every fourth frame instead
// of every frame; the light still casts, so no program changes.
function ShadowCadence({ enabled = true, slow }) {
  const gl = useThree(s => s.gl);
  const frame = useRef(0);
  useEffect(() => () => { gl.shadowMap.autoUpdate = true; }, [gl]);
  useFrame(() => {
    updateCubeShadowCadence(gl.shadowMap, enabled, slow, frame.current++);
  });
  return null;
}

// The backdrop and its reflections, apart from GameScene: GameScene re-renders on
// every board change (a slice turn, a flip, a heal), and none of that reaches the
// sky, the panoramas or the ambience.
const SceneBackdrop = React.memo(function SceneBackdrop({ levelBackground, inLevel, storyEnvFile, theme, projectiscopeDesign, bgFile, knownTheme, pulse, reflections, size }) {
  return <>
    {/* Level-specific backgrounds */}
    {levelBackground === 'blackhole' && <BlackHoleEnvironment flipTrigger={pulse} />}
    {(levelBackground === 'nebula' || levelBackground === 'moon') && (
      <NebulaEnvironment variant="game" pulseTrigger={pulse} speed={0.5}
        density={isMobile ? 0.55 : 0.85} structure={1.0} performanceMode={isMobile} />
    )}
    {/* Story chapters render against the same shipped panoramas as every
        other mode, which also supplies the image-based lighting they never
        had. See STORY_ENVIRONMENTS for the chapter → environment casting. */}
    {storyEnvFile && (
      <ErrorBoundary3D>
        <InteractivePhotoBackground files={getBackgroundUrl(storyEnvFile)} />
      </ErrorBoundary3D>
    )}
    {/* Free play: Projectiscope */}
    {!inLevel && theme === 'projectiscope' && (
      <ErrorBoundary3D><ProjectiscopeBackground design={projectiscopeDesign} /></ErrorBoundary3D>
    )}
    {/* Free play: Nebula */}
    {!inLevel && theme === 'nebula' && (
      <NebulaEnvironment variant="game" pulseTrigger={pulse} speed={0.5}
        density={isMobile ? 0.55 : 0.85} structure={1.0} performanceMode={isMobile} />
    )}
    {/* Free play: interactive photo panoramas */}
    {!inLevel && bgFile && (
      <ErrorBoundary3D>
        <InteractivePhotoBackground files={getBackgroundUrl(bgFile)} />
      </ErrorBoundary3D>
    )}
    {!inLevel && !bgFile && PHOTO_PRESETS.has(theme) && (
      <ErrorBoundary3D>
        <InteractivePhotoBackground preset={theme} />
      </ErrorBoundary3D>
    )}
    {!inLevel && !bgFile && !PHOTO_PRESETS.has(theme) &&
      (theme === 'blackhole' || !knownTheme) && (
      <BlackHoleEnvironment flipTrigger={pulse} />
    )}
    {/* Reflections for scenes without a photo panorama (space scenes and
        levels without a background): the stickers' gloss needs something
        to catch. The environment lights only, never the backdrop. */}
    {reflections && <SafeEnvironment preset="city" />}

    {/* Mini cubes and twin wormholes drifting far beyond the camera. */}
    <ErrorBoundary3D><BackgroundAmbience size={size} /></ErrorBoundary3D>
  </>;
});

export default function GameScene({
  // 8 ephemeral callbacks
  onMove,
  onTapFlip,
  onAnimComplete,
  onCascadeComplete,
  onSelectTile,
  onClearTileSelection,
  onFlipWaveComplete,
  onFaceRotationMode,
  onHeal,
  onRotate,
  onAnimatedShuffle,
  // computed / hook-derived data
  animState,
  manifoldMap,
  teachModeActive,
  layerHighlight,
  // PiP toggle
  showAntipodalPiP,
  readyToken = 0,
  onReady,
}) {
  // ── State from store ──────────────────────────────────────────────────────
  const {
    visualMode,
    currentLevelData,
    blackHolePulse,
    settings,
    solveModeActive,
    solveHighlights,
    kociembaLayerHighlight,
    demoLearnGuide, flipHint, cubeTurnWarning, flipLevelWarming, flipFreeplay,
    size,
    cubies,
    wormHealerMode,
    wormViewPower,
    wormRunId,
    wormPhase,
    wormHealedCount,
    perfReducedFX,
    showCutawayLens,
  } = useGameStore(useShallow((s) => ({
    visualMode: s.visualMode,
    currentLevelData: s.currentLevelData,
    blackHolePulse: s.blackHolePulse,
    settings: s.settings,
    solveModeActive: s.solveModeActive,
    solveHighlights: s.solveHighlights,
    kociembaLayerHighlight: s.kociembaLayerHighlight,
    flipHint: s.flipHint,
    flipFreeplay: flipFreeplayActive(s),
    flipLevelWarming: s.currentLevelData?.scoring === 'flips' && !s.hasShuffled,
    cubeTurnWarning: s.flipRun?.cubeTurn ?? null,
    demoLearnGuide: s.demoMode && s.demoStep === 'learn-to-solve',
    size: s.size,
    cubies: s.cubies,
    wormHealerMode: s.wormHealerMode,
    wormViewPower: s.wormViewPower,
    wormRunId: s.wormRunId,
    wormPhase: s.wormPhase,
    wormHealedCount: s.wormHealedCount ?? 0,
    perfReducedFX: s.perfReducedFX ?? false,
    showCutawayLens: s.showCutawayLens,
  })));

  // Cube self-shadowing — the cubie bodies already declare cast/receiveShadow, so the
  // only thing needed is an enabled shadow-casting light (Canvas has `shadows`). The
  // shadow-map render pass is the cost, so we gate it off on mobile and whenever the
  // PerformanceMonitor has flagged a sustained frame-rate decline. Wireframe/glass modes
  // skip it too — their translucent bodies don't read shadows usefully.
  // The light keeps casting whatever the quality tier: castShadow is part of every
  // lit program's key, so toggling it when the PerformanceMonitor declines (most
  // often mid tunnel ride) relinked the whole scene in one frame. Reduced FX and
  // rides refresh the shadow map less often instead (ShadowCadence).
  // A glass pickup used to keep paying for the classic view's shadow map and AO.
  // Do not change castShadow, the light rig or composer lifetime here: those
  // change every lit program's key and would hitch on pickup and restoration.
  const { available: shadowsAvailable, enabled: opaqueEffects } = opaqueCubePasses({ visualMode, wormHealerMode, wormViewPower }, isMobile);
  const shadowsOn = shadowsAvailable && !perfReducedFX;

  const wormholePhaseActive = wormHealerMode && (
    wormPhase === 'entering' || wormPhase === 'tunnel' || wormPhase === 'exiting'
  );
  const rideCameraActive = wormholePhaseActive && usesWormRideCamera(settings);
  // AO shares the shadow capability gate. Its half-resolution pass is for opaque
  // cubie seams. Inside the translucent bore
  // it adds speckled shadows from surfaces that the camera is looking through.
  // The composer stays mounted and is only switched off: mounting it sets the
  // renderer's tone mapping and draws the scene through a render target, both
  // part of every program's key, so unmounting it for each ride relinked the
  // scene going in and again coming out, and rebuilt the AO passes every time.
  const aoEnabled = shadowsOn && opaqueEffects && !wormholePhaseActive;
  // Antipodal PiP is shown only when the player toggles it on (in any mode), and is
  // suppressed during wormhole travel where the dedicated tunnel camera takes over.
  // (Previously worm mode force-showed it, which made the HUD toggle a no-op there.)
  const shouldShowAntipodalPiP = showAntipodalPiP && !rideCameraActive;

  // Memoize the BACKGROUNDS array search — avoids re-iterating on every render.
  // Only recomputes when the user actually changes their background theme.
  const bgConfig = useMemo(
    () => BACKGROUNDS.find((b) => b.id === settings.backgroundTheme),
    [settings.backgroundTheme]
  );

  // The panorama a Story chapter plays against, if it is cast to one. Chapters
  // left null (moon, black hole) keep their bespoke procedural scene.
  const storyEnvFile = currentLevelData?.background
    ? STORY_ENVIRONMENTS[currentLevelData.background] ?? null
    : null;

  const fogEnabled = useMemo(() => {
    if (currentLevelData) {
      // Fog only the dark cosmic chapters. A photo panorama renders as a sharp
      // image behind the scene, so fogging cubies toward a flat colour in front
      // of it looks wrong — same reasoning as the free-play path below.
      if (storyEnvFile) return false;
      return !currentLevelData.background || currentLevelData.background === 'blackhole';
    }
    if (settings.backgroundTheme === 'blackhole') return true;
    if (settings.backgroundTheme === 'projectiscope') return false;
    if (bgConfig?.file) return false; // user-selected photo panorama
    if (PHOTO_PRESETS.has(settings.backgroundTheme)) return false; // HDRI preset
    return true; // falls through to the black-hole default
  }, [currentLevelData, settings.backgroundTheme, bgConfig, storyEnvFile]);

  const menuRig = usesCubeLightRig(visualMode);
  const rigLights = useMemo(() => [React.createRef(), React.createRef(), React.createRef()], []);
  const reflections = needsCubeReflections({
    inLevel: !!currentLevelData, storyEnvFile, backgroundFile: bgConfig?.file ?? null,
    photoPreset: PHOTO_PRESETS.has(settings.backgroundTheme)
  });

  return (
    <>
      {/* Exp² depth fog over the dark space background. Density is low so the assembled
          cube stays crisp, but reads clearly once cubies spread apart in the explosion
          and during worm-tunnel travel, adding atmospheric depth at zero pipeline cost. */}
      <SceneFog enabled={fogEnabled} />
      {/* Lights. Every look built from the menu cube's parts takes the menu's
          studio rig (cubeLighting.js); wireframe and glass keep their own. */}
      <ambientLight intensity={menuRig ? CUBE_LIGHT_RIG.ambient : visualMode === 'wireframe' ? 0.2 : 0.5} />
      {menuRig && <CameraRelativeRig lights={rigLights} />}
      <directionalLight
        ref={rigLights[0]}
        position={menuRig ? CUBE_LIGHT_RIG.key.position : [5, 8, 5]}
        color={menuRig ? CUBE_LIGHT_RIG.key.color : '#ffffff'}
        intensity={menuRig ? CUBE_LIGHT_RIG.key.intensity : visualMode === 'wireframe' ? 0.3 : 1.6}
        castShadow={shadowsAvailable}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        // Tight ortho frustum sized to the cube plus its explosion spread (cubies
        // expand to ~±6 units). A snug frustum keeps shadow-map texels dense for
        // crisp contact shadows in the inter-cubie crevices and rounded bevels.
        shadow-camera-near={0.5}
        shadow-camera-far={40}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
      />
      {menuRig ? (
        <>
          <directionalLight ref={rigLights[1]} position={CUBE_LIGHT_RIG.fill.position} intensity={CUBE_LIGHT_RIG.fill.intensity} color={CUBE_LIGHT_RIG.fill.color} />
          <directionalLight ref={rigLights[2]} position={CUBE_LIGHT_RIG.rim.position} intensity={CUBE_LIGHT_RIG.rim.intensity} color={CUBE_LIGHT_RIG.rim.color} />
        </>
      ) : (
        <>
          <pointLight position={[10, 10, 10]} intensity={visualMode === 'wireframe' ? 0.3 : 1.0} />
          <pointLight position={[-10, -10, -10]} intensity={visualMode === 'wireframe' ? 0.2 : 0.5} />
        </>
      )}
      {visualMode === 'wireframe' && (
        <>
          <pointLight position={[0, 0, 0]} intensity={0.5} color="#fefae0" distance={15} decay={2} />
          <pointLight position={[5, 5, 5]} intensity={0.25} color="#dda15e" />
          <pointLight position={[-5, -5, -5]} intensity={0.2} color="#bc6c25" />
        </>
      )}
      {visualMode === 'glass' && (
        <>
          <pointLight position={[-8, 6, 8]} intensity={0.6} color="#ffffff" />
          <pointLight position={[8, -4, -6]} intensity={0.3} color="#e0e8ff" />
        </>
      )}

      <Suspense fallback={null}>
        <SceneBackdrop levelBackground={currentLevelData?.background} inLevel={!!currentLevelData} storyEnvFile={storyEnvFile}
          theme={settings.backgroundTheme} projectiscopeDesign={settings.projectiscopeDesign} bgFile={bgConfig?.file}
          knownTheme={!!bgConfig} pulse={blackHolePulse} reflections={reflections} size={size} />
        <TeachViewOffset />

        <WormholeWarpFX
          enabled={rideCameraActive}
          wormPhase={wormPhase}
          healMoment={wormHealedCount}
        />

        {/* A new attempt owns fresh tile refs, springs and instance pools. Slice
            rotations still reuse this tree; only a retry/new run rebuilds it. */}
        <CubeAssembly
          key={wormHealerMode ? `worm-${wormRunId}` : 'puzzle'}
          size={size}
          cubies={cubies}
          onMove={wormHealerMode ? null : onMove}
          onTapFlip={onTapFlip}
          animState={animState}
          onAnimComplete={onAnimComplete}
          onCascadeComplete={onCascadeComplete}
          manifoldMap={manifoldMap}
          onSelectTile={onSelectTile}
          onClearTileSelection={onClearTileSelection}
          onFlipWaveComplete={onFlipWaveComplete}
          solveHighlights={solveModeActive || teachModeActive ? solveHighlights : []}
          onFaceRotationMode={onFaceRotationMode}
        />

        {teachModeActive && layerHighlight && (
          <TurnGuide
            axis={layerHighlight.axis}
            sliceIndex={layerHighlight.sliceIndex}
            dir={layerHighlight.dir}
            size={size}
            reduced={isMobile || perfReducedFX || size > 7}
            turning={!!animState}
          />
        )}

        {/* The demo's learn-to-solve cameo drives the same store channel as the
            Solve panel, without mounting the panel itself. */}
        {(solveModeActive || demoLearnGuide) && kociembaLayerHighlight && (
          <TurnGuide
            axis={kociembaLayerHighlight.axis}
            sliceIndex={kociembaLayerHighlight.sliceIndex}
            dir={kociembaLayerHighlight.dir}
            size={size}
            reduced={isMobile || perfReducedFX || size > 7}
            turning={!!animState}
          />
        )}

        {flipHint?.kind === 'turn' && !animState && <TurnGuide axis={flipHint.axis} sliceIndex={flipHint.sliceIndex} dir={flipHint.dir}
          size={size} reduced={isMobile || perfReducedFX} turning={false} />}
        {(currentLevelData?.scoring === 'flips' || flipFreeplay) && <FlipCheckMarks warm={flipLevelWarming} />}
        {/* While a Flip level is briefing and making its opening turns, draw its
            guides, rings and pair highlight at zero opacity: their programs link
            then, not in the frame the player opens the hint or makes a first flip.
            They stay mounted (hidden) for the level: a disposed material releases
            its program, and the real guide would link it all over again. */}
        {currentLevelData?.scoring === 'flips' && <group name="flip-level-warmup" visible={flipLevelWarming}>
          <TurnGuide axis="col" sliceIndex={0} dir={1} size={size} reduced={isMobile || perfReducedFX} turning={false} warm />
          <PairHighlightWarmup />
        </group>}
        {/* The layer the cube is about to turn on its own, in the danger colour. */}
        {cubeTurnWarning && !animState && <TurnGuide axis={cubeTurnWarning.axis} sliceIndex={cubeTurnWarning.sliceIndex}
          dir={cubeTurnWarning.dir} size={size} reduced={isMobile || perfReducedFX} turning={false} cue="danger" />}
        <AntipodalPairHighlight />

        {wormHealerMode && (
          <ErrorBoundary3D resetKey={wormRunId} label="Worm scene interrupted. Try again to restart.">
            <Suspense fallback={null}>
              <HealerWormMode3DWrapper
                cubies={cubies} size={size} animState={animState} onRotate={onRotate} onHeal={onHeal} onAnimatedShuffle={onAnimatedShuffle}
              />
            </Suspense>
          </ErrorBoundary3D>
        )}


        {readyToken > 0 && <SceneReadySignal key={readyToken} token={readyToken} onReady={onReady} />}
      </Suspense>

      {/* Antipodal PiP — only mounted when active so R3F auto-render stays live when off */}
      {shouldShowAntipodalPiP && <AntipodalPiP />}

      {/* Ambient occlusion — soft contact shadows in the inter-cubie seams and rounded
          bevels, the single biggest "machined-cube" upgrade for this geometry. Mounted
          only when the PiP is OFF: AntipodalPiP hand-drives the render loop (manual
          two-camera pass) which an EffectComposer cannot share, so AO and the PiP are
          mutually exclusive — toggling the PiP on gracefully drops AO for that view.
          Gated off on mobile / low-FPS / wireframe / glass via aoEnabled. */}
      {shadowsAvailable && <ShadowCadence enabled={opaqueEffects} slow={!shadowsOn || wormholePhaseActive} />}
      {shadowsAvailable && (
        <Suspense fallback={null}>
          <SceneEffects kind="game" enabled={aoEnabled && !shouldShowAntipodalPiP && !showCutawayLens} />
        </Suspense>
      )}
    </>
  );
}
