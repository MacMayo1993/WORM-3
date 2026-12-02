import { usesWormRideCamera } from './worm/wormCameraMode.js';
import { MODAL_SURFACES } from './hooks/uiSurfaces.js';
import GraphicsRecovery, { GraphicsContextMonitor } from './3d/GraphicsRecovery.jsx';
import AntipodalCameraPanel from './components/overlays/AntipodalCameraPanel.jsx';
import { storyLevel, storyUnlocked, storyLaunchSettings, storyStars } from './worm/story/levels.js';
import { storyLaunchLines } from './worm/story/narrative.js';
import { LevelUpCue, AchievementCue } from './progression/ProgressWidgets.jsx';
import { getDirectWormPreview, subscribeDirectWormPreview } from './3d/directWormPreview.js';
import DirectWormPreviewHost from './3d/DirectWormPreviewHost.jsx';
import { scaledWormOrbCount } from './worm/wormDifficulty.js';
// src/App.jsx
/**
 * WORM³ Main Application
 *
 * Refactored to use Zustand state management and custom hooks.
 * Original 2343 lines reduced to ~700 lines with modular architecture.
 */

import React, { useState, useRef, useEffect, useCallback, useSyncExternalStore, Suspense } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import SafeEnvironment from './3d/SafeEnvironment.jsx';
import { CUBE_LIGHT_RIG } from './3d/cubeLighting.js';
import { heroDistanceScale, heroPositionInto, heroSwingInto } from './3d/cubeHeroView.js';
const SceneEffects = React.lazy(() => import('./3d/SceneEffects.jsx'));
import './App.css';
import CaptureChrome from './components/capture/CaptureChrome.jsx';
import CaptureController from './components/capture/CaptureController.jsx';
const MobiusCubeletScreen = React.lazy(() => import('./components/screens/MobiusCubeletScreen.jsx'));

// Utils
import { resolveBiomeManifoldStyles } from './modes/CityBiomeMode.js';
import { DAILY_PACK_ID, DAILY_LEVEL_ID, ensureDailyPack } from './levels/dailyChallenge.js';
import { recordLevelCompletion, recordFreeplaySolve } from './levels/completion.js';
import { EARN_DAILY_CHALLENGE } from './utils/economyConstants.js';
import { vibrate } from './utils/audio.js';
import { setFeelEnabled } from './utils/feel.js';
import { requestQuickStart } from './worm/healerWorm/runStart.js';
import { makeCubies } from './game/cubeState.js';
import { rotateAlignedSlice } from './game/tileOrientation.js';
import { flipStickerPair } from './game/manifoldLogic.js';
import { getManifoldMap } from './game/manifoldMapStore.js';
import { clearRefractory } from './game/refractoryMap.js';
import { buildLevelStartState } from './levels/levelStaging.js';
import { resolveWizardTileStyles } from './utils/wizardTileStyles.js';

// Hooks
import { useShallow } from 'zustand/react/shallow';
import {
  useGameStore,
  selectChaosFlipLocked,
  useCubeState,
  useGameSession,
  useAnimation,
  useChaosMode,
  useCursor,
  useLevelSystem,
  useSettings,
  useUndo,
  useParityDecay,
  useKeyboardControls,
  useRandomMode,
  useDisparityGame,
  useDemoMode,
} from './hooks/index.js';

// 3D components
import IntroScene from './components/intro/IntroScene.jsx';
import InteractivePhotoBackground from './3d/InteractivePhotoBackground.jsx';
import MenuPaperBackdrop from './3d/MenuPaperBackdrop.jsx';
import { subscribeCarouselActive, isCarouselActive } from './components/menus/menuCarouselState.js';
import { getBackgroundUrl, MENU_BACKGROUNDS } from './utils/backgrounds.js';
import { setPreviewHostRenderer, tickPreviewRenderers } from './3d/previewHost.js';

// UI components
import WelcomeScreen from './components/screens/WelcomeScreen.jsx';
// The help tutorial is optional; keep its copy off the initial download.
const Tutorial = React.lazy(() => import('./components/screens/Tutorial.jsx'));
import MobiIntroScreen, {
  MOBI_LINES_WORM, MOBI_LINES_FREEPLAY, MOBI_LINES_RANDOM,
  MOBI_LINES_BIOME, MOBI_LINES_CHAOS,
  MOBI_LINES_DEMO_INTRO,
} from './components/screens/MobiIntroScreen.jsx';
import { UI_FONT, TEXT_MICRO, Z } from './utils/uiTheme.js';
import ScreenTransition from './components/ScreenTransition.jsx';
// Static (not lazy): a Suspense fallback must be present the instant a lazy
// chunk starts loading, so the loading cube cannot itself live in a lazy chunk.
import LoadingScreen from './components/screens/LoadingScreen.jsx';
// Covers a mode transition with the loading cube while the scene's env map /
// textures decode. Reads drei's useProgress, so it must stay outside <Canvas>.
import SceneLoadingGate from './components/screens/SceneLoadingGate.jsx';
const PlayerProgressScreen = React.lazy(() => import('./progression/PlayerProgressScreen.jsx'));
const ParityStoreScreen = React.lazy(() => import('./components/screens/ParityStoreScreen.jsx'));
const GameScene = React.lazy(() => import('./3d/GameScene.jsx'));
const UILayer = React.lazy(() => import('./components/UILayer.jsx'));
const RotatingBlackCube = React.lazy(() =>
  import('./components/menus/MainMenu.jsx').then((mod) => ({ default: mod.RotatingBlackCube }))
);
const ModeCarousel = React.lazy(() =>
  import('./components/menus/MainMenu.jsx').then((mod) => ({ default: mod.ModeCarousel }))
);
import { useTeachMode } from './teach/useTeachMode.js';
import { isMobile, setReducedMotionSetting, prefersReducedMotion as motionReduced } from './utils/device.js';
import { setTunnelRouteMode } from './utils/trefoilRoute.js';
import { preloadAppAssets, preloadMobiPortrait } from './utils/preloadAssets.js';
// Lazy-loaded: not needed on initial render, deferred to reduce parse time
const HollowVoidCube = React.lazy(() => import('./3d/HollowVoidCube.jsx'));
const DemoEndScreen = React.lazy(() => import('./components/screens/DemoEndScreen.jsx'));
const DemoForecastPicker = React.lazy(() => import('./components/screens/DemoForecastPicker.jsx'));
import {
  DemoProgressBar, DemoStepIntro, DemoCoach, DemoStepHint, DemoViewShowcase,
  DemoViewSpotlightHint, DemoFlipSpotlightHint, DemoControlTour, CONTROL_TOUR_SEQUENCE,
  DemoFlipProgress, DemoStepComplete, DemoStepLaunch, DemoRewardStamp,
  DemoTeachCameo
} from './components/screens/DemoFlowController.jsx';


// The shared Canvas camera's resting FOV. Modes that reframe the camera restore
// this; CameraManager re-applies it on every screen transition.
const DEFAULT_CAMERA_FOV = 40;

/**
 * IntroBranch — 3D content rendered inside the Canvas during the welcome/intro.
 * Contains IntroScene, the shared paper backdrop and the intro lights.
 * Unmounting is avoided by conditionally hiding it (never fully unmounting the Canvas).
 */
function IntroBranch({ time, onComplete, reducedMotion = false, performanceMode = false }) {
  // Daylight on cream paper, the same world as the arcade menus that follow:
  // a warm key from above, a cool fill, and a soft environment for the stickers'
  // gloss. No bloom — on a light page it only washes the paper out.
  return (
    <>
      <color attach="background" args={['#f8f4e8']} />
      <ambientLight intensity={0.85} />
      <directionalLight position={[6, 12, 8]} intensity={2.4} color="#fff4de" />
      <directionalLight position={[-8, 4, -6]} intensity={0.9} color="#dfe9ff" />
      <pointLight position={[-6, 2, 8]} intensity={1.2} color="#ffffff" />
      <MenuPaperBackdrop opening openingTime={time} />
      <IntroScene time={time} onComplete={onComplete} reducedMotion={reducedMotion} performanceMode={performanceMode} />
      <SafeEnvironment preset="city" />
    </>
  );
}

/**
 * ClockContinuity — keeps the shared clock's timeline unbroken across a
 * frameloop switch. R3F's setFrameloop zeroes clock.elapsedTime in both
 * directions, and several loops (the menu cube's slice animation, worm spawn
 * timers) hold absolute timestamps taken from it — a rewind to 0 would stall
 * them until the clock caught back up. Restore the pre-pause reading on the
 * first frame after the loop restarts. The negative priority sorts this ahead
 * of every other subscriber (and, unlike a positive one, does not hand R3F's
 * rendering over to us), so nothing else ever reads the zeroed value.
 * Must live inside the Canvas.
 */
function ClockContinuity({ paused }) {
  const clock = useThree((s) => s.clock);
  const lastElapsed = useRef(0);
  const resumeAt = useRef(null);
  useFrame(() => {
    if (resumeAt.current !== null) {
      clock.elapsedTime = resumeAt.current;
      resumeAt.current = null;
    }
    lastElapsed.current = clock.elapsedTime;
  }, -1000);
  useEffect(() => {
    if (paused) resumeAt.current = lastElapsed.current;
  }, [paused]);
  return null;
}

/**
 * CameraManager — teleports the camera when transitioning intro → menu → game.
 * Must live inside the Canvas to access useThree().
 */
function CameraManager({ showWelcome, showMainMenu, cameraZ, previewScene, hero = false }) {
  const { camera, gl, size } = useThree();
  const swing = useRef(null);
  useEffect(() => {
    if (showWelcome) return; // the intro cinematic flies the camera itself
    // Everything in the shared Canvas borrows this one camera, and modes are
    // free to reframe it: the worm chase cam widens the FOV to 70–82° and rolls
    // `up` around the cube as the worm crosses faces. Position alone is not
    // enough to undo that — a leftover FOV renders the menu and mode-select
    // cubes ~2.4× too small, and a leftover up vector rolls the whole scene.
    // Restore the full framing, then aim.
    camera.fov = DEFAULT_CAMERA_FOV;
    camera.zoom = 1;
    camera.up.set(0, 1, 0);
    swing.current = null;
    if (hero) {
      // Flip Cube and Chaos open at three-quarters (cubeHeroView.js), swinging in.
      const distance = cameraZ * heroDistanceScale(size.width / Math.max(1, size.height));
      if (motionReduced()) heroPositionInto(camera.position, distance);
      else { swing.current = { t: 0, distance }; heroSwingInto(camera.position, 0, distance); }
    } else {
      camera.position.set(0, showMainMenu ? 3 : 0, showMainMenu ? 12 : cameraZ);
    }
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }, [showWelcome, showMainMenu, camera, cameraZ, previewScene, hero]);
  // A touch on the canvas hands the camera to the player at once.
  useEffect(() => {
    const stop = () => { swing.current = null; };
    gl.domElement.addEventListener('pointerdown', stop);
    return () => gl.domElement.removeEventListener('pointerdown', stop);
  }, [gl]);
  useFrame((_, delta) => {
    const s = swing.current;
    if (!s) return;
    s.t += Math.min(delta, 0.05);
    if (heroSwingInto(camera.position, s.t, s.distance)) swing.current = null;
    camera.lookAt(0, 0, 0);
  });
  return null;
}

/**
 * MenuScene — the rotating black cube shown in the main menu.
 * Rendered inside the shared Canvas so there is never a second WebGL context.
 */
function MenuScene({ onCubeClick, background }) {
  const carouselActive = useSyncExternalStore(subscribeCarouselActive, isCarouselActive, () => false);
  const directPreview = useSyncExternalStore(subscribeDirectWormPreview, getDirectWormPreview, () => null);
  return (
    <>
      {/* Each app launch chooses one photo panorama from MENU_BACKGROUNDS. The
          warm field-guide controls stay readable regardless of the setting.
          SafeEnvironment keeps the solid backdrop if the HDRI cannot load. */}
      <color attach="background" args={['#38513d']} />
      {/* The cube's studio rig, shared with the play scene (cubeLighting.js). */}
      <ambientLight intensity={CUBE_LIGHT_RIG.ambient} color="#ffffff" />
      <directionalLight position={CUBE_LIGHT_RIG.key.position} intensity={CUBE_LIGHT_RIG.key.intensity} color={CUBE_LIGHT_RIG.key.color} />
      <directionalLight position={CUBE_LIGHT_RIG.fill.position} intensity={CUBE_LIGHT_RIG.fill.intensity} color={CUBE_LIGHT_RIG.fill.color} />
      <directionalLight position={CUBE_LIGHT_RIG.rim.position} intensity={CUBE_LIGHT_RIG.rim.intensity} color={CUBE_LIGHT_RIG.rim.color} />
      <Suspense fallback={null}>
        <InteractivePhotoBackground
          visible={!carouselActive}
          files={getBackgroundUrl(background.file)}
          // Counter-rotate the panorama against the menu cube. The faster but
          // still gentle orbit lets a player read the whole environment instead
          // of waiting on one static horizon.
          rotationSpeed={isMobile ? -0.025 : -0.055}
          intensity={isMobile ? 0.84 : 0.98}
          blurriness={0}
          parallax
        />
      </Suspense>
      <Suspense fallback={null}>
        {carouselActive && <MenuPaperBackdrop carousel />}
        <RotatingBlackCube onCubeClick={onCubeClick} />
      </Suspense>
      {!isMobile && (
        <Suspense fallback={null}><SceneEffects kind="menu" enabled={!directPreview && !carouselActive} /></Suspense>
      )}
    </>
  );
}

/**
 * TilePreviewHost — lives inside the Canvas so it can inject the main R3F
 * renderer into the thumbnail renderers (tile styles and worms), eliminating
 * the need for a second WebGL context (which causes context loss on mobile).
 */
function TilePreviewHost() {
  const { gl } = useThree();
  useEffect(() => setPreviewHostRenderer(gl), [gl]);
  useFrame((_, delta) => tickPreviewRenderers(delta));
  return null;
}

export default function WORM3() {
  // ========================================================================
  // STATE FROM ZUSTAND STORE
  // ========================================================================
  // UI navigation state — batched into one subscription (was 10 separate selectors)
  const {
    showWelcome, setShowWelcome,
    showMainMenu,
    showPlayerProgress,
    showSettings,
    showTutorial, setShowTutorial,
    setShowSettings,
    showMobileTouchHint, markMobileHintShown,
    markIntroSeen, markTutorialDone,
  } = useGameStore(useShallow(s => ({
    showWelcome: s.showWelcome,
    setShowWelcome: s.setShowWelcome,
    showMainMenu: s.showMainMenu,
    showPlayerProgress: s.showPlayerProgress,
    showSettings: s.showSettings,
    showTutorial: s.showTutorial,
    setShowTutorial: s.setShowTutorial,
    setShowSettings: s.setShowSettings,
    showMobileTouchHint: s.showMobileTouchHint,
    markMobileHintShown: s.markMobileHintShown,
    markIntroSeen: s.markIntroSeen,
    markTutorialDone: s.markTutorialDone,
  })));

  // Visual/display state — batched into one subscription (was 6 separate selectors)
  const {
    setFlipMode, setVisualMode,
    exploded, setExplosionT,
    setShowTunnels, setFlipWaveOrigins,
  } = useGameStore(useShallow(s => ({
    setFlipMode: s.setFlipMode,
    setVisualMode: s.setVisualMode,
    exploded: s.exploded,
    setExplosionT: s.setExplosionT,
    setShowTunnels: s.setShowTunnels,
    setFlipWaveOrigins: s.setFlipWaveOrigins,
  })));

  // Face rotation + saved cube state — batched into one subscription (was 6 separate selectors)
  const {
    faceRotationTarget, setFaceRotationTarget,
    selectedTileForRotation, setSelectedTileForRotation,
    savedCubeState, setSavedCubeState,
  } = useGameStore(useShallow(s => ({
    faceRotationTarget: s.faceRotationTarget,
    setFaceRotationTarget: s.setFaceRotationTarget,
    selectedTileForRotation: s.selectedTileForRotation,
    setSelectedTileForRotation: s.setSelectedTileForRotation,
    savedCubeState: s.savedCubeState,
    setSavedCubeState: s.setSavedCubeState,
  })));

  // ========================================================================
  // CUSTOM HOOKS
  // ========================================================================
  const {
    size, cubies, manifoldMap, metrics, resolvedColors,
    setCubies, setRotatedCubies, changeSize, reset, flipSticker, healSticker
  } = useCubeState();

  const { moves, victory, achievedWins: _achievedWins, setVictory } = useGameSession();

  const {
    animState, startAnimation, handleAnimComplete, onMove, startAnimatedShuffle, cancelShuffle
  } = useAnimation();

  const {
    chaosLevel, chaosMode, autoRotateEnabled, cascades,
    upcomingRotation, setChaosLevel,
    setAutoRotateEnabled, onCascadeComplete
  } = useChaosMode();

  const { setShowCursor, cursorToCubePos, cubePosToCursor } = useCursor();

  // When a chapter opens with no briefing to close, the scramble cannot run
  // inline: shuffleForLevel reads currentLevelData, which is still the previous
  // chapter's during that same tick. Bumping a token defers it to an effect,
  // which fires on the next render — by then the new level data has landed.
  const [briefingSkipToken, setBriefingSkipToken] = useState(0);
  const {
    currentLevel, currentLevelData, hasNextLevel, handleLevelSelect,
    handleCutsceneComplete, handleTutorialClose: levelTutorialClose,
    handleBackToMainMenu, handleNextLevel: levelHandleNextLevel
  } = useLevelSystem({ onBriefingSkipped: () => setBriefingSkipToken((t) => t + 1) });

  const { settings, faceImages, faceTextures, handleFaceImage, setSettings } = useSettings();

  // Keep the feel layer's SFX/haptics channels in sync with the player's settings
  // for the WHOLE app, not just worm mode. Tunnel flip feedback fires from the
  // ordinary flip path, so gating it only inside HealerWormMode would let those
  // sounds play with sfx turned off everywhere else.
  useEffect(() => {
    setFeelEnabled({ sfx: settings?.sfx ?? true, haptics: settings?.haptics ?? true });
  }, [settings?.sfx, settings?.haptics]);
  // Settings → Scene → Motion reaches every prefersReducedMotion() caller and CSS.
  useEffect(() => { setReducedMotionSetting(settings?.reducedMotion === true); }, [settings?.reducedMotion]);


  const { moveHistory, undo, canUndo } = useUndo(startAnimation);

  // Animated shuffle: resets to solved, then plays 15 quick layer rotations visually.
  // Uses a 50ms delay after reset so React commits the solved layout before animation starts.
  // Reads size from store at call time to avoid stale closure when called from MOBI postAction.
  const animatedShuffle = useCallback(() => {
    cancelShuffle(); // clear any in-flight animation from a previous game
    const currentSize = useGameStore.getState().size;
    useGameStore.getState().resetGame();
    vibrate([50, 30, 100]); // haptic: "game starting" double-bump
    const axes = ['row', 'col', 'depth'];
    const moves = Array.from({ length: 15 }, () => ({
      axis: axes[Math.floor(Math.random() * 3)],
      sliceIndex: Math.floor(Math.random() * currentSize),
      dir: Math.random() > 0.5 ? 1 : -1,
    }));
    setTimeout(() => {
      startAnimatedShuffle(moves, () => {
        useGameStore.getState().setHasShuffled(true);
      });
    }, 50);
  }, [cancelShuffle, startAnimatedShuffle]);

  // Teach Mode — step-by-step algorithm teaching
  const teachMode = useTeachMode();

  // Leaving a mode must also close Teach Mode. Every exit path (quit, victory →
  // main menu, back from a level) only flips showMainMenu, so without this the
  // teach panel — a full-screen overlay — stayed mounted on top of the menu.
  // The solver is 3×3-only, so a size change out of 3 closes it too.
  const teachActive = teachMode.active;
  const exitTeachMode = teachMode.exitTeachMode;
  useEffect(() => {
    if (teachActive && (showMainMenu || size !== 3)) exitTeachMode();
  }, [teachActive, showMainMenu, size, exitTeachMode]);

  // Parity instability — flipped tiles spontaneously re-flip and propagate


  // Screen shake on each style cycle
  const randomStyleTick = useGameStore(s => s.randomStyleTick);
  const [randomShaking, setRandomShaking] = useState(false);
  const prevRandomTickRef = useRef(0);
  useEffect(() => {
    if (randomStyleTick > 0 && randomStyleTick !== prevRandomTickRef.current) {
      prevRandomTickRef.current = randomStyleTick;
      setRandomShaking(true);
      const id = setTimeout(() => setRandomShaking(false), 420);
      return () => clearTimeout(id);
    }
  }, [randomStyleTick]);

  // Intro time — drives IntroBranch (3D) and WelcomeScreen DOM overlay in sync
  const [introTime, setIntroTime] = useState(0);

  // Keep the chosen panorama stable when returning from Settings or the store.
  const [menuBackground] = useState(() => MENU_BACKGROUNDS[Math.floor(Math.random() * MENU_BACKGROUNDS.length)]);


  // Mode-transition cover: bump this token when a mode is revealed to arm the
  // SceneLoadingGate, which covers the scene with the loading cube while its
  // environment map / textures decode (only if a decode is actually in flight).
  const [graphicsFailed, setGraphicsFailed] = useState(false);
  const [sceneGateToken, setSceneGateToken] = useState(0);
  const [sceneGateLabel, setSceneGateLabel] = useState('Loading');
  const [sceneGateEager, setSceneGateEager] = useState(false);
  const [sceneGateZ, setSceneGateZ] = useState(9996);
  // opts.eager shows the cube at once (vs. the default
  // probe that only shows if a decode registers); opts.z overrides the layer.
  const armSceneGate = useCallback((label = 'Loading', opts = {}) => {
    setSceneGateLabel(label);
    setSceneGateEager(!!opts.eager);
    setSceneGateZ(opts.z ?? 9996);
    setSceneGateToken((t) => t + 1);
  }, []);
  // Open-modal flag used to stand the demo's floating pills down (see
  // demoChromeSuppressed below).
  const showHelp = useGameStore((s) => s.showHelp);

  // Antipodal PiP — second camera from opposite side of the cube. Store-backed
  // so scripted view sequences (the demo's "Far Side" beat) can open it.
  const showAntipodalPiP = useGameStore((s) => s.showAntipodalPiP);
  const toggleAntipodalPiP = useGameStore((s) => s.toggleAntipodalPiP);

  // Adaptive quality: PerformanceMonitor (rendered inside the Canvas below) adjusts
  // this DPR range and the store's perfReducedFX flag when the rolling-average frame
  // rate sustains a decline/incline, so underpowered devices fall back automatically
  // instead of only being gated by a static cube-size threshold.
  const [dpr, setDpr] = useState([1, 1.5]);
  const setPerfReducedFX = useGameStore((s) => s.setPerfReducedFX);
  // PerformanceMonitor owns the adaptive decision; Mega is a separate temporary
  // override layered on top. Keeping both sources distinct prevents an ordinary
  // Worm setup from clearing a sustained low-FPS decision when the monitor stays
  // at its current factor and has no reason to emit another callback.
  const adaptiveReducedFXRef = useRef(false);
  const megaReducedFXOverrideRef = useRef(false);
  // Resolve the render DPR from both quality signals. A 15×15 Mega shell is
  // fill-rate bound (1,350 shaded quads covering the viewport), so it must render
  // at the reduced ceiling *immediately* — not only after the PerformanceMonitor
  // notices the drop several seconds in. Layering both sources here also stops a
  // perf-incline callback from raising DPR back up while Mega is still mounted.
  const applyEffectiveDpr = useCallback(() => {
    const reduced = adaptiveReducedFXRef.current || megaReducedFXOverrideRef.current;
    setDpr(reduced ? [0.75, 1] : [1, 1.5]);
  }, []);
  const handlePerformanceDecline = useCallback(() => {
    adaptiveReducedFXRef.current = true;
    applyEffectiveDpr();
    setPerfReducedFX(true);
  }, [setPerfReducedFX, applyEffectiveDpr]);
  const handlePerformanceIncline = useCallback(() => {
    adaptiveReducedFXRef.current = false;
    applyEffectiveDpr();
    setPerfReducedFX(megaReducedFXOverrideRef.current);
  }, [setPerfReducedFX, applyEffectiveDpr]);
  const clearMegaReducedFXOverride = useCallback(() => {
    if (!megaReducedFXOverrideRef.current) return;
    megaReducedFXOverrideRef.current = false;
    applyEffectiveDpr();
    setPerfReducedFX(adaptiveReducedFXRef.current);
  }, [setPerfReducedFX, applyEffectiveDpr]);

  const { wormHealerMode, wormPhase, wormRideCamera } = useGameStore(useShallow((s) => ({
    wormHealerMode: s.wormHealerMode,
    wormPhase: s.wormPhase,
    wormRideCamera: usesWormRideCamera(s.settings),
  })));
  // Settings → Tunnel route reaches every WORM path builder; other modes keep the core route.
  useEffect(() => { setTunnelRouteMode(wormHealerMode ? settings?.wormTunnelRoute : 'core'); }, [wormHealerMode, settings?.wormTunnelRoute]);

  const wormholePhaseActive = wormHealerMode && wormRideCamera && (
    wormPhase === 'entering' || wormPhase === 'tunnel' || wormPhase === 'exiting'
  );
  // A tunnel ride rests the far-side window rather than removing it: the tunnel
  // camera takes over the view, but the window the player turned on stays put.
  const showAntipodalFrame = !showWelcome && !showMainMenu && !showSettings && !showHelp && showAntipodalPiP;

  // Page visibility — the shared Canvas parks its render loop while the app is
  // backgrounded (tab switched, screen off, another app on top). The scene is
  // live every frame it is on screen, so there is no reason to keep drawing it
  // when nobody can see it; ClockContinuity keeps the timeline intact.
  const [pageHidden, setPageHidden] = useState(false);
  useEffect(() => {
    const onVisibility = () => setPageHidden(document.visibilityState === 'hidden');
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Bottom sheet state for new nav bar
  const [sheetOpen, setSheetOpen] = useState(false);
  // Handed to the demo so its control tour can put away the Views / More sheet
  // it asked the player to open.
  const closeNavSheet = useCallback(() => setSheetOpen(false), []);
  const [sheetMode, setSheetMode] = useState('more'); // 'more' or 'views'

  // Cube mode selection + setup wizards
  const [showCubeModeSelect, setShowCubeModeSelect] = useState(false);
  const [showFreeplayWizard, setShowFreeplayWizard] = useState(false);
  const [showRandomWizard, setShowRandomWizard] = useState(false);
  const [showWormModeWizard, setShowWormModeWizard] = useState(false);
  const [wormEntryPage, setWormEntryPage] = useState('story');

  // Mobi intro — shown before any game mode goes live
  const [showMobiIntro, setShowMobiIntro] = useState(false);
  const [mobiLines, setMobiLines] = useState([]);
  const [mobiModeName, setMobiModeName] = useState('');
  const [mobiPreviewScene, setMobiPreviewScene] = useState(false);
  const [mobiIntroLoading, setMobiIntroLoading] = useState(false);
  const [mobiLoadToken, setMobiLoadToken] = useState(0);
  const [mobiSceneReadyToken, setMobiSceneReadyToken] = useState(0);
  const [mobiPortraitReadyToken, setMobiPortraitReadyToken] = useState(0);
  const pendingMobiAction = useRef(null);
  // These local screens precede wormHealerMode, so wormPaused cannot gate them.
  useRandomMode(showMobiIntro || showWormModeWizard || showRandomWizard);

  const launchWithMobi = useCallback((lines, modeName, postAction, { previewScene = false } = {}) => {
    setMobiLines(lines);
    setMobiModeName(modeName);
    setMobiPreviewScene(previewScene);
    setMobiIntroLoading(previewScene);
    if (previewScene) {
      setMobiLoadToken(t => t + 1);
      armSceneGate(modeName, { eager: true, z: Z.INTRO + 1 });
    }
    pendingMobiAction.current = postAction;
    setShowMobiIntro(true);
  }, [armSceneGate]);

  useEffect(() => {
    if (!showMobiIntro || !mobiPreviewScene) return undefined;
    let cancelled = false;
    preloadMobiPortrait().then(() => {
      if (!cancelled) setMobiPortraitReadyToken(mobiLoadToken);
    });
    return () => { cancelled = true; };
  }, [showMobiIntro, mobiPreviewScene, mobiLoadToken]);
  const revealMobiIntro = useCallback(() => setMobiIntroLoading(false), []);


  // Parity Store — hides main menu and freezes canvas while open
  const [showStore, setShowStore] = useState(false);
  const handleOpenStore = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setShowStore(true);
  }, []);

  // Mode select carousel — lifted to App level to prevent WebGL bleed-through
  const [showModeSelect, setShowModeSelect] = useState(false);

  // Coming Soon screen
  const [showComingSoon, setShowComingSoon] = useState(false);

  // Möbius Cubelet visualization
  const [showMobiusCubelet, setShowMobiusCubelet] = useState(false);

  // Disparity Mode — wizard, betting, countdown, solve sequence, bet resolution.
  const {
    showDisparityWizard, setShowDisparityWizard,
    showDisparityBetting, speedThresholdSec, disparityCountdown, chaosPreview, handleBetBack, handleChaosReplay,
    ignitionPicking, confirmIgnition, surpriseIgnition,
    handleDisparitySetupComplete, handleBetPlaced, handleBetSkipped,
    cancelDisparityRun, startDisparityGame,
  } = useDisparityGame({
    settings, setSettings, changeSize, reset,
    cancelShuffle, startAnimatedShuffle,
    setChaosLevel, setVisualMode, setFlipMode, setShowTunnels,
    launchWithMobi, mobiLines: MOBI_LINES_CHAOS,
  });

  // Demo mode — all state, handlers, and effects for the guided demo flow.
  const {
    demoMode, demoStep,
    demoColdOpenVisible, handleDemoColdOpenContinue,
    demoStepIntroVisible, demoTryVisible, demoForecastVisible, demoCoachCopy,
    handleDemoCoachCopySeen, demoHintStep,
    onTapFlipRef,
    handleStartDemo, handleDemoStepContinue, handleDemoSkipStep, advanceDemoStep,
    handleDemoReplay, handleDemoFreeplay, handleExitDemo,
    handleDemoForecastPick, handleDemoDisparityDismiss,
    demoShowcaseSubStep, handleDemoShowcaseNext,
    demoViewSpotlight, handleDemoViewSpotlightClick,
    demoFlipSpotlight, handleDemoFlipSpotlightSkip,
    demoTourIndex, handleDemoNavTap,
    demoCelebrationStep, dismissDemoCelebration, demoLaunchStep, demoRewardStamp, demoFlipProgress,
  } = useDemoMode({
    cancelShuffle, changeSize, setRotatedCubies, reset,
    cancelDisparityRun, startDisparityGame,
    startAnimatedShuffle, animatedShuffle,
    handleOpenStore, setShowFreeplayWizard,
    armSceneGate,
    closeNavSheet, navSheetOpen: sheetOpen,
  });

  const handleCloseStore = useCallback(() => {
    setShowStore(false);
    const store = useGameStore.getState();
    if (store.demoMode && store.demoStep === 'cosmetic-reward') {
      advanceDemoStep('cosmetic-reward');
      return;
    }
    store.setShowMainMenu(true);
  }, [advanceDemoStep]);

  // The demo's floating pills stand down while a full modal owns the screen.
  const wormPauseMenuOpen = useGameStore(s => s.wormPauseMenuOpen);
  const showDemoResults = useGameStore(s => s.showDisparityWinner);
  const demoChromeQuiet = showStore || showSettings || showHelp || wormPauseMenuOpen || !!demoRewardStamp;

  // Home during the demo is a real exit, not just a screen change: without this
  // the demo's overlays kept rendering over the main menu and its borrowed look
  // (neon / desert / topographic) stayed on the device.
  const handleHomeFromGame = useCallback(() => {
    if (useGameStore.getState().demoMode) handleExitDemo();
    // Stop a chaos launch in flight — the scramble, the first-strike pick, or the
    // countdown — so none of it can carry on behind the menu.
    cancelDisparityRun();
    // Mega Mode forces reduced effects up front; returning home must release
    // that override even if PerformanceMonitor is already at its max factor and
    // therefore never emits a later onIncline callback.
    if (useGameStore.getState().wormHealerMode) clearMegaReducedFXOverride();
    handleBackToMainMenu();
  }, [handleExitDemo, handleBackToMainMenu, clearMegaReducedFXOverride, cancelDisparityRun]);

  const handleGraphicsMenu = useCallback(() => {
    pendingMobiAction.current = null;
    setShowCubeModeSelect(false);
    setShowFreeplayWizard(false);
    setShowComingSoon(false);
    setShowMobiIntro(false);
    setMobiIntroLoading(false);
    setMobiPreviewScene(false);
    setSceneGateToken(0);
    setSceneGateEager(false);
    setShowWormModeWizard(false);
    setShowRandomWizard(false);
    setShowModeSelect(false);
    setShowStore(false);
    setShowMobiusCubelet(false);
    setShowWelcome(false);
    useGameStore.getState().setCaptureMode(false);
    cancelShuffle();
    handleHomeFromGame();
    useGameStore.setState(Object.fromEntries(MODAL_SURFACES.map(surface => [surface.flag, false])));
  }, [cancelShuffle, handleHomeFromGame, setShowWelcome]);

  // Warm lazy chunks, Mobi's portrait, and environment maps while the opening
  // animation plays, so nothing pops in late on slow connections. Delayed a
  // beat so it never competes with the critical boot path.
  useEffect(() => {
    const t = setTimeout(() => preloadAppAssets(), 1500);
    return () => clearTimeout(t);
  }, []);

  // ========================================================================
  // INTRO TIME — drives IntroBranch 3D content + WelcomeScreen DOM overlay
  // ========================================================================
  useEffect(() => {
    if (!showWelcome) return;
    let previous = performance.now();
    let elapsed = 0;
    let raf;
    const resetTick = () => { previous = performance.now(); };
    document.addEventListener('visibilitychange', resetTick);
    const tick = (now) => {
      if (!document.hidden) elapsed += Math.min(0.1, Math.max(0, (now - previous) / 1000));
      previous = now;
      setIntroTime(elapsed);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', resetTick);
    };
  }, [showWelcome]);

  // ========================================================================
  // EXPLOSION ANIMATION
  // ========================================================================
  const explosionTRef = useRef(0);
  useEffect(() => {
    if (wormHealerMode) return; // WORM pickup owns its simulation-driven expansion.
    if (exploded && explosionTRef.current >= 1) return;
    if (!exploded && explosionTRef.current <= 0) return;

    let raf;
    const animate = () => {
      setExplosionT((t) => {
        let next = t;
        if (exploded && t < 1) next = Math.min(1, t + 0.05);
        else if (!exploded && t > 0) next = Math.max(0, t - 0.05);
        explosionTRef.current = next;
        return next;
      });
      const curr = explosionTRef.current;
      if ((exploded && curr < 1) || (!exploded && curr > 0)) {
        raf = requestAnimationFrame(animate);
      }
    };
    raf = requestAnimationFrame(animate);
    return () => { if (raf) cancelAnimationFrame(raf); };
  }, [exploded, setExplosionT, wormHealerMode]);

  // Dismiss mobile touch hint after delay
  useEffect(() => {
    if (!showMobileTouchHint) return;
    const timer = setTimeout(() => markMobileHintShown(), 4500);
    return () => clearTimeout(timer);
  }, [showMobileTouchHint, markMobileHintShown]);

  // ========================================================================
  // HANDLERS
  // ========================================================================
  // Set once handleWormSetupComplete exists (it is declared further down).
  const firstRunLaunchRef = useRef(null);
  const handleWelcomeComplete = useCallback(() => {
    setShowWelcome(false);
    markIntroSeen();
    // A brand-new player skips the menu: the intro hands them straight to WORM
    // Story level 1, and the other modes open as they clear levels
    // (progression/modeUnlocks.js). Only ever once per save.
    if (useGameStore.getState().modeGate === 'new') {
      useGameStore.getState().setModeGate('gated');
      if (firstRunLaunchRef.current) {
        firstRunLaunchRef.current();
        return;
      }
    }
    // Play the portal animation even when the returning player's menu is cached.
    armSceneGate('Opening the cube…', { eager: true, z: 10000 });
    // Show main menu after intro (not tutorial).
    useGameStore.getState().setShowMainMenu(true);
  }, [setShowWelcome, markIntroSeen, armSceneGate]);

  // Main menu action handlers
  // Whether the pack chooser was opened from Flip Cube's path screen (its Back returns there).
  const packSelectFromCubeRef = useRef(false);
  const handleStartCampaign = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setShowCubeModeSelect(false);
    packSelectFromCubeRef.current = false;
    // Open the campaign chooser. Story used to jump straight into chapter 1, so
    // the chapter map (completion, stars, the locked ladder) was reachable only
    // from the in-game More sheet, and two shipped packs had no entry at all.
    useGameStore.getState().setShowPackSelect(true);
  }, []);

  const handleSelectPack = useCallback((packId) => {
    const st = useGameStore.getState();
    st.setActivePackId(packId);
    st.setShowPackSelect(false);

    // The Daily Descent is one puzzle, not a ladder, so it skips the chapter map
    // — a map holding a single card is a screen to click through, not a choice.
    // Registering first is what makes getLevel(DAILY_LEVEL_ID) resolve; it also
    // re-points the id if this session has been open since before midnight.
    if (packId === 'flip-puzzles') {
      setShowCubeModeSelect(false);
      st.setRandomMode(false);
      st.setWormHealerMode(false);
      st.clearLevel();
    }
    if (packId === DAILY_PACK_ID) {
      ensureDailyPack();
      handleLevelSelect(DAILY_LEVEL_ID);
      return;
    }

    st.setShowLevelSelect(true);
  }, [handleLevelSelect]);

  // The chapter map's back button returns to the chooser, not all the way out.
  const handleBackToPackSelect = useCallback(() => {
    const st = useGameStore.getState();
    st.setShowLevelSelect(false);
    if (st.activePackId === 'flip-puzzles') setShowCubeModeSelect(true);
    else st.setShowPackSelect(true);
  }, []);

  const handleMenuPlay = handleStartCampaign;
  const handleMenuCube = handleStartCampaign;

  const handleMenuFreeplay = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setShowCubeModeSelect(false);
    setShowFreeplayWizard(true);
  }, []);

  const handleMenuRandomMode = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setShowCubeModeSelect(false);
    setShowRandomWizard(true);
  }, []);

  const handleRandomWizardComplete = useCallback(({ backgroundTheme, projectiscopeDesign, cubeSize }) => {
    setShowRandomWizard(false);
    useGameStore.getState().setRandomMode(true);

    const newSettings = { ...settings, backgroundTheme, projectiscopeDesign: projectiscopeDesign ?? settings.projectiscopeDesign };
    setSettings(newSettings);
    useGameStore.getState().clearLevel();

    const targetSize = cubeSize || size;
    if (targetSize !== size) {
      changeSize(targetSize);
    } else {
      useGameStore.getState().setRotatedCubies(makeCubies(targetSize));
      useGameStore.getState().resetGame();
    }
    launchWithMobi(MOBI_LINES_RANDOM, 'RANDOM MODE', () => { animatedShuffle(); });
  }, [settings, setSettings, size, changeSize, animatedShuffle, launchWithMobi]);

  const handleRandomWizardCancel = useCallback(() => {
    setShowRandomWizard(false);
    useGameStore.getState().setShowMainMenu(true);
  }, []);

  const handleWizardComplete = useCallback((wizardSettings) => {
    setShowFreeplayWizard(false);
    useGameStore.getState().setRandomMode(false);
    // Build manifoldStyles — explicit per-face overrides take precedence.
    // Treat 'random' as unset: a per-face entry of 'random' is not a real style key
    // and would reach the renderer as an unknown style (renders as solid).  This can
    // happen if a stale perFaceStyles object was seeded from a 'random' global style.
    const manifoldStyles = resolveWizardTileStyles(wizardSettings);

    const newSettings = {
      ...settings,
      flipRelapse: wizardSettings.flipRelapse ?? false,
      colorScheme: wizardSettings.colorScheme,
      backgroundTheme: wizardSettings.backgroundTheme,
      projectiscopeDesign: wizardSettings.projectiscopeDesign ?? settings.projectiscopeDesign,
      manifoldStyles,
      biomeMode: { enabled: false, faceAssignment: null },
    };
    if (wizardSettings.customColors) {
      newSettings.customColors = wizardSettings.customColors;
    }

    setSettings(newSettings);
    useGameStore.getState().clearLevel();

    const targetSize = wizardSettings.cubeSize || size;
    if (targetSize !== size) {
      changeSize(targetSize); // resets to solved; by the time postAction fires size is updated
    } else {
      useGameStore.getState().setRotatedCubies(makeCubies(targetSize));
      useGameStore.getState().resetGame();
    }
    // Cube is solved while MOBI intro plays; scramble fires when player taps through.
    useGameStore.setState({ flipFreeplay: true });
    launchWithMobi(MOBI_LINES_FREEPLAY, 'FLIP CUBE', () => { animatedShuffle(); });
  }, [settings, setSettings, animatedShuffle, size, changeSize, launchWithMobi]);

  const handleWizardCancel = useCallback(() => {
    setShowFreeplayWizard(false);
    useGameStore.getState().setShowMainMenu(true);
  }, []);

  const handleMenuSettings = useCallback(() => {
    setShowSettings(true);
  }, [setShowSettings]);

  const handleMenuDisparity = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setShowCubeModeSelect(false);
    setShowDisparityWizard(true);
  }, [setShowDisparityWizard]);

  const handleCubeModeBack = useCallback(() => {
    setShowCubeModeSelect(false);
    useGameStore.getState().setShowMainMenu(true);
  }, []);

  // Flip Cube's path screen opens the pack chooser (the puzzle campaigns and the
  // Daily Descent), which used to be reachable only from inside Teach; its Back
  // then returns to that screen rather than all the way to the menu.
  const handleCubeModePacks = useCallback(() => {
    packSelectFromCubeRef.current = true;
    setShowCubeModeSelect(false);
    useGameStore.getState().setShowPackSelect(true);
  }, []);
  const handlePackSelectBack = useCallback(() => {
    if (!packSelectFromCubeRef.current) { handleHomeFromGame(); return; }
    packSelectFromCubeRef.current = false;
    useGameStore.getState().setShowPackSelect(false);
    setShowCubeModeSelect(true);
  }, [handleHomeFromGame]);

  const handleMenuTeach = useCallback(() => {
    const state = useGameStore.getState();
    state.setShowMainMenu(false);
    setShowCubeModeSelect(false);
    state.clearLevel();
    cancelShuffle();
    state.resetGame();
    state.setRandomMode(false);
    state.setWormHealerMode(false);
    state.setFlipMode(false);
    state.setVisualMode('classic');
    state.setHollowMode(false);
    state.setShowTunnels(false);
    state.setSize(3);
    teachMode.enterTeachMode({ course: true });
  }, [cancelShuffle, teachMode]);

  const handleMenuWormHealer = useCallback(() => {
    setWormEntryPage('story');
    useGameStore.getState().setShowMainMenu(false);
    setShowWormModeWizard(true);
  }, []);

  const handleWormSetupComplete = useCallback((wizardSettings) => {
    const chapterLevel = storyLevel(wizardSettings.storyLevel);
    if (wizardSettings.storyLevel && !storyUnlocked(useGameStore.getState().playerProgress, wizardSettings.storyLevel)) return;
    setShowWormModeWizard(false);

    // Retire the previous run before showing the next level behind Mobi. In
    // particular, Story's Next Level can arrive with the old worm/camera mounted.
    // Do this before applying the new look: teardown restores the player's style.
    cancelDisparityRun();
    useGameStore.getState().clearDisparityGame();
    useGameStore.getState().clearLevel();

    // Apply visual settings immediately so the game scene shows the user's
    // chosen background and cube behind the Mobi intro overlay.
    const manifoldStyles = resolveWizardTileStyles(wizardSettings);

    const newSettings = {
      ...settings,
      colorScheme: wizardSettings.colorScheme,
      backgroundTheme: wizardSettings.backgroundTheme,
      projectiscopeDesign: wizardSettings.projectiscopeDesign ?? settings.projectiscopeDesign,
      manifoldStyles,
      biomeMode: { enabled: false, faceAssignment: null },
      wormEnemiesEnabled: chapterLevel ? settings.wormEnemiesEnabled : wizardSettings.wormEnemiesEnabled !== false,
    };
    if (wizardSettings.customColors) newSettings.customColors = wizardSettings.customColors;
    if (chapterLevel) useGameStore.getState().applyWormStoryLook(chapterLevel.id);
    else setSettings(newSettings);

    // Switch to game scene (showMainMenu already false), reset cube so it's
    // visible and styled before the worm gameplay starts.
    // Mega Mode is the dedicated 15×15 Worm preset. Keep the explicit mode flag
    // authoritative so future wizard changes cannot accidentally launch it on
    // the last ordinary slider value.
    const targetSize = chapterLevel ? (chapterLevel.cubeSize ?? 5)
      : wizardSettings.megaMode ? 15 : (wizardSettings.cubeSize || 3);
    // Establish the Mega quality tier before mounting the new cube. Waiting for
    // Mobi completion means the entire intro pays for full-size effects, and New
    // Game can re-enter the wizard with size 15 still mounted.
    megaReducedFXOverrideRef.current = !!wizardSettings.megaMode;
    applyEffectiveDpr();
    useGameStore.getState().setPerfReducedFX(
      adaptiveReducedFXRef.current || megaReducedFXOverrideRef.current
    );
    // Abandon any turn still in flight from the last run before the board resets.
    cancelShuffle();
    if (targetSize !== size) {
      changeSize(targetSize);
    } else {
      reset();
    }

    const wormParams = {
      wormSpeed: wizardSettings.wormSpeed ?? 2.0,
      wormOrbCount: scaledWormOrbCount(wizardSettings.wormOrbCount ?? 10, targetSize),
      wormholeInterval: wizardSettings.wormholeInterval ?? 10,
      wormColor: wizardSettings.wormColor ?? '#33ff66',
    };
    const replay = !!chapterLevel && storyStars(useGameStore.getState().playerProgress, chapterLevel.id) > 0;
    launchWithMobi(chapterLevel ? storyLaunchLines(chapterLevel, { replay, character: useGameStore.getState().wormCharacter }) : MOBI_LINES_WORM, chapterLevel ? `STORY · ${chapterLevel.title}` : 'WORM FREE PLAY', () => {
      vibrate([50, 30, 100]);
      // A 15×15 shell contains 1,178 rendered cubelets. Start it in the lighter
      // effects tier immediately instead of waiting for the frame monitor to
      // notice the drop and react several seconds into play.
      // Mega owns this forced quality override. Clear it just as explicitly for
      // ordinary Worm runs so leaving a 15×15 session cannot strand the rest of
      // the app without shadows and volume effects.
      useGameStore.getState().setPerfReducedFX(!!wizardSettings.megaMode);
      useGameStore.getState().initWormMode(
        undefined, undefined,
        wormParams.wormSpeed,
        wormParams.wormOrbCount,
        wormParams.wormholeInterval,
        wormParams.wormColor,
        !!wizardSettings.wormCombatMode,
        wizardSettings.wormEnemiesEnabled !== false,
        chapterLevel?.id ?? null
      );
    }, { previewScene: true });
  }, [settings, setSettings, reset, size, changeSize, cancelDisparityRun, launchWithMobi, applyEffectiveDpr, cancelShuffle]);

  const handleMobiIntroComplete = useCallback(() => {
    setShowMobiIntro(false);
    const action = pendingMobiAction.current;
    pendingMobiAction.current = null;
    action?.();
    // WORM already loaded behind the cover before Mobi appeared. Only modes
    // whose scene was deferred until dismissal need a loading gate here.
    if (!mobiPreviewScene) armSceneGate(mobiModeName || 'Loading');
  }, [armSceneGate, mobiModeName, mobiPreviewScene]);

  const handleWormWizardCancel = useCallback(() => {
    clearMegaReducedFXOverride();
    setShowWormModeWizard(false);
    setShowModeSelect(true);
    useGameStore.getState().setShowMainMenu(true);
  }, [clearMegaReducedFXOverride]);

  const handleWormChallenges = useCallback(() => {
    clearMegaReducedFXOverride();
    setShowWormModeWizard(false);
    setShowModeSelect(false);
    handleStartDemo('challenges');
  }, [clearMegaReducedFXOverride, handleStartDemo]);

  const handleWormRetry = useCallback(() => {
    useGameStore.getState().clearLevel();
    const wormState = useGameStore.getState();
    // A death by slice usually leaves the killing turn still in flight. Abandon it
    // first: left alone it kept the Story board from restaging (the run reset waits
    // out a live turn) and then committed its quarter turn onto the fresh cube.
    cancelShuffle();
    // Clear the old board before run subscribers start the new scramble.
    // reset() also clears XP, so it must precede the new run's initialization.
    reset();
    // The player has just watched the full scramble and arrival: get them back in.
    requestQuickStart();
    wormState.initWormMode(undefined, undefined, null, null, null, null, wormState.wormCombatMode, wormState.wormEnemiesEnabled, wormState.wormStoryLevel);
  }, [reset, cancelShuffle]);

  const handleWormNewGame = useCallback(() => {
    setWormEntryPage(useGameStore.getState().wormStoryLevel ? 'story' : 'free');
    clearMegaReducedFXOverride();
    useGameStore.getState().clearDisparityGame();
    useGameStore.getState().setShowMainMenu(false);
    setShowWormModeWizard(true);
  }, [clearMegaReducedFXOverride]);

  firstRunLaunchRef.current = () => {
    const s = useGameStore.getState();
    // The intro ends over the menu (the store starts with it up): take it down, as
    // every other launch does before handleWormSetupComplete, or the canvas keeps
    // the menu scene, the run never mounts and Story 1 waits on "Loading…" under
    // the menu's PLAY key.
    s.setShowMainMenu(false);
    handleWormSetupComplete({ ...s.settings, perFaceStyles: s.settings.manifoldStyles, ...storyLaunchSettings(storyLevel(1)) });
  };

  // The main menu's Continue key: straight into the next unplayed Story level.
  const handleMenuContinue = useCallback(id => {
    const s = useGameStore.getState();
    if (!storyUnlocked(s.playerProgress, id)) return;
    setWormEntryPage('story');
    s.setShowMainMenu(false);
    handleWormSetupComplete({ ...s.settings, perFaceStyles: s.settings.manifoldStyles, ...storyLaunchSettings(storyLevel(id)) });
  }, [handleWormSetupComplete]);

  const handleWormStoryNext = useCallback(() => {
    const s = useGameStore.getState();
    const id = (s.wormStoryResult?.levelId ?? 0) + 1;
    if (!s.wormStoryResult || !storyUnlocked(s.playerProgress, id)) return;
    handleWormSetupComplete({ ...s.settings, perFaceStyles: s.settings.manifoldStyles, ...storyLaunchSettings(storyLevel(id)) });
  }, [handleWormSetupComplete]);

  const handleMenuComingSoon = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setShowComingSoon(true);
  }, []);

  const handleMenuMobiusCubelet = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setShowMobiusCubelet(true);
  }, []);

  const handleMenuBiome = useCallback(() => {
    useGameStore.getState().setShowMainMenu(false);
    setSettings({
      ...settings,
      biomeMode: { enabled: true, faceAssignment: null },
      manifoldStyles: resolveBiomeManifoldStyles(null),
      colorScheme: 'biome',
    });
    useGameStore.getState().clearLevel();
    useGameStore.getState().resetGame();
    useGameStore.getState().setHasShuffled(true, 0);
    launchWithMobi(MOBI_LINES_BIOME, 'BIOME MODE', () => {});
  }, [settings, setSettings, launchWithMobi]);

  const closeTutorial = useCallback(() => {
    setShowTutorial(false);
    markTutorialDone();
  }, [setShowTutorial, markTutorialDone]);

  const onTapFlip = useCallback((pos, dirKey) => {
    const s = useGameStore.getState();
    if (s.teachCourseActive || selectChaosFlipLocked(s)) return;
    flipSticker(pos, dirKey);
  }, [flipSticker]);
  onTapFlipRef.current = onTapFlip;

  const onFlipWaveComplete = useCallback(() => {
    setFlipWaveOrigins([]);
  }, [setFlipWaveOrigins]);

  const handleSelectTile = useCallback((pos, dirKey) => {
    const newCursor = cubePosToCursor(pos, dirKey);
    useGameStore.getState().setCursor(newCursor);
    setShowCursor(true);

    // Mobile explore flow: keep direct swipe-to-rotate behavior without
    // opening the directional rotation selector popup on tap.
    if (isMobile) return;

    setSelectedTileForRotation({ pos, dirKey, cursor: newCursor });
  }, [cubePosToCursor, setShowCursor, setSelectedTileForRotation]);

  // Face rotation handlers
  const handleFaceRotationMode = useCallback((target) => {
    setFaceRotationTarget(target);
  }, [setFaceRotationTarget]);

  const handleFaceRotate = useCallback((direction) => {
    if (useGameStore.getState().wormHealerMode) return;
    if (!faceRotationTarget) return;
    const { pos, dirKey } = faceRotationTarget;
    const dir = direction === 'cw' ? -1 : 1;

    let axis, sliceIndex;
    switch (dirKey) {
      case 'PZ': case 'NZ': axis = 'depth'; sliceIndex = pos.z; break;
      case 'PX': case 'NX': axis = 'col'; sliceIndex = pos.x; break;
      case 'PY': case 'NY': axis = 'row'; sliceIndex = pos.y; break;
      default: return;
    }

    let adjustedDir = dir;
    if (dirKey === 'NZ' || dirKey === 'NX' || dirKey === 'NY') {
      adjustedDir = -dir;
    }

    startAnimation(axis, adjustedDir, sliceIndex);
    setFaceRotationTarget(null);
  }, [faceRotationTarget, startAnimation, setFaceRotationTarget]);

  // Tile rotation handlers
  const handleTileRotation = useCallback((direction) => {
    if (useGameStore.getState().wormHealerMode) return;
    if (!selectedTileForRotation) return;
    const { cursor: cur } = selectedTileForRotation;
    const { face } = cur;
    const pos = cursorToCubePos(cur);

    const directionMap = {
      up: { PZ: ['col', -1], NZ: ['col', 1], PX: ['depth', 1], NX: ['depth', -1], PY: ['depth', -1], NY: ['depth', 1] },
      down: { PZ: ['col', 1], NZ: ['col', -1], PX: ['depth', -1], NX: ['depth', 1], PY: ['depth', 1], NY: ['depth', -1] },
      left: { PZ: ['row', -1], NZ: ['row', -1], PX: ['row', -1], NX: ['row', -1], PY: ['col', -1], NY: ['col', 1] },
      right: { PZ: ['row', 1], NZ: ['row', 1], PX: ['row', 1], NX: ['row', 1], PY: ['col', 1], NY: ['col', -1] },
    };

    const [axis, dir] = directionMap[direction]?.[face] || [];
    if (axis && dir !== undefined) {
      onMove(axis, dir, pos);
    }
    setSelectedTileForRotation(null);
  }, [selectedTileForRotation, cursorToCubePos, onMove, setSelectedTileForRotation]);

  const handleTileFaceRotation = useCallback((direction) => {
    if (useGameStore.getState().wormHealerMode) return;
    if (!selectedTileForRotation) return;
    const { cursor: cur } = selectedTileForRotation;
    const { face } = cur;
    const pos = cursorToCubePos(cur);
    const dir = direction === 'cw' ? -1 : 1;

    let axis;
    switch (face) {
      case 'PZ': case 'NZ': axis = 'depth'; break;
      case 'PX': case 'NX': axis = 'col'; break;
      case 'PY': case 'NY': axis = 'row'; break;
    }

    let adjustedDir = dir;
    if (face === 'NZ' || face === 'NX' || face === 'NY') {
      adjustedDir = -dir;
    }

    if (axis) {
      const sliceIndex = axis === 'col' ? pos.x : axis === 'row' ? pos.y : pos.z;
      startAnimation(axis, adjustedDir, sliceIndex);
    }
    setSelectedTileForRotation(null);
  }, [selectedTileForRotation, cursorToCubePos, startAnimation, setSelectedTileForRotation]);


  // Level-specific shuffle
  const shuffleForLevel = useCallback(() => {
    // Cancel any animated shuffle still playing from a previous game session.
    cancelShuffle();
    const levelSize = currentLevelData?.cubeSize || size;
    // Staging rules live in levels/levelStaging.js — see the note there on why a
    // level that authors its own setup is never randomised on top.
    const openingTurns = currentLevelData?.scoring === 'flips' ? currentLevelData.scrambleSequence : null;
    const setup = openingTurns?.length ? { ...currentLevelData, scrambleSequence: [] } : currentLevelData;
    const state = buildLevelStartState(setup, levelSize, { levelNumber: currentLevel });
    setRotatedCubies(state);
    // Save the level's chaos setting before resetGame() wipes it.
    const savedChaosLevel = currentLevelData?.chaosLevel ?? 0;
    useGameStore.getState().resetGame();
    clearRefractory();
    if (savedChaosLevel > 0) useGameStore.getState().setChaosLevel(savedChaosLevel);
    const ready = () => useGameStore.getState().setHasShuffled(true);
    if (openingTurns?.length) startAnimatedShuffle(openingTurns, ready);
    else ready();
  }, [cancelShuffle, currentLevelData, currentLevel, size, setRotatedCubies, startAnimatedShuffle]);

  // Scramble a chapter that opened without a briefing. Keyed on the token alone
  // so a later shuffleForLevel identity change cannot re-scramble mid-play.
  useEffect(() => {
    if (briefingSkipToken === 0) return;
    shuffleForLevel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [briefingSkipToken]);

  // Tutorial close handler
  const handleTutorialClose = useCallback(() => {
    levelTutorialClose();
    shuffleForLevel();
  }, [levelTutorialClose, shuffleForLevel]);

  // The rule itself lives in levels/completion.js so it is testable and has one
  // home; every exit from the victory screen goes through this.
  const recordCompletion = useCallback(() => {
    // The demo solves cubes on the player's behalf as part of its tour, so it
    // must never pay out.
    const live = useGameStore.getState();
    if (currentLevelData?.scoring === 'flips' && live.flipRun.completion) return;
    const enabled = !live.demoMode;
    const earn = (amount) => useGameStore.getState().earnCoins(amount);

    if (!currentLevel) {
      // A Freeplay / Random solve — no level behind it, but still the one thing
      // those modes are for. Paid once per cube size (see levels/rewards.js).
      recordFreeplaySolve({ size, earn, enabled });
      return;
    }

    recordLevelCompletion({
      levelId: currentLevel,
      levelData: currentLevelData,
      stats: { moves, time: useGameStore.getState().gameTime, ...(currentLevelData?.scoring === 'flips' && { flips: useGameStore.getState().flipRun.flips }) },
      earn,
      dailyReward: EARN_DAILY_CHALLENGE,
      enabled,
    });
  }, [currentLevel, currentLevelData, moves, size]);

  // Victory handlers
  const handleVictoryContinue = useCallback(() => {
    recordCompletion();
    setVictory(null);
    if (currentLevelData?.scoring === 'flips') {
      const state = useGameStore.getState();
      state.setHasShuffled(false);
      state.setShowNetPanel(false);
      state.clearLevel();
      state.setShowLevelSelect(true);
    }
  }, [recordCompletion, setVictory, currentLevelData]);

  const handleVictoryNewGame = useCallback(() => {
    recordCompletion();
    setVictory(null);
    if (currentLevelData) shuffleForLevel();
    else animatedShuffle();
  }, [recordCompletion, currentLevelData, setVictory, shuffleForLevel, animatedShuffle]);

  const handleNextLevel = useCallback(() => {
    recordCompletion();
    levelHandleNextLevel();
    setVictory(null);
  }, [recordCompletion, levelHandleNextLevel, setVictory]);

  // Leaving a solved level for the menu is still finishing it. This used to
  // clear the victory and walk out without recording anything, so a player who
  // solved a chapter and hit Main Menu lost the completion, its stars and the
  // level it unlocked — and, once the daily existed, the streak and its purse
  // too. Every exit from the victory screen records first.
  // Routes through handleHomeFromGame, the same exit UILayer's other Main Menu
  // buttons use, so leaving also unwinds demo mode and the Mega Mode FX override.
  const handleVictoryMainMenu = useCallback(() => {
    recordCompletion();
    setVictory(null);
    handleHomeFromGame();
  }, [recordCompletion, setVictory, handleHomeFromGame]);

  // Dev console handlers
  const handlePreset = useCallback((presetId) => {
    let state = makeCubies(size);
    let moveCount = 0;

    const applyRandomMoves = (count) => {
      for (let i = 0; i < count; i++) {
        const ax = ['row', 'col', 'depth'][Math.floor(Math.random() * 3)];
        const slice = Math.floor(Math.random() * size);
        const dir = Math.random() > 0.5 ? 1 : -1;
        state = rotateAlignedSlice(state, size, ax, slice, dir);
      }
      return count;
    };

    switch (presetId) {
      case 'solved': break;
      case 'near-solved': moveCount = applyRandomMoves(3); break;
      case 'scrambled-10': moveCount = applyRandomMoves(10); break;
      case 'scrambled-25': moveCount = applyRandomMoves(25); break;
      case 'scrambled-50': moveCount = applyRandomMoves(50); break;
      default: break;
    }

    setRotatedCubies(state);
    useGameStore.getState().setMoves(moveCount);
    useGameStore.getState().clearHistory();
    useGameStore.getState().setHasShuffled(true, moveCount);
    useGameStore.getState().markXpAssisted();
  }, [size, setRotatedCubies]);

  const handleInstantChaos = useCallback((targetDisparity) => {
    const totalStickers = size * size * 6;
    const targetFlips = Math.floor((totalStickers * targetDisparity) / 100);
    if (targetFlips <= 0) return;

    // Precompute every valid edge sticker position once.
    // The old approach probed random (x,y,z,dir) tuples and retried on misses,
    // which was O(rejects * targetFlips) iterations with no upper bound.
    const candidates = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        for (let z = 0; z < size; z++) {
          const checks = [
            ['PX', x === size - 1], ['NX', x === 0],
            ['PY', y === size - 1], ['NY', y === 0],
            ['PZ', z === size - 1], ['NZ', z === 0],
          ];
          for (const [dirKey, isEdge] of checks) {
            if (isEdge) candidates.push({ x, y, z, dirKey });
          }
        }
      }
    }

    // Fisher-Yates shuffle — unbiased no-replacement sampling
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = candidates[i]; candidates[i] = candidates[j]; candidates[j] = tmp;
    }

    // Build the manifold map once before the loop.
    // The map is keyed by origPos/origDir, which never mutate during sticker flips
    // (only `curr` and `flips` change).  Rebuilding it per flip was O(size³) wasted
    // work — on a 5×5 at 80 % disparity that was 120 full O(N³) scans.
    let state = cubies;
    const manifoldMap = getManifoldMap(state, size, useGameStore.getState().rotationEpoch);

    const count = Math.min(targetFlips, candidates.length);
    for (let i = 0; i < count; i++) {
      const { x, y, z, dirKey } = candidates[i];
      state = flipStickerPair(state, size, x, y, z, dirKey, manifoldMap);
    }

    setCubies(state);
    useGameStore.getState().setHasShuffled(true, count);
    useGameStore.getState().markXpAssisted();
  }, [cubies, size, setCubies]);

  const handleSaveState = useCallback(() => {
    setSavedCubeState({
      // structuredClone, not a JSON round-trip: same deep copy without
      // serialising the whole 7×7 cube to a string and reparsing it, and it
      // survives values (Map, typed arrays, undefined) that JSON silently drops
      // if the cubie shape ever grows past plain numbers.
      cubies: structuredClone(cubies),
      moves,
      size,
      timestamp: Date.now()
    });
    alert('State saved! Use Ctrl+L to load it back.');
  }, [cubies, moves, size, setSavedCubeState]);

  const handleLoadState = useCallback(() => {
    if (!savedCubeState) return;
    if (savedCubeState.size !== size) {
      alert(`Saved state is for ${savedCubeState.size}×${savedCubeState.size} cube.`);
      return;
    }
    useGameStore.getState().markXpAssisted();
    setRotatedCubies(savedCubeState.cubies);
    useGameStore.getState().setMoves(savedCubeState.moves);
    useGameStore.getState().clearHistory();
  }, [savedCubeState, size, setRotatedCubies]);

  // ========================================================================
  // KEYBOARD HANDLER — consolidated via useKeyboardControls hook
  // ========================================================================
  // Wraps reset() to also cancel any in-flight disparity countdown and clear the
  // first-flip gate.  Without this, resetting mid-countdown lets the timeout fire
  // after ~3 s and silently restart chaos on the freshly-solved cube.
  const handleReset = useCallback(() => {
    if (currentLevelData?.scoring === 'flips') { shuffleForLevel(); return; }
    reset();
    cancelDisparityRun();
    // reset() calls resetGame() which clears chaosLevel. Re-apply the level's
    // configured chaos so the mode stays active after a keyboard/button reset.
    const savedChaosLevel = currentLevelData?.chaosLevel ?? 0;
    if (savedChaosLevel > 0) useGameStore.getState().setChaosLevel(savedChaosLevel);
  }, [reset, cancelDisparityRun, currentLevelData, shuffleForLevel]);

  // Surfaces that own the screen but live in App's local state rather than the
  // store, so selectCubeInputBlocked cannot see them.
  const keyboardDisabled = teachMode.courseActive || showStore || showModeSelect || showCubeModeSelect || showComingSoon
    || showMobiusCubelet || showMobiIntro
    || showFreeplayWizard || showRandomWizard || showWormModeWizard
    || showDisparityWizard || showDisparityBetting;

  useParityDecay(keyboardDisabled || pageHidden || sheetOpen || wormPauseMenuOpen || teachMode.active);

  const { performCursorRotation } = useKeyboardControls({
    onMove,
    onFlip: onTapFlip,
    onUndo: undo,
    onReset: handleReset,
    onShuffle: currentLevelData?.scoring === 'flips' ? shuffleForLevel : animatedShuffle,
    onSaveState: handleSaveState,
    onLoadState: handleLoadState,
    onLevelJump: handleLevelSelect,
    disabled: keyboardDisabled,
  });


  // ========================================================================
  // RENDER
  // ========================================================================
  // Size 15 is installed before the Mobi overlay opens, so this distance also
  // has to frame Mega Mode during its intro rather than falling back to the 3×3
  // camera position. Mobile needs extra room for its narrower portrait viewport.
  // Step three needs room for nine raised pairs plus its task card. A distinct
  // distance also resets any close zoom carried over from Meet the Twins.
  const shortChallengeCourse = useGameStore(s => s.demoMode && s.demoWormCourse === 'challenges');
  const demoFlipZoom = demoMode && demoStep === 'flip-gateway' ? 1.3 : 1;
  const cameraZ = ((isMobile
    ? { 2: 10, 3: 14, 4: 20, 5: 30, 6: 42, 7: 54, 8: 62, 9: 70, 10: 78, 15: 116 }
    : { 2: 8, 3: 11, 4: 16, 5: 24, 6: 34, 7: 44, 8: 50, 9: 57, 10: 63, 15: 94 }
  )[size] || 11) * demoFlipZoom;
  const prefersReducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const introPerformanceMode = isMobile || prefersReducedMotion;


  return (
    <div className={`full-screen${settings.backgroundTheme === 'dark' ? ' bg-dark' : settings.backgroundTheme === 'midnight' ? ' bg-midnight' : ''}${randomShaking ? ' random-shake' : ''}`}>
      <CaptureController />
      <CaptureChrome>
      {/* WORM prepares the scene and portrait under this cover, then reveals
          Mobi over the finished backdrop as the cover dissolves. */}
      {!graphicsFailed && <SceneLoadingGate armToken={sceneGateToken} label={sceneGateLabel} eager={sceneGateEager}
        style={{ zIndex: sceneGateZ }}
        ready={!mobiIntroLoading || (mobiSceneReadyToken === mobiLoadToken && mobiPortraitReadyToken === mobiLoadToken)}
        onReveal={mobiIntroLoading ? revealMobiIntro : undefined} />}
      <ScreenTransition show={showTutorial && !showWelcome}>
        <Suspense fallback={<LoadingScreen message="Loading guide" />}><Tutorial onClose={closeTutorial} onMainMenu={() => { closeTutorial(); handleBackToMainMenu(); }} /></Suspense>
      </ScreenTransition>
      {showModeSelect && !showSettings && (
        <Suspense fallback={null}>
          <ModeCarousel
            onBack={() => setShowModeSelect(false)}
            onSettings={handleMenuSettings}
            onCubeSelect={() => { setShowModeSelect(false); handleMenuTeach(); }}
            onWormSelect={() => { setShowModeSelect(false); handleMenuWormHealer(); }}
            onChaos={() => { setShowModeSelect(false); handleMenuDisparity(); }}
            onFreeplay={() => { setShowModeSelect(false); useGameStore.getState().setShowMainMenu(false); setShowCubeModeSelect(true); }}
            onRandom={() => { setShowModeSelect(false); handleMenuRandomMode(); }}
            onStore={() => { setShowModeSelect(false); handleOpenStore(); }}
            onComingSoon={() => { setShowModeSelect(false); handleMenuComingSoon(); }}
            // "How to Play" opens the actual How to Play reference, not Teach
            // Mode — Teach is a solver trainer and gets its own pill below.
            onHowToPlay={() => { setShowModeSelect(false); useGameStore.getState().setShowHelp(true); }}
            onLearnToSolve={() => { setShowModeSelect(false); handleMenuTeach(); }}
          />
        </Suspense>
      )}

      </CaptureChrome>
      {/* Single persistent Canvas — never unmounts, eliminates context loss on intro→game.
          Also renders the main-menu cube scene so there is never a second WebGL context.
          Stays VISIBLE while the mode selector is open: the carousel is a transparent
          overlay and the live menu cube (rotating to the active mode's face) is its
          centerpiece. The carousel deliberately avoids CSS transforms on positioned
          elements so the old mobile-Chrome compositor bleed-through cannot recur. */}
      <GraphicsRecovery isMenu={showMainMenu} onFailure={() => setGraphicsFailed(true)}
        onRetry={() => { setGraphicsFailed(false); useGameStore.setState({ stickerHealAnims: {} }); }} onMenu={handleGraphicsMenu}>
      {onGraphicsFailure => (
      <div className="canvas-container" onContextMenu={(e) => e.preventDefault()}>
        <Canvas
          camera={{ position: (showWelcome || showMainMenu) ? [0, 3, 12] : [0, 0, cameraZ], fov: DEFAULT_CAMERA_FOV }}
          dpr={dpr}
          gl={{ powerPreference: 'high-performance', antialias: true }}
          shadows
          frameloop={pageHidden ? 'never' : 'always'}
        >
          <GraphicsContextMonitor onFailure={onGraphicsFailure} />
          <PerformanceMonitor
            onDecline={handlePerformanceDecline}
            onIncline={handlePerformanceIncline}
          />
          <ClockContinuity paused={pageHidden} />
          <CameraManager showWelcome={showWelcome} showMainMenu={showMainMenu} cameraZ={cameraZ}
            previewScene={showMobiIntro && mobiPreviewScene}
            hero={!showMainMenu && !demoMode && !teachMode.active && !wormHealerMode} />
          <TilePreviewHost />
          <DirectWormPreviewHost />
          {showWelcome ? (
            <IntroBranch
              time={introTime}
              onComplete={handleWelcomeComplete}
              reducedMotion={prefersReducedMotion}
              performanceMode={introPerformanceMode}
            />
          ) : showMainMenu ? (
            // Stop the cube/worm animation when a full-screen overlay covers the menu
            showSettings ? <color attach="background" args={['#000005']} /> : (
              <MenuScene onCubeClick={handleMenuTeach} background={menuBackground} />
            )
          ) : (showMobiIntro && !mobiPreviewScene) || showWormModeWizard ? (
            // WORM stages its cube/look before Mobi and starts gameplay only
            // on dismissal. Other intros retain deferred scene compilation.
            <color attach="background" args={['#000005']} />
          ) : (
            <Suspense fallback={null}>
              <GameScene
                readyToken={showMobiIntro && mobiPreviewScene ? mobiLoadToken : 0}
                onReady={setMobiSceneReadyToken}
                onMove={onMove}
                onTapFlip={onTapFlip}
                onAnimComplete={handleAnimComplete}
                onCascadeComplete={onCascadeComplete}
                onSelectTile={handleSelectTile}
                onClearTileSelection={() => setSelectedTileForRotation(null)}
                onFlipWaveComplete={onFlipWaveComplete}
                onFaceRotationMode={handleFaceRotationMode}
                animState={animState}
                manifoldMap={manifoldMap}
                teachModeActive={teachMode.active}
                layerHighlight={teachMode.layerHighlight}
                onHeal={healSticker}
                onRotate={startAnimation}
                onAnimatedShuffle={startAnimatedShuffle}
                showAntipodalPiP={showAntipodalPiP}
              />
            </Suspense>
          )}
        </Canvas>
      </div>
      )}
      </GraphicsRecovery>

      <CaptureChrome>
      <AntipodalCameraPanel active={showAntipodalFrame} resting={wormholePhaseActive} />

      {/* Welcome DOM overlay — transparent background, Canvas shows through */}
      {showWelcome && (
        <WelcomeScreen onEnter={handleWelcomeComplete} introTime={introTime} reducedMotion={prefersReducedMotion} />
      )}

      {!showWelcome && (
        <Suspense fallback={null}>
          <UILayer
            metrics={metrics}
            resolvedColors={resolvedColors}
            faceTextures={faceTextures}
            faceImages={faceImages}
            settings={settings}
            chaosMode={chaosMode}
            chaosLevel={chaosLevel}
            cascades={cascades}
            autoRotateEnabled={autoRotateEnabled}
            upcomingRotation={upcomingRotation}
            moveHistory={moveHistory}
            undo={undo}
            canUndo={canUndo}
            victory={victory}
            moves={moves}
            currentLevel={currentLevel}
            currentLevelData={currentLevelData}
            hasNextLevel={hasNextLevel}
            teachMode={teachMode}
            performCursorRotation={performCursorRotation}
            ui={{
              sheetOpen, setSheetOpen, sheetMode, setSheetMode,
              showFreeplayWizard, showRandomWizard, showWormModeWizard, wormEntryPage, showCubeModeSelect,
              showModeSelect,
              showMobiIntro, mobiLines, mobiModeName, mobiPreviewScene, mobiIntroLoading,
              showDisparityWizard, setShowDisparityWizard,
              showDisparityBetting,
              disparityCountdown,
              ignitionPicking, onIgnitionConfirm: confirmIgnition, onIgnitionSurprise: surpriseIgnition,
              showAntipodalPiP, onToggleAntipodalPiP: toggleAntipodalPiP,
              showComingSoon, onCloseComingSoon: () => { setShowComingSoon(false); useGameStore.getState().setShowMainMenu(true); },
              showMobiusCubelet,
              onOpenModeSelect: () => setShowModeSelect(true),
              // Blocking demo beats replace the game chrome. Hands-on coaching
              // leaves the real controls available for the lesson.
              demoDialogueVisible: demoMode && (
                demoColdOpenVisible || demoStepIntroVisible || (demoTryVisible && !!demoCoachCopy)
                || demoForecastVisible || !!demoCelebrationStep || !!demoRewardStamp || showDemoResults || demoStep === 'end'
              ),
            }}
            handlers={{
              onReset: handleReset,
              onShuffle: currentLevelData?.scoring === 'flips' ? shuffleForLevel : animatedShuffle,
              onShuffleForLevel: shuffleForLevel,
              onChangeSize: changeSize,
              onSetChaosLevel: setChaosLevel,
              onSetAutoRotate: setAutoRotateEnabled,
              onSetSettings: setSettings,
              onFaceImage: handleFaceImage,
              onTapFlip,
              onBackToMainMenu: handleHomeFromGame,
              onLevelSelect: handleLevelSelect,
              onSelectPack: handleSelectPack,
              onBackToPackSelect: handleBackToPackSelect,
              onCutsceneComplete: handleCutsceneComplete,
              onTutorialClose: handleTutorialClose,
              onLevelTutorialClose: levelTutorialClose,
              onNextLevel: handleNextLevel,
              onPreset: handlePreset,
              onInstantChaos: handleInstantChaos,
              onSaveState: handleSaveState,
              onLoadState: handleLoadState,
              onMenuPlay: handleMenuPlay,
              onMenuLevels: handleMenuCube,
              onMenuFreeplay: handleMenuFreeplay,
              onMenuRandomMode: handleMenuRandomMode,
              onMenuTeach: handleMenuTeach,
              onMenuSettings: handleMenuSettings,
              onMenuBiome: handleMenuBiome,
              onMenuDisparity: handleMenuDisparity,
              onMenuWormHealer: handleMenuWormHealer,
              onMenuContinue: handleMenuContinue,
              onMenuStore: handleOpenStore,
              onMenuComingSoon: handleMenuComingSoon,
              onMenuMobiusCubelet: handleMenuMobiusCubelet,
              onDemo: handleStartDemo,
              onDemoDisparityDismiss: handleDemoDisparityDismiss,
              demoViewSpotlight,
              onDemoViewSpotlightClick: handleDemoViewSpotlightClick,
              // Which nav tile the demo is pointing at right now: the control
              // tour walks all five, the twin step lights Flip on its own.
              demoSpotlightTile: demoTourIndex >= 0
                ? CONTROL_TOUR_SEQUENCE[demoTourIndex]?.key
                : (demoFlipSpotlight ? 'flip' : (demoViewSpotlight ? 'views' : null)),
              onDemoNavTap: demoMode ? handleDemoNavTap : undefined,
              onWizardComplete: handleWizardComplete,
              onWizardCancel: handleWizardCancel,
              onRandomWizardComplete: handleRandomWizardComplete,
              onRandomWizardCancel: handleRandomWizardCancel,
              onCubeModeRubiks: handleMenuFreeplay,
              onCubeModeDisparity: handleMenuDisparity,
              onCubeModeBack: handleCubeModeBack,
              onCubeModePacks: handleCubeModePacks,
              onPackSelectBack: handlePackSelectBack,
              onDisparitySetupComplete: handleDisparitySetupComplete,
              onBetPlaced: handleBetPlaced,
              onBetSkipped: handleBetSkipped,
              speedThresholdSec, chaosPreview, onBetBack: handleBetBack, onChaosReplay: handleChaosReplay,
              onWormSetupComplete: handleWormSetupComplete,
              onMobiIntroComplete: handleMobiIntroComplete,
              onWormWizardCancel: handleWormWizardCancel,
              onWormChallenges: handleWormChallenges,
              onWormRetry: handleWormRetry,
              onWormNewGame: handleWormNewGame,
              onWormStoryNext: handleWormStoryNext,
              onDemoSkipStep: () => handleDemoSkipStep(demoStep),
              onDemoExit: handleExitDemo,
              onFaceRotate: handleFaceRotate,
              onTileRotation: handleTileRotation,
              onTileFaceRotation: handleTileFaceRotation,
              onVictoryContinue: handleVictoryContinue,
              onVictoryNewGame: handleVictoryNewGame,
              onVictoryMainMenu: handleVictoryMainMenu,
            }}
          />
        </Suspense>
      )}

      {/* Demo mode overlays.
          `demoChromeQuiet` is the one gate every floating demo pill respects: a
          full modal (Settings, Help, Store) owns the screen while it is open,
          and the demo opens Settings itself during the "Make It Yours" step. */}
      {demoMode && demoStep !== 'worm-traversal' && !demoColdOpenVisible && !demoChromeQuiet &&
        !demoStepIntroVisible && !demoCoachCopy && !demoForecastVisible &&
        (demoCelebrationStep || showDemoResults || demoStep === 'end') &&
        <DemoProgressBar currentStep={demoStep} />}
      {demoMode && !shortChallengeCourse && demoStep !== 'worm-traversal' && demoStep !== 'end' && !demoColdOpenVisible && !demoStepIntroVisible && !demoCoachCopy &&
        !demoForecastVisible && !demoCelebrationStep && !demoChromeQuiet && !showDemoResults &&
        <DemoProgressBar currentStep={demoStep} onSkipStep={() => handleDemoSkipStep(demoStep)} onExit={handleExitDemo} />}
      {demoMode && demoCelebrationStep && <DemoStepComplete step={demoCelebrationStep} onDismiss={dismissDemoCelebration} />}
      {demoMode && demoLaunchStep && !demoCelebrationStep && <DemoStepLaunch step={demoLaunchStep} />}
      {demoMode && demoRewardStamp && <DemoRewardStamp amount={demoRewardStamp.amount} correct={demoRewardStamp.correct} onExit={handleExitDemo} />}
      {/* Cold open: introduce WORM before its practice exercises. */}
      <ScreenTransition show={!!(demoMode && demoColdOpenVisible)} freezeOnExit
        style={{ position: 'relative', zIndex: Z.INTRO }}>
        <MobiIntroScreen
          demoStep={demoStep}
          lines={MOBI_LINES_DEMO_INTRO}
          modeName="Demo"
          primaryLabel="Let's Go ▶"
          skipLabel="Skip Mobi"
          onComplete={handleDemoColdOpenContinue}
          onSkip={handleDemoColdOpenContinue}
          onSkipStep={() => handleDemoSkipStep(demoStep)}
          onExit={handleExitDemo}
          topInset="var(--topbar-h)"
        />
      </ScreenTransition>
      <ScreenTransition show={!!(demoMode && demoStepIntroVisible && demoStep && demoStep !== 'end')} freezeOnExit
        style={{ position: 'relative', zIndex: Z.INTRO }}>
        <DemoStepIntro step={demoStep} onContinue={handleDemoStepContinue} onSkipStep={() => handleDemoSkipStep(demoStep)} onExit={handleExitDemo} />
      </ScreenTransition>
      <ScreenTransition show={!!(demoMode && demoTryVisible && !demoStepIntroVisible && !demoForecastVisible && !demoChromeQuiet)} freezeOnExit
        style={{ position: 'relative', zIndex: Z.DEMO }}>
        <DemoCoach
          step={demoStep}
          copy={demoCoachCopy}
          onCopySeen={handleDemoCoachCopySeen}
          onNext={demoStep === 'chaos-forecast' ? handleDemoDisparityDismiss : () => advanceDemoStep(demoStep)}
          onExit={handleExitDemo}
          onSkipStep={() => handleDemoSkipStep(demoStep)}
        />
      </ScreenTransition>
      {demoMode && demoForecastVisible && (
        <Suspense fallback={null}>
          <DemoForecastPicker onPick={handleDemoForecastPick} onSkipStep={() => handleDemoSkipStep(demoStep)} onExit={handleExitDemo} />
        </Suspense>
      )}
      {/* Per-step gesture hint — stays up for the whole hands-on phase so the
          instruction is still there after the intro panel has gone. */}
      {demoMode && demoHintStep && demoHintStep === demoStep && !demoChromeQuiet && !demoColdOpenVisible &&
        !demoStepIntroVisible && !demoCoachCopy && !demoLaunchStep && !demoCelebrationStep && !demoViewSpotlight && !demoFlipSpotlight && (
        <DemoStepHint step={demoHintStep} />
      )}
      {/* Flip-gateway instruction and pair counter share one dock. */}
      {demoMode && demoStep === 'flip-gateway' && demoFlipProgress && !demoColdOpenVisible && !demoChromeQuiet &&
        !demoStepIntroVisible && !demoCoachCopy && !demoLaunchStep && !demoCelebrationStep && (
        <DemoFlipProgress progress={demoFlipProgress} />
      )}
      {/* Learn-to-solve cameo — mounts the live Kociemba guide (gold layer
          highlight + progress pill) for the whole hands-on phase; unmounting
          clears the highlight, so the same gates that hide the other pills
          also put the guide away during stamps and celebrations. */}
      {demoMode && demoStep === 'learn-to-solve' && !demoColdOpenVisible && !demoChromeQuiet &&
        !demoStepIntroVisible && !demoLaunchStep && !demoCelebrationStep && (
        <DemoTeachCameo />
      )}
      <ScreenTransition show={!!(demoMode && demoStep === 'view-showcase' && demoViewSpotlight && !demoStepIntroVisible && !demoChromeQuiet)} freezeOnExit>
        <DemoViewSpotlightHint />
      </ScreenTransition>
      {/* Control tour: one card per bottom-bar button, waiting on that press. */}
      <ScreenTransition show={!!(demoMode && demoTourIndex >= 0 && !demoStepIntroVisible && !demoChromeQuiet && !demoCelebrationStep)} freezeOnExit>
        <DemoControlTour index={demoTourIndex} />
      </ScreenTransition>
      {/* Twin step: asks for the Flip button press that arms tile-flipping. */}
      <ScreenTransition show={!!(demoMode && demoFlipSpotlight && !demoStepIntroVisible && !demoChromeQuiet)} freezeOnExit>
        <DemoFlipSpotlightHint onSkip={handleDemoFlipSpotlightSkip} />
      </ScreenTransition>
      <ScreenTransition show={!!(demoMode && demoStep === 'view-showcase' && demoShowcaseSubStep >= 0 && !demoStepIntroVisible && !demoChromeQuiet)} freezeOnExit>
        <DemoViewShowcase
          subStep={demoShowcaseSubStep}
          onNext={handleDemoShowcaseNext}
        />
      </ScreenTransition>
      {demoMode && demoStep === 'end' && (
        <Suspense fallback={null}>
          <DemoEndScreen
            onWorm={() => { handleExitDemo(); handleMenuWormHealer(); }}
            onStory={() => { handleExitDemo(); handleMenuTeach(); }}
            onFreeplay={handleDemoFreeplay}
            onChaos={() => { handleExitDemo(); handleMenuDisparity(); }}
            onRandom={() => { handleExitDemo(); handleMenuRandomMode(); }}
            onStore={() => { handleExitDemo(); handleOpenStore(); }}
            onReplay={handleDemoReplay}
            onExit={handleExitDemo}
          />
        </Suspense>
      )}

      <LevelUpCue /><AchievementCue />
      {showPlayerProgress && <Suspense fallback={<LoadingScreen label="Loading rewards" />}><PlayerProgressScreen /></Suspense>}

      {/* Parity Store — mounted at app root so it's above every overlay. The
          z-index lives on the fading wrapper: its will-change traps the store's
          own z-index inside a stacking context, which left the top app bar
          (.ui-layer, z-index 100) covering the store's masthead. */}
      <ScreenTransition show={showStore} style={{ position: 'relative', zIndex: 100000 }}>
        <Suspense fallback={null}>
          <ParityStoreScreen onClose={handleCloseStore} />
        </Suspense>
      </ScreenTransition>
      </CaptureChrome>
      <ScreenTransition show={showMobiusCubelet}>
        <Suspense fallback={null}>
          <MobiusCubeletScreen onBack={() => { setShowMobiusCubelet(false); useGameStore.getState().setShowMainMenu(true); }} />
        </Suspense>
      </ScreenTransition>
    </div>
  );
}
