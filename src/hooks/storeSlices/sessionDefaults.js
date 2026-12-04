/**
 * sessionDefaults.js — the field sets a session resets.
 *
 * These factories are the single source of truth for "what does a finished
 * Disparity round / worm run leave behind". resetGame and initWormMode spread
 * them rather than re-listing the fields; two hand-maintained copies had
 * already drifted apart once (see the note on the disparity factory).
 */

// Exported so the hooks that push history inline (useCubeState's rotate/flip
// batches) trim to the same depth the store's own addToHistory does — three
// hand-copied `.slice(-10)`s had to agree by convention before this.
export const MAX_UNDO_HISTORY = 10;

// Disparity-specific runtime fields reset on session start/end.
//
// This is the ONE list of what a Disparity session leaves behind. resetGame used
// to re-enumerate most of it by hand and the two copies had drifted apart: the
// inline list forgot disparityParityScore (so a new game inherited the previous
// session's un-cashed winnings), while the factory forgot
// tunnelDeaths. Both spread this now — add new session fields here only.
export const makeDisparityRuntimeDefaults = state => ({
  // Reset can pre-empt the worker STOP effect. Cash out earned manual PP before clearing it.
  ...(state?.cascadeRun && state.disparityParityScore > 0 && {
    parityPoints: state.parityPoints + state.disparityParityScore,
  }),
  chaosExperience: null,
  cascadeRun: null,
  chaosFocusFaces: [],
  disparityDeaths: [],
  disparityDeathByGridId: {},
  disparityWinner: null,
  showDisparityWinner: false,
  disparityEliminatedFaces: [],
  disparityParityScore: 0,
  cascades: [],
  // Transient FX maps — animations from a previous session are irrelevant.
  cubiePops: {},
  tunnelBirths: {},
  tunnelPulses: {},
  tunnelDeaths: {},
  // The first-strike pick. Session state, not setup: every exit that resets the
  // session (Home, reset, a mode switch) must also drop the prompt and its aim,
  // or the prompt outlives the round and can launch chaos behind the menu.
  chaosIgnition: null,
  chaosIgnitionPicking: false,
  chaosOpening: false,
});

// Worm session fields reset on each worm run.
export const makeWormSessionDefaults = () => ({
  showCutawayLens: false,
  wormStoryLevel: null, wormStoryStarted: false, wormStoryReady: false, wormStoryTarget: null, wormStoryProgress: '', wormStoryChecklist: null, wormStoryResult: null,
  demoWormSteered: false,
  wormHealedCount: 0,
  wormPhase: 'crawling',
  wormOnFlippedTile: false,
  wormBodyTiles: 0,
  wormLengthTiles: 0,
  wormPowerups: [],
  // Hovering rocket/magnet orbs currently on the board, plus the buffs they grant.
  // wormMagnetBuff is { startedAt, duration } while active (null otherwise) so the
  // HUD can time its own countdown without the sim writing state every frame.
  wormSpecials: [],
  // Buff TRANSITIONS only — enough to mount/unmount the HUD strip. Remaining time
  // lives on the wormBuffs bridge (mirrored from the sim each tick), so a paused or
  // mid-tunnel countdown freezes with the simulation instead of a wall clock.
  wormExplodeActive: false,
  wormRocketActive: false,
  wormOrbShowerActive: false,
  wormMagnetActive: false,
  wormMagnetSeq: 0,
  // Active elemental wash ('water'|'fire'|'grass'|'ice') or null — drives the
  // ElementalAtmosphere overlay and the HUD's element pill. Remaining seconds
  // ride the wormBuffs bridge, not the store.
  wormElementalTheme: null,
  // The element fused with wormElementalTheme (elementalFusion.js), or null.
  wormElementalPartner: null,
  // The fusion just made, for the HUD's FUSION banner: { key: 'water>fire', seq }, or null.
  wormFusionNotice: null,
  wormFusionDiscovery: null,
  wormViewPower: null,
  // { kind: 'spawn'|'expire', type, seq } — drives the HUD's special notice toast.
  wormSpecialNotice: null,
  // Grid ids of the stickers whose tunnels collapsed into pits (tunnelPits.js).
  wormPitGrids: [],
  // A line Mobi says in play the first time something happens: { id, text, seq }.
  wormMobiLine: null,
  // { color, combo, seq } for the most recent orb pickup — drives the HUD's
  // screen-edge confirmation flash.
  wormOrbFlash: null,
  wormCombatMode: false,
  wormEnemiesEnabled: true,
  wormAlive: true,
  showWormDeathMenu: false,
  wormDeathDetails: null,
  wormPaused: false,
  wormPauseMenuOpen: false,
  wormBoostState: 'ready',
  wormJumpRescueActive: false,
  wormRescueKind: null,
  wormTimeAlive: 0,
  wormTunnelCount: 0,
  wormOrbInventory: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
  // Actual pickups this run, independent of combo growth, spending and recovery.
  wormOrbPickups: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
  wormHealingProgress: {},
  wormGamePhase: 'scrambling',
  wormCountdownStep: null,
  wormSessionOrbs: 0,
  wormRunBestCombo: 0,
  wormRunBests: null,
  wormOpenPairs: 0,
  wormSkillCallout: null,
  wormTurnsLeft: null,
  wormMission: null,
  wormMissionCounters: { orbs: 0, tunnels: 0, healed: 0 },
  wormRunAchievements: [],
  wormActiveTunnelColors: null,
});
