// Contract test for the assembled store surface.
//
// useGameStore is composed from slices in src/hooks/storeSlices/. A slice left
// out of the assembly, or an action dropped while moving it, produces a store
// that is missing a key — which surfaces as a runtime "x is not a function"
// deep inside a component, in a layer with almost no component tests. This
// pins the full surface so the failure lands here instead.
//
// Adding state is expected: add the key below in the same commit. Removing one
// is a deliberate API change and should be visible in review.
import { describe, it, expect } from 'vitest';
import { useGameStore } from '../hooks/useGameStore.js';

const EXPECTED_KEYS = [
  'showCutawayLens', 'setShowCutawayLens', 'toggleCutawayLens',
  'captureMode', 'setCaptureMode',
  'wormStoryLevel', 'wormStoryStarted', 'wormStoryReady', 'wormStoryTarget', 'wormStoryProgress', 'wormStoryChecklist', 'wormStoryResult', 'startWormStory', 'completeWormStory', 'claimWormStoryReward',
  'finishWormStory',
  'wormStoryVisualBase', 'wormStoryViewBase', 'applyWormStoryLook',
  'chaosOpening', 'chaosIgnition', 'chaosIgnitionPicking', 'setChaosIgnition', 'setChaosIgnitionPicking',
  'chaosExperience', 'chaosFocusFaces', 'chaosRecord', 'setChaosFocusFaces', 'startChaosExperience', 'recordChaosTick', 'finishChaosExperience',
  'xpActivityRuns', 'beginAchievementActivity',
  'playerProgress', 'xpRun', 'xpNotice', 'showPlayerProgress', 'setShowPlayerProgress',
  'beginPuzzleXp', 'markXpAssisted', 'completePuzzleXp', 'recordWormXp', 'recordWormRunBests', 'discoverWormFusion', 'sayMobiFirst', 'learnControl', 'finishWormXp',
  'beginChaosXp', 'finishChaosXp', 'recordLessonXp', 'recordDiscoveryXp', 'claimLevelReward',
  'wormMission', 'wormMissionsCompleted', 'recordWormMission', 'wormMissionCounters', 'wormRunAchievements',
  'chestWallet', 'chestRolling', 'rollCubieChest', 'finishChestRoll', 'chooseChestReward', 'exchangeChestGems', 'claimChestGems',
  'wormCombatMode', 'wormEnemiesEnabled', 'wormPauseMenuOpen',
  'demoWormCourse', 'demoWormLessonIndex', 'demoWormStarted', 'demoWormPrepared', 'demoWormAttempt',
  'demoWormComplete', 'demoWormFinished', 'demoWormCompleted', 'demoWormSkipped', 'demoSkipped', 'demoWormProgress',
  'demoWormTarget', 'demoWormHazardCleared',
  'demoChallengeHelpOpen', 'setWormChallengeHelp',
  'selectWormDemoScene', 'startWormDemoLesson', 'restartWormDemoLesson', 'nextWormDemoLesson', 'skipWormDemoLesson', 'finishWormDemo',
  'achievedWins', 'activeBet', 'activePackId', 'addDisparityDeath',
  'addDisparityDeathsBulk', 'addDisparityEliminatedFace', 'addDisparityEliminatedFacesBulk', 'addDisparityParityScore',
  'addToHistory', 'animState', 'autoRotateEnabled', 'beginDisparityRound',
  'betStreak', 'blackHolePulse', 'bumpRandomTick', 'buyItem',
  'cameraOrbitDir', 'cameraOrbitRequest', 'cascades', 'cashOutParityScore',
  'chaosCurrent', 'chaosLevel', 'chaosResyncEpoch', 'chaosStats',
  'chaosTarget',
  'clearActiveBet', 'clearAnimation', 'clearDisparityGame', 'clearHistory',
  'clearLastBetResult', 'clearLevel', 'completeCurrentLevel', 'completedLevels',
  'cubiePops', 'cubies', 'currentLevel', 'currentLevelData',
  'cursor', 'cycleTunnelDetail', 'cycleVisualMode', 'demoMode',
  'demoWormSteered', 'demoStep', 'disparityDeathByGridId', 'disparityDeaths', 'disparityEliminatedFaces',
  'disparityFlipCap', 'disparityGameLength', 'disparityParityScore', 'disparityRoundId',
  'disparityWinner', 'earnCoins', 'exitDemo', 'exploded',
  'explosionT', 'faceImages', 'faceRotationTarget', 'faceTextures',
  'flipFreeplay', 'flipHint', 'flipCheck', 'flipRun', 'flipSessionMenu', 'flipActiveMs',
  'firstFlipHighlightPair', 'flipMode', 'flipPulse', 'flipWaveOrigins',
  'gameStartTime', 'gameTime',
  'hasFlippedOnce', 'hasShuffled',
  'hollowMode', 'incrementMoves', 'initWormMode',
  'kociembaLayerHighlight', 'lastBetResult', 'lastRotation', 'lerpShaderValues',
  'markIntroSeen', 'markMobileHintShown', 'markTutorialDone',
  'mirrorMode', 'modeGate', 'modePlays',
  'moveHistory',
  'moves', 'ownedItems', 'parityCurrent', 'parityPoints',
  'parityTarget', 'pendingMove', 'perfReducedFX', 'popFromHistory',
  'randomMode', 'randomStyleTick', 'recordModePlay', 'refundActiveBet',
  'removeDisparityDeathsBulk',
  'removeDisparityEliminatedFacesBulk', 'requestChaosResync', 'resetGame',
  'rotationCountdown', 'rotationEpoch', 'savedCubeState', 'selectedTileForRotation',
  'setAchievedWins', 'setActiveBet', 'setActivePackId', 'setAnimState',
  'setAutoRotateEnabled', 'setBetStreak', 'setBlackHolePulse', 'setCascades',
  'setChaosCurrent', 'setChaosLevel', 'setChaosStats', 'setChaosTarget',
  'setCompletedLevels', 'setCubies', 'setCurrentLevel', 'setCurrentLevelData',
  'setCursor', 'setDemoStep', 'setDisparityFlipCap', 'setDisparityGameLength',
  'setDisparityWinner', 'setExploded', 'setExplosionT', 'setFaceImages',
  'setFaceRotationTarget', 'setFaceTextures', 'setFirstFlipHighlightPair', 'setFlipMode',
  'setFlipWaveOrigins', 'setGameStartTime', 'setGameTime',
  'setHasFlippedOnce',
  'setHasShuffled', 'setHollowMode', 'setKociembaLayerHighlight',
  'setLastBetResult',
  'setMirrorMode', 'setModeGate', 'setMoves', 'setParityCurrent', 'setParityTarget',
  'setPendingMove', 'setPerfReducedFX', 'setRandomMode', 'setRotatedCubies',
  'setRotationCountdown', 'setSavedCubeState', 'setSelectedTileForRotation', 'setSettings',
  'setShowAntipodalPiP', 'setShowCursor', 'setShowCutscene', 'setShowDevConsole',
  'setShowDisparityWinner', 'setShowFirstFlipCaption', 'setShowFirstFlipTutorial', 'setShowHelp',
  'setShowLeaderboard', 'setShowLevelSelect', 'setShowLevelTutorial', 'setShowMainMenu',
  'setShowMobileTouchHint', 'setShowNetPanel', 'setShowPackSelect', 'setShowSettings',
  'setShowTunnels', 'setShowTutorial', 'setShowWelcome', 'setShowWormDeathMenu',
  'setSize', 'setSolveFocusedStep', 'setSolveHighlights', 'setSolveModeActive',
  'setTeachModeActive', 'setTunnelDetail', 'setUpcomingRotation', 'setVictory',
  'setVisualMode', 'setWormAlive', 'setWormBodyTiles', 'setWormBoostState',
  'setWormCharacter', 'setWormColor', 'setWormControlMode', 'setWormCountdownStep',
  'wormAccessories', 'setWormAccessory',
  'setWormDeathDetails', 'setWormElementalTheme', 'setWormGamePhase', 'setWormHat', 'setWormHealedCount',
  'setWormHealerMode', 'setWormHealingProgress', 'setWormOnFlippedTile', 'setWormOrbCount',
  'setWormOrbInventory', 'setWormPaused', 'setWormPhase', 'setWormPowerups',
  'cascadeRun', 'cascadeBests', 'setWormSessionOrbs', 'setWormShowTrail', 'setWormSkin', 'setWormSpecials',
  'setWormCameraZoom', 'setWormSpeed', 'setWormTimeAlive', 'setWormTunnelCount',
  'setWormholeInterval', 'settings', 'showAntipodalPiP', 'showCursor',
  'showCutscene', 'showDevConsole', 'showDisparityWinner', 'showFirstFlipCaption',
  'showFirstFlipTutorial', 'showHelp', 'showLeaderboard', 'showLevelSelect',
  'showLevelTutorial', 'showMainMenu', 'showMobileTouchHint', 'showNetPanel',
  'projectiscopeEditing', 'showPackSelect', 'showSettings', 'showTunnels', 'showTutorial',
  'showWelcome', 'showWormDeathMenu', 'size', 'solveFocusedStep',
  'solveHighlights', 'solveModeActive', 'spendCoins', 'startDemo',
  'teachCourseActive', 'teachModeActive', 'toggleAntipodalPiP', 'toggleChaos', 'toggleDevConsole',
  'toggleExploded', 'toggleFlipMode', 'toggleHelp',
  'toggleHollowMode', 'toggleLeaderboard', 'toggleMirrorMode', 'toggleNetPanel',
  'toggleTunnels', 'toggleWormCameraHorizon', 'toggleWormControlMode', 'triggerCameraOrbit', 'tunnelBirths',
  'tunnelDeaths', 'tunnelDetail', 'tunnelPulses', 'upcomingRotation',
  'victory', 'visualMode', 'wormActiveTunnelColors', 'wormAlive',
  'wormBodyTiles', 'wormLengthTiles', 'wormBoostState', 'wormCameraHorizon', 'wormCameraZoom', 'wormCharacter', 'wormColor',
  'wormControlMode', 'wormCountdownStep', 'wormDeathDetails', 'wormElementalTheme', 'wormElementalPartner', 'wormFusionNotice', 'wormViewPower', 'wormGamePhase',
  'wormHat', 'wormHealedCount', 'wormHealerMode', 'wormHealingProgress', 'wormJumpRescueActive', 'wormRescueKind',
  'wormOrbShowerActive', 'wormMagnetActive', 'wormMagnetSeq', 'wormOnFlippedTile', 'wormOrbCount',
  'wormOrbFlash', 'wormOrbInventory', 'wormOrbPickups', 'wormPaused', 'wormPhase',
  'wormPowerups', 'wormExplodeActive', 'wormRocketActive', 'wormRunId', 'wormSessionOrbs', 'wormRunBestCombo', 'wormRunBests', 'wormFusionDiscovery', 'wormOpenPairs', 'wormTurnsLeft', 'wormSkillCallout',
  'wormShowTrail', 'wormSkin', 'wormSpecialNotice', 'wormSpecials',
  // Collapsed tunnels' pits (tunnelPits.js) and Mobi's in-play first-time lines.
  'wormPitGrids', 'wormMobiLine',
  'wormSpeed', 'wormTimeAlive', 'wormTunnelCount',
  'wormStationaryViewRequest', 'flipWormStationaryView', 'wormStationaryViewStep', 'turnWormStationaryView', 'wormSteadyViewStep', 'turnWormSteadyView', 'wormholeInterval'
];

describe('useGameStore surface', () => {
  it('exposes every expected key', () => {
    const actual = new Set(Object.keys(useGameStore.getState()));
    const missing = EXPECTED_KEYS.filter((k) => !actual.has(k));
    expect(missing).toEqual([]);
  });

  it('has not grown keys without updating this contract', () => {
    const expected = new Set(EXPECTED_KEYS);
    const added = Object.keys(useGameStore.getState()).filter((k) => !expected.has(k));
    expect(added).toEqual([]);
  });

  it('keeps every action callable', () => {
    const state = useGameStore.getState();
    const actions = Object.entries(state).filter(([, v]) => typeof v === 'function');
    expect(actions.length).toBeGreaterThan(100);
    for (const [name, fn] of actions) {
      expect(typeof fn, `${name} should be a function`).toBe('function');
    }
  });
});
