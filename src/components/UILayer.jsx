import ChaosCountdown from '../chaos/ChaosCountdown.jsx';
import CaptureVisual from './capture/CaptureVisual.jsx';
// src/components/UILayer.jsx
/**
 * UILayer — all DOM overlays rendered after the welcome screen dismisses.
 *
 * Reads Zustand store state directly for store-backed fields.
 * Receives hook-derived data and callbacks as props from App.jsx.
 *
 * Props shape:
 *   - Individual data props (metrics, resolvedColors, etc.)
 *   - `ui`       — local useState values from App.jsx
 *   - `handlers` — all callbacks / action functions
 */

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { MONO_FONT, UI_FONT, NIGHT_SHEET, NIGHT_BORDER, NIGHT_TEXT, TEXT_SM, RADIUS_PILL, Z } from '../utils/uiTheme.js';
import { TOUCH_TARGET, ScreenFallback } from './ui/index.js';
import { useGameStore, selectChaosFlipLocked } from '../hooks/useGameStore.js';
import { useShallow } from 'zustand/react/shallow';
import ScreenTransition from './ScreenTransition.jsx';

// Always-loaded UI components
import TopMenuBar from './menus/TopMenuBar.jsx';
import FlipScreenGlow from './overlays/FlipScreenGlow.jsx';
import InspectionLens from './overlays/InspectionLens.jsx';
import BottomNavBar from './menus/BottomNavBar.jsx';
import SecondaryModesSheet from './menus/SecondaryModesSheet.jsx';
import FloatingHUD from './menus/FloatingHUD.jsx';
import TileLeaderboard from './menus/TileLeaderboard.jsx';
import MainMenu from './menus/MainMenu.jsx';
import SettingsMenu from './menus/SettingsMenu.jsx';
import HelpMenu from './menus/HelpMenu.jsx';
import MobileControls from './menus/MobileControls.jsx';
import FirstFlipTutorial from './screens/FirstFlipTutorial.jsx';
import FirstFlipCaption from './overlays/FirstFlipCaption.jsx';
import StoryObjectiveHUD from './overlays/StoryObjectiveHUD.jsx';
import RotationPreview from './overlays/RotationPreview.jsx';
import FaceRotationButtons from './overlays/FaceRotationButtons.jsx';
import TileRotationSelector from './overlays/TileRotationSelector.jsx';
const DisparityHUD = React.lazy(() => import('./overlays/DisparityHUD.jsx'));
const HealerWormHUD = React.lazy(() => import('./overlays/HealerWormHUD.jsx'));
import TunnelTransitOverlay from '../worm/TunnelTransitOverlay.jsx';
import { isMobile } from '../utils/device.js';
import { flipFreeplayActive } from '../game/flipRelapse.js';

// Lazy-loaded — deferred to reduce initial parse time
const ComingSoonScreen = React.lazy(() => import('./screens/ComingSoonScreen.jsx'));
const VictoryScreen = React.lazy(() => import('./screens/VictoryScreen.jsx'));
const FlipPuzzleHUD = React.lazy(() => import('./overlays/FlipPuzzleHUD.jsx'));
const LevelSelectScreen = React.lazy(() => import('./screens/LevelSelectScreen.jsx'));
const PackSelectScreen = React.lazy(() => import('./screens/PackSelectScreen.jsx'));
const Level10Cutscene = React.lazy(() => import('./screens/Level10Cutscene.jsx'));
const LevelTutorial = React.lazy(() => import('./screens/LevelTutorial.jsx'));
const FreeplaySetupWizard = React.lazy(() => import('./screens/FreeplaySetupWizard.jsx'));
const RandomModeSetupWizard = React.lazy(() => import('./screens/RandomModeSetupWizard.jsx'));
const TeachCourse = React.lazy(() => import('../teach/TeachCourse.jsx'));
const CubeModeSelectScreen = React.lazy(() => import('./screens/CubeModeSelectScreen.jsx'));
const WormEntryScreen = React.lazy(() => import('./screens/WormEntryScreen.jsx'));
import MobiIntroScreen from './screens/MobiIntroScreen.jsx';
const DisparitySetupWizard = React.lazy(() => import('./screens/DisparitySetupWizard.jsx'));
// Lazy so the arcade stylesheet it carries stays out of the initial CSS budget.
const ChaosIgnitionPrompt = React.lazy(() => import('../chaos/ChaosIgnitionPrompt.jsx'));
const DisparityWinnerScreen = React.lazy(() => import('./screens/DisparityWinnerScreen.jsx'));
const DisparityBettingScreen = React.lazy(() => import('./screens/DisparityBettingScreen.jsx'));
const CubeNet = React.lazy(() => import('./CubeNet.jsx'));
const SolveMode = React.lazy(() => import('./SolveMode.jsx'));
const DevConsole = React.lazy(() => import('./menus/DevConsole.jsx'));
const TeachMode = React.lazy(() => import('../teach/TeachMode.jsx'));


export default function UILayer({
  // Hook-derived data (not raw store state)
  metrics,
  resolvedColors,
  faceTextures,
  faceImages,
  settings,
  chaosMode,
  chaosLevel,
  cascades,
  autoRotateEnabled,
  upcomingRotation,
  moveHistory,
  undo,
  canUndo,
  victory,
  moves,
  currentLevel,
  currentLevelData,
  hasNextLevel,
  teachMode,
  performCursorRotation,
  // Local UI state (App.jsx useState values)
  ui,
  // All action callbacks
  handlers,
}) {
  const {
    sheetOpen, setSheetOpen, sheetMode, setSheetMode,
    showFreeplayWizard, showRandomWizard, showWormModeWizard, wormEntryPage, showCubeModeSelect,
    showModeSelect,
    showMobiIntro, mobiLines, mobiModeName, mobiPreviewScene, mobiIntroLoading,
    showDisparityWizard, setShowDisparityWizard,
    showDisparityBetting,
    disparityCountdown,
    ignitionPicking, onIgnitionConfirm, onIgnitionSurprise,
    showAntipodalPiP, onToggleAntipodalPiP,
    showComingSoon, onCloseComingSoon,
    showMobiusCubelet,
    onOpenModeSelect,
    demoDialogueVisible,
  } = ui;

  const {
    onReset, onShuffle, onShuffleForLevel, onChangeSize,
    onSetChaosLevel, onSetAutoRotate, onSetSettings, onFaceImage,
    onTapFlip, onBackToMainMenu, onLevelSelect, onSelectPack, onBackToPackSelect, onCutsceneComplete,
    onTutorialClose, onLevelTutorialClose, onNextLevel,
    onPreset, onInstantChaos, onSaveState, onLoadState,
    onMenuPlay, onMenuLevels, onMenuFreeplay, onMenuRandomMode, onMenuTeach,
    onMenuSettings, onMenuBiome, onMenuDisparity, onMenuWormHealer, onMenuStore, onMenuComingSoon, onMenuMobiusCubelet, onMenuContinue,
    onWizardComplete, onWizardCancel, onRandomWizardComplete, onRandomWizardCancel,
    onCubeModeRubiks, onCubeModeDisparity, onCubeModeBack, onCubeModePacks, onPackSelectBack, onDisparitySetupComplete,
    onBetPlaced, onBetSkipped, speedThresholdSec, chaosPreview, onBetBack, onChaosReplay,
    onWormSetupComplete, onMobiIntroComplete, onWormWizardCancel, onWormChallenges, onWormRetry, onWormNewGame, onWormStoryNext, onDemoSkipStep, onDemoExit,
    onFaceRotate, onTileRotation, onTileFaceRotation,
    onVictoryContinue, onVictoryNewGame, onVictoryMainMenu,
    onDemo,
    onDemoDisparityDismiss,
    demoViewSpotlight,
    onDemoViewSpotlightClick,
    demoSpotlightTile,
    onDemoNavTap,
  } = handlers;

  // The top bar hosts the mobile ☰ action button in a slot beside the gear.
  // Held as state (via TopMenuBar's callback ref) rather than a plain ref so
  // MobileControls re-renders and portals into it the moment the bar mounts —
  // and drops back to floating when the bar goes away (worm mode, menus).
  const [topBarActionSlot, setTopBarActionSlot] = useState(null);

  // ── Zustand store reads ──────────────────────────────────────────────────
  // Batched with useShallow so UILayer only re-renders when a value in the
  // group actually changes — not once per selector subscription (previously
  // 46 individual subscriptions, now 5 grouped ones).

  // Core game data — changes on every move
  const { size, cubies } = useGameStore(useShallow(s => ({ size: s.size, cubies: s.cubies })));
  // A Chaos round owns the flips (the storm flips, the player heals), so its
  // Flip key goes dim rather than lighting up and doing nothing.
  const chaosFlipLocked = useGameStore(selectChaosFlipLocked);
  // The clock ticks every second; only the win card shows it, and it stops there.
  const gameTime = useGameStore(s => (s.victory ? s.gameTime : 0));

  // UI visibility flags — change rarely, batched to minimise subscriptions
  // Flip Cube free play keeps its bar whether or not relapse is on: fewest flips is its goal.
  const flipFreeplay = useGameStore(flipFreeplayActive);
  const {
    showMainMenu, showTutorial, showLevelSelect, showPackSelect, activePackId, showSettings, showHelp,
    showFirstFlipTutorial, showCutscene, showLevelTutorial, showNetPanel,
    showLeaderboard, showMobileTouchHint, showDevConsole, solveModeActive,
    showDisparityWinner, wormHealerMode, demoMode,
  } = useGameStore(useShallow(s => ({
    showMainMenu: s.showMainMenu,
    showTutorial: s.showTutorial,
    showLevelSelect: s.showLevelSelect,
    showPackSelect: s.showPackSelect,
    activePackId: s.activePackId,
    showSettings: s.showSettings,
    showHelp: s.showHelp,
    showFirstFlipTutorial: s.showFirstFlipTutorial,
    showCutscene: s.showCutscene,
    showLevelTutorial: s.showLevelTutorial,
    showNetPanel: s.showNetPanel,
    showLeaderboard: s.showLeaderboard,
    showMobileTouchHint: s.showMobileTouchHint,
    showDevConsole: s.showDevConsole,
    solveModeActive: s.solveModeActive,
    showDisparityWinner: s.showDisparityWinner,
    wormHealerMode: s.wormHealerMode,
    demoMode: s.demoMode,
  })));

  // Visual state — change on user preference changes
  const {
    flipMode, visualMode, exploded, showTunnels, tunnelDetail, hollowMode,
    disparityWinner,
    faceRotationTarget, selectedTileForRotation,
    savedCubeState, solveFocusedStep,
  } = useGameStore(useShallow(s => ({
    flipMode: s.flipMode,
    visualMode: s.visualMode,
    exploded: s.exploded,
    showTunnels: s.showTunnels,
    tunnelDetail: s.tunnelDetail,
    hollowMode: s.hollowMode,
    disparityWinner: s.disparityWinner,
    faceRotationTarget: s.faceRotationTarget,
    selectedTileForRotation: s.selectedTileForRotation,
    savedCubeState: s.savedCubeState,
    solveFocusedStep: s.solveFocusedStep,
  })));

  // Store actions — stable references, batched for conciseness
  const {
    setShowLevelSelect, setShowSettings, setShowHelp, setShowFirstFlipTutorial,
    setShowNetPanel, toggleLeaderboard, setFlipMode, setVisualMode,
    setExploded, cycleTunnelDetail, setFaceRotationTarget, setSelectedTileForRotation,
    setShowDevConsole, setSolveModeActive, setSolveFocusedStep, setSolveHighlights,
    toggleHollowMode, triggerCameraOrbit,
  } = useGameStore(useShallow(s => ({
    setShowLevelSelect: s.setShowLevelSelect,
    setShowSettings: s.setShowSettings,
    setShowHelp: s.setShowHelp,
    setShowFirstFlipTutorial: s.setShowFirstFlipTutorial,
    setShowNetPanel: s.setShowNetPanel,
    toggleLeaderboard: s.toggleLeaderboard,
    setFlipMode: s.setFlipMode,
    setVisualMode: s.setVisualMode,
    setExploded: s.setExploded,
    cycleTunnelDetail: s.cycleTunnelDetail,
    setFaceRotationTarget: s.setFaceRotationTarget,
    setSelectedTileForRotation: s.setSelectedTileForRotation,
    setShowDevConsole: s.setShowDevConsole,
    setSolveModeActive: s.setSolveModeActive,
    setSolveFocusedStep: s.setSolveFocusedStep,
    setSolveHighlights: s.setSolveHighlights,
    toggleHollowMode: s.toggleHollowMode,
    triggerCameraOrbit: s.triggerCameraOrbit,
  })));

  // Chaos ends before its recap opens (the winner gets a short reveal first).
  // Neither phase should leave live game controls over the completed round.
  const chaosRoundEnded = !!disparityWinner || showDisparityWinner;
  const hideGameControls = chaosRoundEnded || !!demoDialogueVisible;
  const hasFullScreenOverlay = showFreeplayWizard || showRandomWizard || showWormModeWizard
    || showModeSelect || showDisparityWizard || showDisparityBetting || showCubeModeSelect || showLevelSelect || showPackSelect
    || showComingSoon || showMobiusCubelet || showMobiIntro || victory || chaosRoundEnded
    // Mobi's level briefing and the finale cutscene are blocking beats — clear
    // the game chrome (top bar, bottom nav, sheet) so nothing crowds him.
    || showLevelTutorial || showCutscene || demoDialogueVisible
    // Aiming chaos's first strike: the prompt carries the only actions (aim,
    // strike, surprise, leave). Shuffle or Undo here would change the board the
    // round's scripted unshuffle is about to replay.
    || ignitionPicking;

  const showGameHUD = !teachMode.courseActive && !wormHealerMode && !showMainMenu && !hasFullScreenOverlay;

  useEffect(() => {
    if (hideGameControls) setSheetOpen?.(false);
  }, [hideGameControls, setSheetOpen]);

  return (
    <>
      <div className="ui-layer">
        <InspectionLens />
        {/* Screen-space flip echo. Sits under the HUD so it
            tints the scene without washing out panels or controls. */}
        {showGameHUD && <CaptureVisual behindHud><FlipScreenGlow /></CaptureVisual>}

        {showGameHUD && !demoMode && <TopMenuBar
          actionSlotRef={setTopBarActionSlot}
          metrics={metrics}
          size={size}
          visualMode={visualMode}
          flipMode={flipMode}
          chaosMode={chaosMode}
          chaosLevel={chaosLevel}
          cubies={cubies}
          faceColors={resolvedColors}
          cascadeCount={cascades.length}
          onShowSettings={() => setShowSettings(true)}
          onHome={onBackToMainMenu}
          currentLevelData={currentLevelData}
          showAntipodalPiP={showAntipodalPiP}
          onToggleAntipodalPiP={onToggleAntipodalPiP}
        />}

        {/* Undo Indicator — desktop only (mobile uses MobileControls).
            Was hardcoded black-on-white monospace, predating the field-guide
            system; now the NIGHT surface, and a real <button> so it is
            reachable by keyboard and announces its move count. */}
        {!hideGameControls && !teachMode.courseActive && moveHistory.length > 0 && !isMobile && (
          <button
            type="button"
            className="ui-focusable"
            style={{
              position: 'fixed', bottom: '20px', left: '20px',
              display: 'inline-flex', alignItems: 'center', gap: '8px',
              minHeight: TOUCH_TARGET,
              background: NIGHT_SHEET, border: `1px solid ${NIGHT_BORDER}`,
              borderRadius: RADIUS_PILL, padding: '8px 18px', color: NIGHT_TEXT,
              fontFamily: UI_FONT, fontSize: TEXT_SM, fontWeight: 700,
              zIndex: Z.HUD, backdropFilter: 'blur(10px)', cursor: 'pointer',
            }}
            onClick={undo}
            title="Click or press Z to undo"
            aria-label={`Undo last move. ${moveHistory.length} ${moveHistory.length === 1 ? 'move' : 'moves'} available.`}
          >
            <span aria-hidden="true">↺</span>
            Undo
            <span style={{ fontFamily: MONO_FONT, opacity: 0.65, fontVariantNumeric: 'tabular-nums' }}>{moveHistory.length}</span>
          </button>
        )}

        {/* Auto-rotate Preview */}
        {!hideGameControls && autoRotateEnabled && chaosMode && (
          <CaptureVisual><RotationPreview upcomingRotation={upcomingRotation} size={size} /></CaptureVisual>
        )}

        {/* Floating HUD — auto-fade parity/chaos notifications */}
        {showGameHUD && !chaosMode && !disparityWinner && <FloatingHUD metrics={metrics} chaosLevel={chaosLevel} chaosMode={chaosMode} />}

        {/* Disparity HUD — RIP death log + winner announcement */}
        {(!demoDialogueVisible && !wormHealerMode && (chaosMode || disparityWinner)) && <Suspense fallback={null}><DisparityHUD /></Suspense>}

        {/* The next briefing replaces the completed run, including its result card. */}
        {wormHealerMode && !showMobiIntro && !showWormModeWizard && <Suspense fallback={null}><HealerWormHUD onHome={onBackToMainMenu} onSettings={() => setShowSettings(true)} onToggleAntipodal={onToggleAntipodalPiP} antipodalActive={showAntipodalPiP} onRetry={onWormRetry} onNewGame={onWormNewGame} onStoryNext={onWormStoryNext} onDemoSkipStep={onDemoSkipStep} onDemoExit={onDemoExit} /></Suspense>}
        {/* Held for the whole traversal so the ride stays legible as one continuous
            event across the three camera regimes it cuts between. */}
        <CaptureVisual behindHud><TunnelTransitOverlay /></CaptureVisual>

        {!hideGameControls && <CaptureVisual><ChaosCountdown value={disparityCountdown} settings={settings} /></CaptureVisual>}
        {ignitionPicking && (
          <Suspense fallback={null}>
            <ChaosIgnitionPrompt onConfirm={onIgnitionConfirm} onSurprise={onIgnitionSurprise} onLeave={onBackToMainMenu} />
          </Suspense>
        )}

        {/* Disparity Betting Screen — intercepts before chaos starts */}
        <ScreenTransition show={showDisparityBetting}>
          <Suspense fallback={<ScreenFallback label="Loading" />}>
            <DisparityBettingScreen onBetPlaced={onBetPlaced} onSkip={onBetSkipped} speedThresholdSec={speedThresholdSec} settings={chaosPreview} onBack={onBetBack} />
          </Suspense>
        </ScreenTransition>

        {/* Disparity Winner — cinematic celebration screen */}
        <ScreenTransition show={showDisparityWinner} style={{ position: 'relative', zIndex: Z.FULLSCREEN }}>
          <Suspense fallback={<ScreenFallback label="Loading" />}>
            {demoMode && onDemoDisparityDismiss ? (
              // Keep the next lesson reachable above the scrollable recap.
              <DisparityWinnerScreen onDismiss={onDemoDisparityDismiss} demoNavigation />
            ) : (
              // Replay returns to predictions with the same setup; changing
              // settings and leaving the mode remain separate choices.
              <DisparityWinnerScreen
                onDismiss={onChaosReplay}
                onConfigure={() => {
                  useGameStore.getState().clearDisparityGame();
                  useGameStore.getState().clearLastBetResult();
                  useGameStore.getState().setChaosLevel(0);
                  setShowDisparityWizard(true);
                }}
                primaryLabel="Next round · same setup"
                secondaryLabel="Main menu"
                onSecondary={() => {
                  useGameStore.getState().clearDisparityGame();
                  useGameStore.getState().clearLastBetResult();
                  useGameStore.getState().setChaosLevel(0);
                  useGameStore.getState().setShowMainMenu(true);
                }}
              />
            )}
          </Suspense>
        </ScreenTransition>

        {/* Tile Leaderboard — live flip stats in chaos mode, toggled via Views sheet */}
        <TileLeaderboard cubies={cubies} size={size} chaosMode={chaosMode} visible={showLeaderboard && !hideGameControls} onClose={toggleLeaderboard} />

        {/* Bottom Navigation Bar — hidden while a demo dialogue is presenting */}
        {showGameHUD && !demoDialogueVisible && (
          <BottomNavBar
            // Every tile reports its press to the demo (onDemoNavTap) AFTER
            // running its real action, so the control tour can advance on the
            // press that actually did the thing. Outside the demo the callback
            // is absent and these are ordinary buttons. Undo is disabled until
            // canUndo, so its press always has a move to take back.
            onUndo={() => { undo(); onDemoNavTap?.('undo'); }}
            canUndo={canUndo}
            onReset={() => { onReset(); onDemoNavTap?.('reset'); }}
            onShuffle={() => { (currentLevelData ? onShuffleForLevel : onShuffle)(); onDemoNavTap?.('shuffle'); }}
            chaosMode={chaosMode}
            flipMode={flipMode}
            onToggleFlip={() => {
              if (!currentLevelData || currentLevelData.features.flips) setFlipMode(!flipMode);
              onDemoNavTap?.('flip');
            }}
            flipLocked={chaosFlipLocked || !!(currentLevelData && !currentLevelData.features.flips)}
            hasActiveView={exploded || showTunnels || showNetPanel || hollowMode || showLeaderboard}
            onToggleViews={() => {
              // The view showcase runs its own scripted sequence, so there the
              // Views press starts that instead of opening the sheet.
              if (demoViewSpotlight) { onDemoViewSpotlightClick?.(); return; }
              setSheetMode('views'); setSheetOpen(!sheetOpen || sheetMode !== 'views');
              onDemoNavTap?.('views');
            }}
            spotlightTile={demoSpotlightTile || null}
            onToggleMore={() => {
              setSheetMode('more'); setSheetOpen(!sheetOpen || sheetMode !== 'more');
              onDemoNavTap?.('more');
            }}
            moreOpen={sheetOpen && sheetMode === 'more'}
            viewsOpen={sheetOpen && sheetMode === 'views'}
          />
        )}
      </div>

      {/* Secondary Modes Bottom Sheet */}
      {showGameHUD && <SecondaryModesSheet
        onReset={() => { onReset(); setSheetOpen(false); }}
        onShuffle={() => { (currentLevelData ? onShuffleForLevel : onShuffle)(); setSheetOpen(false); }}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        mode={sheetMode}
        solveModeActive={solveModeActive}
        onToggleSolve={() => {
          // Solve and Teach are mutually exclusive — they share solveHighlights.
          if (!solveModeActive && teachMode.active) teachMode.exitTeachMode();
          setSolveModeActive(!solveModeActive);
          if (!solveModeActive) setSolveFocusedStep(null); else setSolveHighlights([]);
          setSheetOpen(false);
        }}
        teachModeActive={teachMode.active}
        onToggleTeach={() => {
          if (teachMode.active) teachMode.exitTeachMode();
          else if (size === 3) {
            if (solveModeActive) { setSolveModeActive(false); setSolveHighlights([]); }
            teachMode.enterTeachMode();
          }
          setSheetOpen(false);
        }}
        solverLocked={size !== 3}
        chaosMode={chaosMode}
        chaosLevel={chaosLevel}
        onToggleChaos={() => { if (!currentLevelData || currentLevelData.features.chaos) onSetChaosLevel(l => l > 0 ? 0 : 1); }}
        onSetChaosLevel={onSetChaosLevel}
        chaosLocked={!!(currentLevelData && !currentLevelData.features.chaos)}
        maxChaosLevel={currentLevelData?.chaosLevel || 5}
        autoRotateEnabled={autoRotateEnabled}
        onToggleAutoRotate={() => onSetAutoRotate(!autoRotateEnabled)}
        showTunnels={showTunnels}
        tunnelDetail={tunnelDetail}
        onToggleTunnels={() => { if (!currentLevelData || currentLevelData.features.tunnels) cycleTunnelDetail(); }}
        tunnelsLocked={!!(currentLevelData && !currentLevelData.features.tunnels)}
        exploded={exploded}
        onToggleExplode={() => { if (!currentLevelData || currentLevelData.features.explode) setExploded(!exploded); }}
        explodeLocked={!!(currentLevelData && !currentLevelData.features.explode)}
        showNetPanel={showNetPanel}
        onToggleNet={() => { if (!currentLevelData || currentLevelData.features.net) setShowNetPanel(!showNetPanel); }}
        netLocked={!!(currentLevelData && !currentLevelData.features.net)}
        hollowMode={hollowMode}
        onToggleHollow={toggleHollowMode}
        visualMode={visualMode}
        onCycleVisualMode={setVisualMode}
        size={size}
        onChangeSize={(n) => { if (!currentLevelData) onChangeSize(n); }}
        sizeLocked={!!currentLevelData}
        showLeaderboard={showLeaderboard}
        onToggleLeaderboard={toggleLeaderboard}
        currentLevelData={currentLevelData}
        onShowLevels={() => { setShowLevelSelect(true); setSheetOpen(false); }}
        onFreeplay={() => { useGameStore.getState().clearLevel(); setSheetOpen(false); }}
      />}

      {/* The flip score and hint occupy this area. Its top bar already names the level. */}
      {currentLevelData && currentLevelData.scoring !== 'flips' && !wormHealerMode && !showMainMenu && !showLevelSelect && !showLevelTutorial && !showCutscene && !victory && (
        <div className="level-badge">
          <span className="level-badge-number">{currentLevel}</span>
          <span className="level-badge-name">{currentLevelData.name}</span>
        </div>
      )}

      {currentLevelData && !wormHealerMode && !showMainMenu && !showLevelSelect && !showLevelTutorial && !showCutscene && !victory && (
        currentLevelData.scoring === 'flips'
          ? <Suspense fallback={null}><FlipPuzzleHUD key={currentLevel} level={currentLevelData} /></Suspense>
          : <StoryObjectiveHUD level={currentLevelData} />
      )}

      {flipFreeplay && showGameHUD && <Suspense fallback={null}><FlipPuzzleHUD /></Suspense>}

      {showMainMenu && !showModeSelect && !showSettings && (
        <MainMenu
          onOpenModeSelect={onOpenModeSelect}
          onPlay={onMenuPlay}
          onLevels={onMenuLevels}
          onFreeplay={onMenuFreeplay}
          onRandom={onMenuRandomMode}
          onTeach={onMenuTeach}
          onSettings={onMenuSettings}
          onBiome={onMenuBiome}
          onDisparity={onMenuDisparity}
          onWormHealer={onMenuWormHealer}
          onStore={onMenuStore}
          onComingSoon={onMenuComingSoon}
          onMobiusCubelet={onMenuMobiusCubelet}
          onDemo={onDemo}
          onContinue={onMenuContinue}
        />
      )}

      <ScreenTransition show={showComingSoon}>
        <Suspense fallback={<ScreenFallback label="Loading" />}>
          {/* Each launcher closes this screen first, otherwise the sheet stays
              mounted over the mode it just started. */}
          <ComingSoonScreen
            onBack={onCloseComingSoon}
            onBiome={() => { onCloseComingSoon(); onMenuBiome?.(); }}
            onMobiusCubelet={() => { onCloseComingSoon(); onMenuMobiusCubelet?.(); }}
          />
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={showPackSelect}>
        <Suspense fallback={<ScreenFallback label="Loading chapters" />}>
          <PackSelectScreen onSelectPack={onSelectPack} onBack={onPackSelectBack ?? onBackToMainMenu} />
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={showLevelSelect}>
        <Suspense fallback={<ScreenFallback label="Loading levels" />}>
          <LevelSelectScreen packId={activePackId} onSelectLevel={onLevelSelect} onBack={onBackToPackSelect} />
        </Suspense>
      </ScreenTransition>

      {/* Settings and Help are both reachable from the main menu, which sits at
          Z.MENU. ScreenTransition's wrapper sets `will-change: opacity` and so
          becomes a stacking context — the panel's own z-index only competes
          inside it, and at `auto` the wrapper lost to the menu. Both were
          opening fully hidden behind the logo. The layer belongs on the
          wrapper, which is what ScreenTransition's `style` prop is for. */}
      <ScreenTransition show={showSettings} style={{ position: 'relative', zIndex: Z.MENU_DIALOG }}>
        <SettingsMenu
          onClose={() => setShowSettings(false)}
          settings={settings}
          onSettingsChange={onSetSettings}
          faceImages={faceImages}
          onFaceImage={onFaceImage}
        />
      </ScreenTransition>

      <ScreenTransition show={showCubeModeSelect}>
        <Suspense fallback={<ScreenFallback label="Loading" />}>
          <CubeModeSelectScreen
            onLevels={() => onSelectPack('flip-puzzles')}
            onRubiks={onCubeModeRubiks}
            onDisparity={onCubeModeDisparity}
            onPacks={onCubeModePacks}
            onBack={onCubeModeBack}
          />
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={showFreeplayWizard}>
        <Suspense fallback={<ScreenFallback label="Loading setup" />}>
          <FreeplaySetupWizard onComplete={onWizardComplete} onCancel={onWizardCancel} initialSettings={settings} />
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={showRandomWizard}>
        <Suspense fallback={<ScreenFallback label="Loading setup" />}>
          <RandomModeSetupWizard onComplete={onRandomWizardComplete} onCancel={onRandomWizardCancel} initialSettings={settings} />
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={showWormModeWizard}>
        <Suspense fallback={<ScreenFallback label="Loading setup" />}>
          <WormEntryScreen initialPage={wormEntryPage} onComplete={onWormSetupComplete} onCancel={onWormWizardCancel} onChallenges={onWormChallenges} initialSettings={settings} />
        </Suspense>
      </ScreenTransition>

      {showMobiIntro && !mobiIntroLoading && (
        <MobiIntroScreen
          lines={mobiLines}
          modeName={mobiModeName}
          blurScene={mobiPreviewScene}
          onComplete={onMobiIntroComplete}
        />
      )}

      <ScreenTransition show={showDisparityWizard}>
        <Suspense fallback={<ScreenFallback label="Loading setup" />}>
          <DisparitySetupWizard
            initialSettings={chaosPreview}
            onStart={onDisparitySetupComplete}
            onCancel={() => { setShowDisparityWizard(false); useGameStore.getState().setShowMainMenu(true); }}
          />
        </Suspense>
      </ScreenTransition>


      <ScreenTransition show={showHelp} style={{ position: 'relative', zIndex: Z.MENU_DIALOG }}>
        <HelpMenu onClose={() => setShowHelp(false)} />
      </ScreenTransition>

      {!hideGameControls && <FirstFlipCaption />}

      <ScreenTransition show={showFirstFlipTutorial} freezeOnExit>
        <FirstFlipTutorial
          onClose={() => setShowFirstFlipTutorial(false)}
          onMainMenu={() => { setShowFirstFlipTutorial(false); onBackToMainMenu(); }}
        />
      </ScreenTransition>

      <ScreenTransition show={solveModeActive && !hideGameControls} freezeOnExit>
        <Suspense fallback={null}>
          <SolveMode
            cubies={cubies} size={size}
            onClose={() => { setSolveModeActive(false); setSolveHighlights([]); }}
            onHighlightChange={setSolveHighlights}
            focusedStep={solveFocusedStep} onFocusStep={setSolveFocusedStep}
          />
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={teachMode.active && !hideGameControls} freezeOnExit>
        <Suspense fallback={null}>
          {teachMode.courseActive ? <TeachCourse onHighlight={teachMode.setLayerHighlight} onClose={() => { teachMode.exitTeachMode(); onBackToMainMenu(); }} onPuzzles={onMenuLevels} /> : <TeachMode
            analysis={teachMode.analysis}
            stages={teachMode.stages}
            methodName={teachMode.methodName}
            subMode={teachMode.subMode}
            onSwitchSubMode={teachMode.switchSubMode}
            selectedAlgo={teachMode.selectedAlgo}
            algoMoves={teachMode.algoMoves}
            currentStep={teachMode.currentStep}
            isPlaying={teachMode.isPlaying}
            canExecute={teachMode.canExecute}
            isAlgoComplete={teachMode.isAlgoComplete}
            whyOpen={teachMode.whyOpen}
            onToggleWhy={() => teachMode.setWhyOpen(v => !v)}
            quizOptions={teachMode.quizOptions}
            quizAnswered={teachMode.quizAnswered}
            quizHintShown={teachMode.quizHintShown}
            onSelectAlgorithm={teachMode.selectAlgorithm}
            onExecuteStep={teachMode.executeStep}
            onToggleAutoPlay={teachMode.toggleAutoPlay}
            onResetAlgorithm={teachMode.resetAlgorithm}
            onAnswerQuiz={teachMode.answerQuiz}
            onRetryQuiz={teachMode.retryQuiz}
            notationToken={teachMode.notationToken}
            onPreviewNotation={teachMode.previewNotation}
            onPlayNotation={teachMode.playNotation}
            onClose={teachMode.exitTeachMode}
          />}
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={!!victory}>
        <Suspense fallback={<ScreenFallback label="Loading" />}>
          <VictoryScreen
            winType={victory} moves={moves} time={gameTime}
            onContinue={onVictoryContinue} onNewGame={onVictoryNewGame}
            currentLevel={currentLevel} levelData={currentLevelData}
            onNextLevel={onNextLevel} hasNextLevel={hasNextLevel}
            // Records the completion before leaving — this used to clear the
            // victory and walk out, silently discarding the solve.
            onMainMenu={onVictoryMainMenu}
          />
        </Suspense>
      </ScreenTransition>

      {showCutscene && currentLevelData && (
        <Suspense fallback={<ScreenFallback label="Loading" />}>
          <Level10Cutscene onComplete={onCutsceneComplete} onSkip={onCutsceneComplete} />
        </Suspense>
      )}

      <ScreenTransition show={!!(showLevelTutorial && currentLevelData)} freezeOnExit>
        <Suspense fallback={<ScreenFallback label="Loading briefing" />}>
          {currentLevelData && (
            <LevelTutorial
              level={currentLevelData}
              onClose={onTutorialClose}
              onMainMenu={() => { onLevelTutorialClose(); onBackToMainMenu(); }}
            />
          )}
        </Suspense>
      </ScreenTransition>

      <ScreenTransition show={showNetPanel && !hideGameControls} freezeOnExit>
        <Suspense fallback={null}>
          <CubeNet
            cubies={cubies} size={size} onTapFlip={onTapFlip} flipMode={flipMode}
            onClose={() => setShowNetPanel(false)} faceColors={resolvedColors} faceTextures={faceTextures}
          />
        </Suspense>
      </ScreenTransition>

      {!demoMode && !hideGameControls && !teachMode.courseActive && isMobile && !wormHealerMode && !showTutorial && !showMainMenu && !showDisparityWizard && !showDisparityBetting && !ignitionPicking && !showFreeplayWizard && !showRandomWizard && !showWormModeWizard && !showLevelTutorial && !showCutscene && (
        <MobileControls
          actionSlot={topBarActionSlot}
          onShowHelp={() => setShowHelp(true)}
          flipMode={flipMode} onToggleFlip={() => setFlipMode(!flipMode)}
          exploded={exploded} onToggleExplode={() => setExploded(!exploded)}
          showTunnels={showTunnels} tunnelDetail={tunnelDetail} onToggleTunnels={cycleTunnelDetail}
          onShuffle={onShuffle} onReset={onReset}
          showNetPanel={showNetPanel} onToggleNet={() => setShowNetPanel(!showNetPanel)}
          onRotateCW={() => {
            if (faceRotationTarget) onFaceRotate('cw');
            else if (selectedTileForRotation && !flipMode) onTileFaceRotation('cw');
            else performCursorRotation('cw');
          }}
          onRotateCCW={() => {
            if (faceRotationTarget) onFaceRotate('ccw');
            else if (selectedTileForRotation && !flipMode) onTileFaceRotation('ccw');
            else performCursorRotation('ccw');
          }}
          onUndo={undo} canUndo={canUndo} undoCount={moveHistory.length}
          showUndo={
            // Teach mode's compact practice card occupies the same corner as the undo
            // pill, and carries its own ↺ — keep a single control in that spot.
            !showGameHUD && !demoDialogueVisible && !teachMode.active
          }
          teachModeActive={teachMode.active}
          onToggleTeachMode={() => { if (teachMode.active) teachMode.exitTeachMode(); else teachMode.enterTeachMode(); }}
          cubeSize={size}
          onOrbitCW={() => triggerCameraOrbit('cw')}
          onOrbitCCW={() => triggerCameraOrbit('ccw')}
        />
      )}

      {!hideGameControls && showMobileTouchHint && !showTutorial && !showMainMenu && (
        <div className="mobile-touch-hint">Swipe to rotate • Tap tile for options</div>
      )}

      {!hideGameControls && faceRotationTarget && !isMobile && (
        <FaceRotationButtons
          onRotateCW={() => onFaceRotate('cw')}
          onRotateCCW={() => onFaceRotate('ccw')}
          onCancel={() => setFaceRotationTarget(null)}
        />
      )}

      {!hideGameControls && selectedTileForRotation && !flipMode && !isMobile && (
        <TileRotationSelector
          onRotate={onTileRotation}
          onRotateFaceCW={() => onTileFaceRotation('cw')}
          onRotateFaceCCW={() => onTileFaceRotation('ccw')}
          onCancel={() => setSelectedTileForRotation(null)}
        />
      )}



      <ScreenTransition show={showDevConsole} freezeOnExit>
        <Suspense fallback={null}>
          <DevConsole
            onClose={() => setShowDevConsole(false)}
            onPreset={onPreset} onSaveState={onSaveState} onLoadState={onLoadState}
            hasSavedState={!!savedCubeState} size={size}
            onJumpToLevel={onLevelSelect} onInstantChaos={onInstantChaos}
            moveHistory={moveHistory}
          />
        </Suspense>
      </ScreenTransition>

      <CaptureVisual behindHud><RandomStyleFlash /><ViewModeFlash /></CaptureVisual>
    </>
  );
}

// Soft radial ripple whenever the cube's view changes — visual mode, explode,
// or hollow — so switching views (Views sheet, demo showcase) reads as an
// event instead of an instant material swap. Random mode has its own flash.
function ViewModeFlash() {
  const { visualMode, exploded, hollowMode } = useGameStore(useShallow(s => ({
    visualMode: s.visualMode,
    exploded: s.exploded,
    hollowMode: s.hollowMode,
  })));
  const [tick, setTick] = useState(0);
  const firstRun = useRef(true);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (useGameStore.getState().randomMode) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setTick(t => t + 1);
  }, [visualMode, exploded, hollowMode]);

  if (tick === 0) return null;
  return (
    <div
      key={tick}
      style={{
        position: 'fixed', inset: 0, zIndex: Z.FLASH, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.16) 0%, rgba(120,180,255,0.09) 45%, transparent 70%)',
        animation: 'viewModeFlash 0.45s ease-out forwards',
      }}
    />
  );
}

function RandomStyleFlash() {
  const tick = useGameStore(s => s.randomStyleTick);
  if (tick === 0) return null;
  return (
    <div
      key={tick}
      style={{
        position: 'fixed', inset: 0, zIndex: Z.FLASH, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.18) 0%, rgba(180,120,255,0.10) 45%, transparent 72%)',
        animation: 'randomFlash 0.5s ease-out forwards',
      }}
    />
  );
}
