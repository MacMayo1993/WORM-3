import { springPadAt } from './healerWorm/trampoline.js';
import { segmentsToTiles } from './healerWorm/tileUnits.js';
import { queueOrbCascade } from './healerWorm/orbCascade.js';
import { STORY_DOUBLE_HEAL_WINDOW } from './healerWorm/healChain.js';
import { wormExpansion, publishWormExpansion } from './wormExpansion.js';
import { getStableKey, reverseTunnel } from './wormLogic.js';
import { holdsLevelClock } from './characterAbilities.js';
import { orbsCarried } from './healerWorm/economy.js';
import { storyLevel, storyOutcome } from './story/levels.js';
import { shouldFinishStory } from './story/starGoals.js';
import { storyHudSnapshot } from './story/hudSnapshot.js';
import { offerStoryBonus, offerStoryPower, recordStoryMechanic, storyTunnelHealGate } from './story/mastery.js';
import { queuedTunnelHeals } from './healerWorm/healReservations.js';
import { makeStoryCombat, stepStoryCombat } from './story/combat.js';
import { stageStory, storyMetrics, replenishStoryTunnel, replenishStoryOrbs } from './story/runtime.js';
import { wormEventChanges } from './wormEventChanges.js';
import { withPersistenceBatch } from '../utils/persistenceBatch.js';
import { cancelAmbientEncounter, makeAmbientCombat, stepAmbientCombat } from './combat/ambientCombat.js';
import { makeCombat, stepCombat, combatBridge, isFlippedEnemySource } from './combat/portalCombat.js';
import { wormDemoActive, wormDemoLesson } from '../game/wormDemoLessons.js';
import { demoCombatMouth, makeDemoCombat, isDemoCombatLesson } from './combat/demoCombat.js';
import { stageWormPractice, readWormPractice } from './healerWorm/demoPractice.js';
import { tunnelReadout } from './healerWorm/tunnelReadout.js';
import { tunnelEntryRule } from './healerWorm/padEntry.js';
import { signatureReadout } from './healerWorm/signatures.js';
import { litTiles } from './healerWorm/glowTrail.js';
import { steamTiles, frostTiles, addElementalPatch } from './healerWorm/elementalGameplay.js';
import { liveRotation } from './liveRotation.js';
import { resetTunnelState } from './tunnelProgressBridge.js';
import { resetRumble } from './rumbleBridge.js';
import { healBurstMap, healParticleMap } from '../3d/healBurstBridge.js';
// src/worm/useWormCrawler.js
//
// React adapter around the pure worm simulation core (healerWorm/wormSim.js).
//
// The sim owns ALL gameplay state in one plain object and is advanced by
// store-free functions; this hook supplies the `ctx` port (store reads, store
// writes, audio/haptics, tunnel lookup), wires the rotation-commit and reset
// lifecycles, and exposes the exact same `{ field: { current } }` API the
// renderers and wormHelpers have always consumed — each field is a live
// getter/setter alias onto the sim object, so consumers are unaffected by the
// extraction. See wormSim.js for the ctx contract.

import { useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { useGameStore, selectEffectiveFlipCap } from '../hooks/useGameStore.js';
import { useShallow } from 'zustand/react/shallow';
import { getManifoldGridId } from '../game/coordinates.js';
import { queueHealSeal } from './healSeal.js';
import { comboWindowLeft } from './healerWorm/orbCombo.js';
import { ORDERED_FUSIONS } from './healerWorm/elementalFusion.js';
import { SKILL_CALLOUTS, makeHopTracker, trackBodyHop } from './healerWorm/skillMoments.js';
import { getWormTunnelSnapshot } from './tunnelSnapshot.js';
import { guideMode, guideOn, makeGuideState, resetGuideState, stepGuide, stepStoryGuide } from './healerWorm/guideTargets.js';
import { burrowBridge, burrowEntryOpen } from './burrowBridge.js';
import { flipPadPair } from '../game/flipPad.js';
import { canFlipStickerPair, flipStickerPair } from '../game/manifoldLogic.js';
import { getManifoldMap } from '../game/manifoldMapStore.js';
import { healSticker } from '../game/cubeState.js';
import { resolveColors } from '../utils/colorSchemes.js';
import { FACE_COLORS } from '../utils/constants.js';
import { EARN_WORM_SURVIVAL_TICK, EARN_WORM_HEALED_FACE } from '../utils/economyConstants.js';
import { pruneExpiredFx } from '../utils/transientFx.js';
import { activateSticker } from '../3d/StickerAnimationManager.js';
import { createWormFeedback } from './wormFeedback.js';
import { setFeelEnabled, resumeFeel } from '../utils/feel.js';
import {
    ORB_SEGMENT_GROWTH,
    DEFAULT_POWERUP_COUNT,
    DEFAULT_WORMHOLE_FLIP_INTERVAL,
    WORM_MOVEMENT_SPEED_SCALE,
} from './healerWorm/constants.js';
import {
    makeWormSim,
    resetWormSim,
    stepWormSim,
    applyRotationToSim,
    killWormSim,
    queueTurn as queueTurnSim,
    jumpLiftOf,
    dropCutOrbs,
} from './healerWorm/wormSim.js';
import { getOrbColor, parseTileKey, _parseTile } from './wormHelpers.js';
import { wormClock } from './wormClock.js';
import { coachStepDoneBy } from './controlsCoach.js';
import { wormBuffs, resetWormBuffs } from './wormBuffs.js';
import { resetWormSegments } from './wormSegments.js';
import { ttAt } from './circularBuffers.js';
import { getSkin } from './wormCosmeticsData.js';
import { wormPress, pressTile, tickWormPress, resetWormPress, pressedTileCount } from './tilePressBridge.js';
import { BODY_BALL_SPACING, activeTunnelCap } from './healerWorm/constants.js';

// ── Tile press: the worm's weight, handed to the cube's stickers ──────────────
// The body lies along the tiles in sim.tileTrail (index 0 = the head's tile), and
// covers as many of them as its length reaches — the same span the self-collision
// check walks. Each covered tile is pressed, hardest under the head, so the dent
// tapers off down the body instead of every tile carrying the full weight.
//
// Gentle on purpose. At 0.55 the tail end sank to less than half depth, and since
// the tile's light is gated on contact it left a line of touched tiles visibly
// lighting to different degrees — the worm looked like it was pressing some tiles
// and merely brushing others. The taper is now enough to feel the weight fall off
// toward the tail, and not enough to split the lit path into strong and weak
// halves.
const PRESS_TAIL_FALLOFF = 0.22; // tail-end tiles press at (1 − this) of the head's

// Cached so the skin's colour is only looked up when the player actually changes it.
let _pressSkinId = null;

function publishTilePress(sim, size, ctx, delta) {
    // Only while the worm is out on the surface: mid-traversal it is inside the
    // cube, and the tiles it *was* on should be springing back, not held down.
    if (sim.alive && sim.phase === 'crawling') {
        const skinId = useGameStore.getState().wormSkin ?? 'slime';
        if (skinId !== _pressSkinId) {
            _pressSkinId = skinId;
            wormPress.color = getSkin(skinId).body;
        }

        const cubies = ctx.getCubies();
        const covered = pressedTileCount(sim.tailLength * BODY_BALL_SPACING, sim.tileTrail.count);
        const span = covered > 1 ? covered - 1 : 1;
        for (let i = 0; i < covered; i++) {
            const key = ttAt(sim.tileTrail, i);
            if (!key) continue;
            parseTileKey(key, _parseTile);
            const sticker = cubies?.[_parseTile.x]?.[_parseTile.y]?.[_parseTile.z]?.stickers?.[_parseTile.dirKey];
            if (!sticker) continue;
            const gridId = getManifoldGridId(sticker, size);
            // Pressure follows the occupied grid cell—the same canonical key the
            // body trail and StickerPlane use. The manifold ID is still the right
            // key for the animation registry because it identifies that sticker's
            // mounted tick callback.
            pressTile(key, 1 - PRESS_TAIL_FALLOFF * (i / span));
            // The sticker's own per-frame tick is opt-in (StickerAnimationManager),
            // so a tile has to be woken before it can sink. It puts itself back to
            // sleep once it has finished rebounding.
            activateSticker(gridId);
        }
    }

    // Runs even when the worm is not on the surface — that is exactly when the
    // tiles it just left need to be springing back.
    tickWormPress(delta);
}

// Collapsed tunnels' mouths for the renderers, as their stickers' grid ids
// (tunnelPits.js). A grid id travels with its sticker, so a slice turn carrying a
// pit republishes nothing; only a collapse or a heal changes the list, and only
// the cubies under it re-render.
const NO_PITS = Object.freeze([]);
// The guide (guideTargets.js), on the surface and between slice turns. Free play
// lights the items worth reaching (big boards by default); a Story level lights its
// own target once it has started, at any size. The demo and combat have their own
// markers. Off in the setting is off everywhere.
function publishGuide(sim, size, ctx, state, delta) {
    const st = useGameStore.getState();
    const mode = guideMode(st.settings);
    const story = !!st.wormStoryLevel;
    const on = sim.alive && sim.phase === 'crawling' && !liveRotation.active && !sim.restRead
        && ['active', 'finalHealing'].includes(st.wormGamePhase)
        && !st.demoMode && !st.wormCombatMode
        && (story ? st.wormStoryStarted && mode !== 'off' : guideOn(mode, size));
    if (!on) {
        resetGuideState(state);
        wormBuffs.guide = null;
        return;
    }
    wormBuffs.guide = story ? stepStoryGuide(state, st.wormStoryTarget)
        : stepGuide(state, sim, size, ctx, getWormTunnelSnapshot(st.cubies, size, st.rotationEpoch), delta);
}

function publishPits(sim, size, ctx, published) {
    if (sim.pitVersion === published.version) return;
    published.version = sim.pitVersion;
    const cubies = ctx.getCubies();
    const ids = [];
    for (const key of sim.pitTiles) {
        parseTileKey(key, _parseTile);
        const sticker = cubies?.[_parseTile.x]?.[_parseTile.y]?.[_parseTile.z]?.stickers?.[_parseTile.dirKey];
        if (sticker) ids.push(getManifoldGridId(sticker, size));
    }
    ids.sort();
    const list = ids.join('|');
    if (list === published.list) return;
    published.list = list;
    useGameStore.setState({ wormPitGrids: ids.length ? ids : NO_PITS });
}

export function useWormCrawler(size, cubies) {
    // Only the values that must RESET the run are subscribed reactively; everything
    // the sim reads per-frame (speed, control mode, pause, interval) goes through
    // ctx getters that read the store fresh, so changing them never re-renders here.
    const { wormRunId, wormOrbCount, wormholeInterval } = useGameStore(
        useShallow(s => ({
            wormRunId: s.wormRunId ?? 0,
            wormOrbCount: s.wormOrbCount ?? DEFAULT_POWERUP_COUNT,
            wormholeInterval: s.wormholeInterval ?? DEFAULT_WORMHOLE_FLIP_INTERVAL,
        }))
    );

    const sizeRef = useRef(size);
    sizeRef.current = size;

    // Drives the shared manifold-map owner; advances only on geometry changes (rotations).
    const rotationEpoch = useGameStore((s) => s.rotationEpoch);

    // ── The simulation state — one plain object, created once per mount ─────────
    const simRef = useRef(null);
    // What publishPits last wrote; reset with the run so a fresh sim republishes.
    const pitsPublishedRef = useRef({ version: -1, list: '' });
    const guideRef = useRef(null);
    if (guideRef.current === null) guideRef.current = makeGuideState();
    if (simRef.current === null) simRef.current = makeWormSim(size);

    const feedbackRef = useRef(null);
    const resumeFrameRef = useRef(false);
    if (!feedbackRef.current) feedbackRef.current = createWormFeedback();
    useEffect(() => {
        const sync = () => {
            const state = useGameStore.getState();
            setFeelEnabled({ sfx: state.settings?.sfx ?? true, haptics: state.settings?.haptics ?? true });
            feedbackRef.current.hold(!!state.wormPaused || !!state.wormJumpRescueActive || document.hidden);
        };
        sync();
        resumeFeel();
        const unsubscribe = useGameStore.subscribe(sync);
        const visibility = () => {
            // RAF can stop entirely in the background. Discard its catch-up delta
            // on return so a hidden tab cannot spend the rescue reaction window.
            if (document.hidden) resumeFrameRef.current = true;
            sync();
        };
        document.addEventListener('visibilitychange', visibility);
        return () => { unsubscribe(); document.removeEventListener('visibilitychange', visibility); feedbackRef.current.reset(); };
    }, []);

    const deathMenuTimer = useRef(null);
    const demoPracticeRef = useRef(null);
    const storyPracticeRef = useRef(null);
    const skillHopRef = useRef(makeHopTracker());
    const combatRunRef = useRef(null);
    useEffect(() => () => { combatBridge.current = null; }, []);

    // Simulation and portal visuals share one exact snapshot of committed cubies.
    // Rotation commits refresh this synchronously below; flips refresh in this effect.
    const tunnelLookupRef = useRef(new Map());
    const activeTunnelsRef = useRef([]);
    useEffect(() => {
        const snapshot = getWormTunnelSnapshot(cubies, size, rotationEpoch);
        tunnelLookupRef.current = snapshot.lookup;
        activeTunnelsRef.current = snapshot.tunnels;
        // The HUD's live progress (pairs still open): written only when it changes.
        if (useGameStore.getState().wormOpenPairs !== snapshot.tunnels.length) useGameStore.setState({ wormOpenPairs: snapshot.tunnels.length });
    }, [cubies, size, rotationEpoch]);

    // ── The ctx port: everything the sim needs from React-land / the store ──────
    // Built once; every method reads useGameStore.getState() fresh at call time,
    // matching the pre-extraction semantics exactly (the old tick did the same via
    // refs + getState()). Each write method is a 1:1 transplant of a former inline
    // store call-site.
    const ctxRef = useRef(null);
    if (ctxRef.current === null) {
        ctxRef.current = {
            // ── reads ───────────────────────────────────────────────────────────
            getCubies: () => useGameStore.getState().cubies,
            getRotationEpoch: () => useGameStore.getState().rotationEpoch,
            isBurrowFaceOpen: sticker => burrowEntryOpen(simRef.current.burrows.pairs.get(flipPadPair(sticker, sizeRef.current))),
            // A collapsed tunnel's mouth (tunnelPits.js): its pad has dropped into the slot.
            isPitFace: (x, y, z, dirKey) => simRef.current.pitTiles.size > 0 && simRef.current.pitTiles.has(`${x},${y},${z},${dirKey}`),
            getFlipCap: () => selectEffectiveFlipCap(useGameStore.getState()),
            getTunnelEntry: () => tunnelEntryRule(useGameStore.getState()),
            getGamePhase: () => useGameStore.getState().wormGamePhase,
            isDemoLesson: () => { const s = useGameStore.getState(); return s.demoMode && s.demoStep === 'worm-traversal'; },
            isCombatMode: () => useGameStore.getState().wormCombatMode,
            isStoryMode: () => !!useGameStore.getState().wormStoryLevel,
            getDoubleHealWindow: () => storyLevel(useGameStore.getState().wormStoryLevel)?.mechanics?.multiHeals ? STORY_DOUBLE_HEAL_WINDOW : 0,
            isStoryTunnelTrial: () => storyLevel(useGameStore.getState().wormStoryLevel)?.kind === 'tunnel',
            allowRingHeal: () => {
                const level = storyLevel(useGameStore.getState().wormStoryLevel);
                const p = storyPracticeRef.current;
                return !(level?.mechanics?.signatures && simRef.current.healed >= level.target - 1 &&
                    (p?.mechanics.signatures ?? 0) < level.mechanics.signatures);
            },
            // A Story level holds a tunnel heal back only when it would take a heal
            // the level must keep for a surround, or the last one before the
            // ability task is done (storyTunnelHealGate); the HUD names what's owed.
            tunnelHealGate: tunnel => {
                const level = storyLevel(useGameStore.getState().wormStoryLevel);
                if (!level?.mechanics) return null;
                // Heals already promised to other rides in flight are spent too
                // (healReservations.js); this tunnel's own is not counted against it.
                const sim = simRef.current;
                const healsLeft = Math.max(1, (level.target ?? 1) - (sim.healed ?? 0) - queuedTunnelHeals(sim, tunnel));
                return storyTunnelHealGate(level.mechanics, storyPracticeRef.current?.mechanics, sim.signature.mobiTunnel, tunnel, healsLeft);
            },
            allowTunnelHeal: tunnel => !ctxRef.current.tunnelHealGate(tunnel),
            // A skill moment (skillMoments.js): a callout in the HUD and a bright sting.
            onSkill: (kind) => {
                if (!SKILL_CALLOUTS[kind]) return;
                feedbackRef.current.emit(kind === 'core' ? 'corePass' : 'clutch');
                useGameStore.setState({ wormSkillCallout: { kind } });
            },
            onStoryMechanic: (key, id) => {
                const s = useGameStore.getState(), p = storyPracticeRef.current;
                const demo = demoPracticeRef.current;
                if (key === 'grassLaunch' && wormDemoActive(s) && !s.demoWormFinished &&
                    s.demoWormStarted && !s.demoWormComplete && s.wormAlive && !s.wormPaused &&
                    demo?.attempt === `${s.wormRunId}:${s.demoWormLessonIndex}:${s.demoWormAttempt}`)
                    demo.grassLaunch = true;
                if (p?.runId === s.wormRunId && s.wormStoryStarted && !s.wormStoryResult && s.wormAlive && !s.wormPaused)
                    recordStoryMechanic(p, key, id);
            },
            allowDemoSignature: () => ['signature', 'signature-showcase'].includes(wormDemoLesson(useGameStore.getState()).practiceId ?? wormDemoLesson(useGameStore.getState()).id),
            isPaused: () => !!useGameStore.getState().wormPaused || document.hidden,
            isJumpRescueEnabled: () => {
                const s = useGameStore.getState();
                return ['active', 'finalHealing'].includes(s.wormGamePhase);
            },
            getSpeed: () => {
                const s = useGameStore.getState();
                const speed = wormDemoActive(s) && s.demoWormCourse === 'challenges' ? wormDemoLesson(s).speed : s.wormSpeed;
                return (speed ?? 2) * WORM_MOVEMENT_SPEED_SCALE;
            },
            getControlMode: () => useGameStore.getState().wormControlMode ?? 'non-oriented',
            getWormholeInterval: () => useGameStore.getState().wormholeInterval ?? DEFAULT_WORMHOLE_FLIP_INTERVAL,
            getCharacter: () => useGameStore.getState().wormCharacter ?? 'classic',
            isPrismCharacter: () => (useGameStore.getState().wormCharacter ?? 'classic') === 'prism',
            getOrbInventory: () => useGameStore.getState().wormOrbInventory,
            getHealingProgress: () => useGameStore.getState().wormHealingProgress ?? {},
            getOrbColor: (faceId) => {
                const liveColors = resolveColors(useGameStore.getState().settings);
                return getOrbColor(faceId, liveColors);
            },
            getActiveTunnels: () => activeTunnelsRef.current,
            resolveTunnel: (x, y, z, dirKey) => {
                const hit = tunnelLookupRef.current.get(`${x},${y},${z},${dirKey}`);
                if (hit && !burrowEntryOpen(simRef.current.burrows.pairs.get(hit.tunnel.pairId))) return null;
                if (!hit) return null;
                if (hit.reversed) {
                    return {
                        tunnel: reverseTunnel(hit.tunnel),
                        tunnelKey: hit.tunnelKey,
                    };
                }
                return { tunnel: hit.tunnel, tunnelKey: hit.tunnelKey };
            },

            // ── effects ─────────────────────────────────────────────────────────
            feel: (event, opts) => feedbackRef.current.emit(event, opts),
            onJumpRescue: (active, kind = 'body') => useGameStore.setState({ wormJumpRescueActive: active, wormRescueKind: active ? kind : null }),
            onDeath: (details, timeAlive) => {
                const ending = useGameStore.getState();
                ending.finishWormXp(false, ending.wormRunId);
                // A run ending mid-buff must not leave a pill stranded on the death
                // screen — clear both the live readout and the store transitions.
                resetWormBuffs();
                resetWormSegments();
                useGameStore.setState({ wormExplodeActive: false, wormRocketActive: false, wormOrbShowerActive: false, wormMagnetActive: false, wormSpecialNotice: null, wormElementalTheme: null, wormElementalPartner: null, wormFusionNotice: null, wormViewPower: null });
                if (deathMenuTimer.current) {
                    clearTimeout(deathMenuTimer.current);
                    deathMenuTimer.current = null;
                }
                useGameStore.setState({
                    wormPhase: 'dead',
                    wormOnFlippedTile: false,
                    wormAlive: false,
                    showWormDeathMenu: false,
                    wormDeathDetails: details,
                    wormTimeAlive: timeAlive,
                });
                ending.recordWormRunBests(ending.wormRunId);
                // Let death state land first, then reveal menu for clearer sequencing.
                deathMenuTimer.current = setTimeout(() => {
                    const current = useGameStore.getState();
                    if (!current.demoMode) useGameStore.setState({ showWormDeathMenu: true });
                    deathMenuTimer.current = null;
                }, details?.reason === 'slice-rotation' ? 1400 : 520);
            },
            onTunnelEnter: (tunnel) => {
                const practice = storyPracticeRef.current;
                if (practice?.runId === useGameStore.getState().wormRunId) practice.pendingTunnel = tunnel.pairId || tunnel.id;
                const prevState = useGameStore.getState();
                prevState.recordWormXp('entry', 0, [tunnel.entryColor, tunnel.exitColor].sort().join(':'), prevState.wormRunId);
                const fc = resolveColors(prevState.settings, prevState.settings?.biomeMode?.faceAssignment) || FACE_COLORS;
                useGameStore.setState({
                    wormPhase: 'windup',
                    wormOnFlippedTile: false,
                    wormTunnelCount: (prevState.wormTunnelCount ?? 0) + 1,
                    showTunnels: true,
                    wormActiveTunnelColors: {
                        entryColor: fc[tunnel.entryColor] ?? FACE_COLORS[tunnel.entryColor] ?? '#00aaff',
                        exitColor: fc[tunnel.exitColor] ?? FACE_COLORS[tunnel.exitColor] ?? '#ff8800',
                    },
                });
            },
            onCrawlResume: () => {
                const resumed = useGameStore.getState();
                const practice = storyPracticeRef.current;
                if (practice?.runId === resumed.wormRunId && practice.pendingTunnel) {
                    practice.tunnels.add(practice.pendingTunnel); practice.pendingTunnel = null;
                }
                if (resumed.wormPhase === 'windout') {
                    resumed.recordWormXp('tunnels', resumed.wormTunnelCount, null, resumed.wormRunId);
                    resumed.recordWormMission('tunnels', resumed.wormTunnelCount, null, resumed.wormRunId);
                    if (resumed.wormAlive) resumed.sayMobiFirst('ride');
                }
                useGameStore.setState({
                    wormPhase: 'crawling',
                    wormOnFlippedTile: false,
                    showTunnels: true,
                    wormActiveTunnelColors: null,
                });
            },
            onPhase: (phase) => useGameStore.getState().setWormPhase(phase),
            onSteer: () => {
                const state = useGameStore.getState();
                if (state.demoMode && state.demoStep === 'worm-traversal' && !state.demoWormSteered) {
                    useGameStore.setState({ demoWormSteered: true });
                }
            },
            onBoostState: (state) => useGameStore.getState().setWormBoostState(state),
            onSurvivalTick: () => { const s = useGameStore.getState(); if (!s.demoMode && !s.wormCombatMode && !s.wormStoryLevel) s.earnCoins(EARN_WORM_SURVIVAL_TICK); },
            spawnWormholePair: (tile) => {
                useGameStore.setState((state) => {
                    const mm = getManifoldMap(state.cubies, sizeRef.current, state.rotationEpoch);
                    return {
                        cubies: flipStickerPair(state.cubies, sizeRef.current, tile.x, tile.y, tile.z, tile.dirKey, mm),
                    };
                });
                // New arrivals are queried in the same simulation tick. Do not
                // wait for React's effect to refresh the collision lookup.
                const live = useGameStore.getState();
                const snapshot = getWormTunnelSnapshot(live.cubies, sizeRef.current, live.rotationEpoch);
                tunnelLookupRef.current = snapshot.lookup;
                activeTunnelsRef.current = snapshot.tunnels;
            },
            canCreateMobiTunnel: tile => {
                const state = useGameStore.getState();
                const sticker = state.cubies?.[tile.x]?.[tile.y]?.[tile.z]?.stickers?.[tile.dirKey];
                return !!sticker && sticker.curr === sticker.orig && canFlipStickerPair(state.cubies, sizeRef.current,
                    tile.x, tile.y, tile.z, tile.dirKey, getManifoldMap(state.cubies, sizeRef.current, state.rotationEpoch));
            },
            createMobiTunnel: tile => {
                if (!ctxRef.current.canCreateMobiTunnel(tile)) return null;
                ctxRef.current.spawnWormholePair(tile);
                const state = useGameStore.getState();
                const snapshot = getWormTunnelSnapshot(state.cubies, sizeRef.current, state.rotationEpoch);
                tunnelLookupRef.current = snapshot.lookup;
                activeTunnelsRef.current = snapshot.tunnels;
                const resolved = ctxRef.current.resolveTunnel(tile.x, tile.y, tile.z, tile.dirKey);
                return resolved ? { ...resolved, stableKeys: [resolved.tunnel.entry, resolved.tunnel.exit].map(p =>
                    getStableKey(p.x, p.y, p.z, p.dirKey, state.cubies)) } : null;
            },
            onFlippedTile: (v) => useGameStore.getState().setWormOnFlippedTile(v),
            applyDeposit: (deposit, stableKey, entryFaceId) => {
                useGameStore.setState((state) => ({
                    wormBodyTiles: deposit.orbsLeft,
                    wormOrbInventory: deposit.nextInventory,
                    wormHealingProgress: {
                        ...(state.wormHealingProgress ?? {}),
                        [stableKey]: { deposited: deposit.nextDeposited, faceId: entryFaceId },
                    },
                }));
            },
            onTailShed: (inventory, orbCount) => useGameStore.setState({ wormOrbInventory: inventory, wormBodyTiles: orbCount }),
            // `recovered`: a dropped orb taken back after a cut. It restores the body and
            // its reserve, but it is not a new pickup for the run's tally or story goals.
            onOrbPickup: (faceId, orbCount, color, combo, segments = ORB_SEGMENT_GROWTH, recovered = false) => {
                const practice = storyPracticeRef.current;
                if (!recovered && practice?.runId === useGameStore.getState().wormRunId && faceId) practice.colors.add(faceId);
                useGameStore.setState((state) => ({
                    ...(recovered ? {} : wormEventChanges(state, 'orbs', (state.wormSessionOrbs ?? 0) + 1, faceId, state.wormRunId)),
                    wormBodyTiles: orbCount,
                    wormSessionOrbs: (state.wormSessionOrbs ?? 0) + (recovered ? 0 : 1),
                    wormRunBestCombo: Math.max(state.wormRunBestCombo ?? 0, (combo ?? 0) + 1),
                    // Drives the HUD's screen-edge confirmation flash. `seq` is what the
                    // HUD keys its animation off, so two pickups of the same colour still
                    // replay it. A magnet sweep collects several orbs inside one tick and
                    // React batches those writes, so the burst reads as one flash rather
                    // than a stutter of them.
                    wormOrbFlash: color
                        ? { color, combo: combo ?? 0, seq: (state.wormOrbFlash?.seq ?? 0) + 1 }
                        : state.wormOrbFlash,
                    ...(!recovered && faceId ? {
                        wormOrbPickups: {
                            ...(state.wormOrbPickups ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }),
                            [faceId]: (state.wormOrbPickups?.[faceId] ?? 0) + 1,
                        },
                    } : {}),
                    ...(faceId ? {
                        wormOrbInventory: {
                            ...(state.wormOrbInventory ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }),
                            [faceId]: (state.wormOrbInventory?.[faceId] ?? 0) + segments,
                        },
                    } : {}),
                }));
            },
            onPowerupsChanged: (list) => useGameStore.getState().setWormPowerups(list),
            onSpecialsChanged: (list) => useGameStore.getState().setWormSpecials(list),
            // ── Buff publication ────────────────────────────────────────────────
            // The store carries ONLY the transitions that mount/unmount HUD elements.
            // Remaining time lives on the wormBuffs bridge, mirrored from the sim each
            // tick, so the countdown freezes with the simulation during a pause or a
            // tunnel transit instead of running off a wall clock.
            onExpansionAmount: (amount) => {
                if (publishWormExpansion(amount)) useGameStore.setState({ explosionT: amount });
            },
            onExplodeState: (active) => useGameStore.setState({ wormExplodeActive: active }),
            onRocketState: (active) => {
                wormBuffs.rocketActive = active;
                if (useGameStore.getState().wormRocketActive !== active) {
                    useGameStore.setState({ wormRocketActive: active });
                }
            },
            onOrbShowerState: seconds => {
                wormBuffs.orbShowerT = seconds;
                useGameStore.setState({ wormOrbShowerActive: seconds > 0 });
            },
            // Called only on real transitions — start, refresh, expiry — so writing
            // unconditionally is still two or three store writes per magnet. `seq`
            // bumps on a refresh as well, which is what lets the strip rescale its
            // fill to the new maximum immediately instead of at the next transition.
            onMagnetState: (seconds, maxSeconds) => {
                wormBuffs.magnetT = seconds;
                wormBuffs.magnetMaxT = maxSeconds ?? seconds;
                useGameStore.setState((state) => ({
                    wormMagnetActive: seconds > 0,
                    wormMagnetSeq: (state.wormMagnetSeq ?? 0) + 1,
                }));
            },
            // Elemental wash: the store carries only the active element key (null when
            // none), enough for the atmosphere overlay to mount/unmount and the HUD to
            // show a pill. The remaining seconds ride the wormBuffs bridge like the
            // magnet's, so the countdown freezes with the simulation.
            onViewPower: (type, seconds) => {
                wormBuffs.viewPowerT = seconds;
                useGameStore.setState({ wormViewPower: type });
            },
            onElementalTheme: (type, maxSeconds, partner = null) => {
                const state = useGameStore.getState();
                state.recordWormXp('element', 0, type ?? null, state.wormRunId);
                wormBuffs.elementalT = type ? (maxSeconds ?? 0) : 0;
                wormBuffs.elementalMaxT = type ? (maxSeconds ?? 0) : 0;
                const pair = type ? partner ?? null : null;
                const live = useGameStore.getState();
                if (live.wormElementalTheme !== (type ?? null) || live.wormElementalPartner !== pair) {
                    useGameStore.setState({ wormElementalTheme: type ?? null, wormElementalPartner: pair });
                }
            },
            onFusion: (key) => {
                useGameStore.setState((state) => ({
                    wormFusionNotice: { key, seq: (state.wormFusionNotice?.seq ?? 0) + 1 },
                }));
                // A recipe made for the first time is a discovery (NEW RECIPE in the HUD).
                const recipe = ORDERED_FUSIONS[key];
                if (recipe) useGameStore.getState().discoverWormFusion(recipe.id);
            },
            onSpecialSpawned: (type) => useGameStore.setState((state) => ({
                wormSpecialNotice: { kind: 'spawn', type, seq: (state.wormSpecialNotice?.seq ?? 0) + 1 },
            })),
            onSpecialExpired: (type) => useGameStore.setState((state) => ({
                wormSpecialNotice: { kind: 'expire', type, seq: (state.wormSpecialNotice?.seq ?? 0) + 1 },
            })),
            applyHeal: (entry, exitTile, stableKey, healedCount) => {
                const sz = sizeRef.current;
                const st = useGameStore.getState();
                let healed = healSticker(st.cubies, sz, entry.x, entry.y, entry.z, entry.dirKey);
                healed = healSticker(healed, sz, exitTile.x, exitTile.y, exitTile.z, exitTile.dirKey);
                // The pair goes home together, so both mouths play the seal.
                queueHealSeal(healed, sz, [entry, exitTile]);
                // Match a manual cube-mode flip: both antipodal endpoint cubies hop
                // outward while their stickers animate back to the restored color.
                const now = performance.now();
                const pops = {
                    [`${entry.x},${entry.y},${entry.z}`]: { startMs: now, durationMs: 500 },
                    [`${exitTile.x},${exitTile.y},${exitTile.z}`]: { startMs: now, durationMs: 500 },
                };
                const newProgress = { ...(st.wormHealingProgress ?? {}) };
                // Either direction can have an earlier partial deposit. The pair
                // seals together, so neither mouth may carry credit into a re-open.
                const healedProgressKeys = [
                    ...(Array.isArray(stableKey) ? stableKey : [stableKey]),
                    getStableKey(entry.x, entry.y, entry.z, entry.dirKey, st.cubies),
                    getStableKey(exitTile.x, exitTile.y, exitTile.z, exitTile.dirKey, st.cubies),
                ];
                for (const key of healedProgressKeys) if (key) delete newProgress[key];
                useGameStore.setState(state => {
                    const event = wormEventChanges(state, 'healed', healedCount, null, state.wormRunId);
                    return {
                        ...event,
                        cubies: healed,
                        cubiePops: { ...pruneExpiredFx(state.cubiePops, now), ...pops },
                        wormHealingProgress: newProgress,
                        wormHealedCount: healedCount,
                        parityPoints: Math.max(0, (event.parityPoints ?? state.parityPoints ?? 0) +
                            (!state.demoMode && !state.wormCombatMode && !state.wormStoryLevel ? Math.round(EARN_WORM_HEALED_FACE) : 0)),
                    };
                });
                // Publish the entire heal before the worker resync reads it.
                if (st.chaosLevel > 0) useGameStore.getState().requestChaosResync();
            },
        };
    }

    // ── Per-frame drive ──────────────────────────────────────────────────────────
    const tick = useCallback((delta, hazards = {}) => {
        if (resumeFrameRef.current && !document.hidden) { delta = 0; resumeFrameRef.current = false; }
        const sim = simRef.current;
        const state = useGameStore.getState();
        feedbackRef.current.advance(delta);
        const story = storyLevel(state.wormStoryLevel);
        if (story && state.wormGamePhase === 'active' && storyPracticeRef.current?.runId !== state.wormRunId && !liveRotation.active) {
            const practice = stageStory(sim, sizeRef.current, story);
            storyPracticeRef.current = { ...practice, runId: state.wormRunId, rotationEpoch: state.rotationEpoch };
            resetWormBuffs(); resetWormSegments(); resetWormPress();
            useGameStore.setState({ cubies: practice.cubies, wormOrbInventory: practice.inventory,
                wormPowerups: sim.powerups.slice(), wormSpecials: sim.specials.slice(), wormBodyTiles: orbsCarried(sim.tailLength), wormPhase: 'crawling',
                wormStoryTarget: practice.target, wormStoryReady: true, wormPaused: true });
            return;
        }
        const demo = wormDemoActive(state) && !state.demoWormFinished;
        const lesson = wormDemoLesson(state);
        const attempt = `${state.wormRunId}:${state.demoWormLessonIndex}:${state.demoWormAttempt}`;
        if (demo && ['active', 'finalHealing'].includes(state.wormGamePhase) && !state.wormPauseMenuOpen && !liveRotation.active && demoPracticeRef.current?.attempt !== attempt) {
            if (deathMenuTimer.current) { clearTimeout(deathMenuTimer.current); deathMenuTimer.current = null; }
            const practice = stageWormPractice(sim, sizeRef.current, lesson, ctxRef.current.getOrbColor);
            demoPracticeRef.current = { ...practice, attempt, rotationEpoch: state.rotationEpoch };
            // Reset the bridge on every lesson, including retries and skips.
            sim.combat = isDemoCombatLesson(lesson.practiceId ?? lesson.id) &&
                isFlippedEnemySource(practice.cubies, demoCombatMouth(sizeRef.current, sim.pos))
                ? makeDemoCombat(sizeRef.current, sim.pos, lesson) : null;
            combatBridge.current = sim.combat;
            resetWormBuffs(); resetWormSegments(); resetWormPress();
            // A lesson/retry resets the sim without remounting this hook. Clear
            // the same expansion used by cubies, pickups and tunnel anchors too;
            // the reset sim has no remaining timer to close the old visual pose.
            wormExpansion.amount = 0;
            useGameStore.setState({ cubies: practice.cubies, wormPowerups: sim.powerups, wormSpecials: sim.specials,
                wormCharacter: lesson.character ?? 'glow',
                exploded: false, explosionT: 0,
                wormOrbInventory: practice.inventory, wormBodyTiles: lesson.id === 'heal' ? 2 : 0,
                wormOrbPickups: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
                wormSessionOrbs: 0, wormRunBestCombo: 0, wormRunBests: null, wormTunnelCount: 0, wormHealedCount: 0, wormHealingProgress: {},
                // A retry can interrupt a rescue or a tunnel ride. Reset the
                // HUD mirrors with the sim, or stale rescue UI disables steering.
                wormPhase: 'crawling', wormAlive: true, wormPaused: true, wormJumpRescueActive: false, wormRescueKind: null,
                wormActiveTunnelColors: null, demoWormStarted: false, demoWormPrepared: true, wormOnFlippedTile: false, wormDeathDetails: null,
                wormExplodeActive: false, wormRocketActive: false, wormOrbShowerActive: false, wormMagnetActive: false, wormElementalTheme: null, wormElementalPartner: null, wormFusionNotice: null, wormViewPower: null, wormSpecialNotice: null,
                wormBoostState: 'ready', wormOrbFlash: null, demoWormSteered: false, demoWormTarget: practice.target,
                demoWormProgress: '', demoWormHazardCleared: null });
            return; // Let the shared tunnel snapshot observe the staged board first.
        }
        if (state.wormCombatMode && state.wormGamePhase === 'active' && combatRunRef.current !== state.wormRunId) {
            const practice = stageWormPractice(sim, sizeRef.current, { id: 'heal' });
            sim.moveDir = 'right';
            sim.combat = makeCombat(sizeRef.current, practice.target);
            combatBridge.current = sim.combat;
            combatRunRef.current = state.wormRunId;
            resetWormBuffs(); resetWormSegments(); resetWormPress();
            useGameStore.setState({ cubies: practice.cubies, wormOrbInventory: practice.inventory,
                wormBodyTiles: 2, wormPowerups: [], wormSpecials: [], wormPhase: 'crawling',
                wormPaused: true, wormHealedCount: 0, wormHealingProgress: {}, wormOnFlippedTile: false });
            return;
        }
        if (state.wormEnemiesEnabled && !state.wormCombatMode && !state.demoMode && state.wormHealerMode &&
            state.wormGamePhase === 'active' && !sim.combat) {
            sim.combat = story?.mechanics?.kills ? makeStoryCombat(sizeRef.current) : makeAmbientCombat(sizeRef.current);
            combatBridge.current = sim.combat;
        }
        const combatHeld = state.wormPaused || document.hidden || sim.jumpRescueT > 0 || !sim.alive || sim.phase !== 'crawling' ||
            sim.tunnelPassages.length > 0 || sim.healPauseT > 0 || sim.cutFocusT > 0 ||
            sim.elementalFocusT > 0 || !!sim.signature.sweep || sim.rocketActive || liveRotation.active ||
            state.wormGamePhase !== 'active';
        // Snapshot before stepping: the reveal's final tick reaches zero but
        // still returns without advancing gameplay, so Story must hold it too.
        const elementalRevealHeld = sim.elementalFocusT > 0;
        sim.orbCascadeBombTiles = hazards.bombTiles ?? [];
        withPersistenceBatch(() => stepWormSim(sim, delta, sizeRef.current, ctxRef.current));
        // A jump that carried the head over its own body and landed it alive.
        if (trackBodyHop(sim, skillHopRef.current, sizeRef.current)) ctxRef.current.onSkill('hop');
        const lengthTiles = segmentsToTiles(sim.tailLength);
        if (useGameStore.getState().wormLengthTiles !== lengthTiles) {
            useGameStore.setState({ wormLengthTiles: lengthTiles });
        }
        burrowBridge.current = sim.burrows;
        feedbackRef.current.tunnel(sim.phase, sim.tunnelProgress, sim.alive);
        if (sim.combat) {
            const c = sim.combat;
            c.held = combatHeld || sim.jumpRescueHeld || sim.phase !== 'crawling' || sim.tunnelPassages.length > 0 || !sim.alive;
            const previousKills = c.kills, previousShots = c.shotsFired, previousDrops = c.dropsCollected;
            const previousHits = c.shotsHit, previousAmmo = c.ammo, previousLight = c.lightHits, previousSlam = c.slamHits;
            const combatPlayer = {
                head: sim.pos, heading: sim.moveDir, position: sim.headInterpPos.toArray(),
                // The destination tile is committed before the visible head finishes
                // crossing. Read this AFTER stepWormSim, including the entry frame.
                aimBlocked: sim.interpT < 1 && (sim.crossingCorner ||
                    !!(sim.prevTile && sim.prevTile.dirKey !== sim.pos.dirKey)),
                blocked: c.held, protected: sim.isJumping || sim.rocketActive || sim.landingGraceT > 0,
                portalOpen: sim.healed === 0, canFinish: sim.phase === 'crawling' && sim.tunnelPassages.length === 0,
                phase: state.wormGamePhase, alive: sim.alive, healed: sim.healed,
                rotating: liveRotation.active, hazardBusy: !!hazards.busy,
                element: sim.elementalType, elementT: sim.elementalT,
                lockedTile: null,
                // The Glow Worm's painted trail, read only while an enemy is on the board.
                // Steam's fire trail scalds the same way, so it joins the wall.
                lit: () => steamTiles(sim, litTiles(sim)),
                // Fusion frost and Coldfire's blue trail freeze an enemy that steps on them.
                frost: () => frostTiles(sim),
                // Spring's touchdown, for the few tenths of a second it stands.
                slam: sim.signature.slamT > 0 ? sim.signature.slam : null,
            };
            const onContact = health => {
                if (health <= 0) killWormSim(sim, ctxRef.current, { reason: 'portal-crawler' });
                else ctxRef.current.feel('shieldHit');
            };
            const current = useGameStore.getState();
            if (c.ambient) {
                const tunnels = getWormTunnelSnapshot(current.cubies,sizeRef.current,current.rotationEpoch).tunnels
                    .filter(hit => !sim.voidTunnelKeys.has(hit.tunnelKey) && burrowEntryOpen(sim.burrows.pairs.get(hit.tunnel.pairId)) &&
                        isFlippedEnemySource(current.cubies, hit.tunnel.entry) && isFlippedEnemySource(current.cubies, hit.tunnel.exit));
                if (c.story) stepStoryCombat(c, delta, combatPlayer, story?.mechanics?.kills ?? 0, tunnels, onContact);
                else stepAmbientCombat(c,delta,combatPlayer,tunnels,onContact);
            } else {
                combatPlayer.portalSpawnOpen = isFlippedEnemySource(current.cubies, c.portal);
                stepCombat(c,delta,combatPlayer,onContact);
            }
            if (sim.alive) {
                if (c.shotsFired > previousShots) ctxRef.current.feel('shot');
                if (c.kills > previousKills) ctxRef.current.feel('enemyDown');
                else if (c.shotsHit > previousHits || c.lightHits > previousLight || c.slamHits > previousSlam) ctxRef.current.feel('shotHit');
                if (c.dropsCollected > previousDrops) ctxRef.current.feel('orb');
                else if (previousAmmo === 0 && c.ammo > 0) ctxRef.current.feel('recharge');
            }
            if (c.won && !state.wormPaused) useGameStore.setState({ wormPaused: true, wormTimeAlive: Math.floor(sim.timeAlive) });
        }

        if (demo && state.demoWormStarted && demoPracticeRef.current?.attempt === attempt && !state.wormPaused &&
            (sim.alive || lesson.id === 'caution-fall') && !state.demoWormComplete) {
            const result = readWormPractice(sim, demoPracticeRef.current, lesson, useGameStore.getState(), sizeRef.current, delta);
            if (result.done || result.progress !== state.demoWormProgress) {
                useGameStore.setState({ demoWormProgress: result.progress,
                    // Practice stays live after success. Timed challenges
                    // pause on their result so the player can choose what is next.
                    ...(result.done ? { demoWormComplete: true,
                        ...(lesson.challenge ? { wormPaused: true } : {}),
                        demoWormCompleted: [...new Set([...state.demoWormCompleted, lesson.id])] } : {}) });
            }
            if (result.failed) killWormSim(sim, ctxRef.current, { reason: 'challenge-timeout' });
        }
        if (story && state.wormStoryStarted && !state.wormPaused && !document.hidden && sim.alive && !state.wormStoryResult && storyPracticeRef.current?.runId === state.wormRunId) {
            const live = useGameStore.getState();
            const replenished = replenishStoryTunnel(sim, storyPracticeRef.current, live, sizeRef.current, activeTunnelsRef.current.length);
            if (replenished) { useGameStore.setState({ cubies: replenished }); return; }
            // Observe a landing even if it immediately triggers the next rescue.
            // Rescue and pickup reveals hold the deadline/par clock until play resumes, and
            // so does Book's Time Out while it runs.
            const metrics = storyMetrics(sim, storyPracticeRef.current, story, live, activeTunnelsRef.current,
                sim.jumpRescueHeld || elementalRevealHeld || holdsLevelClock(sim.signature) ? 0 : delta);
            if (!sim.jumpRescueHeld && !live.animState && !liveRotation.active && sim.cutFocusT <= 0 && sim.healPauseT <= 0) {
                const offered = offerStoryPower(sim, storyPracticeRef.current, story, sizeRef.current, live.cubies);
                const bonus = offerStoryBonus(sim, storyPracticeRef.current, story, sizeRef.current, live.cubies);
                if (offered || bonus) useGameStore.setState({ wormSpecials: sim.specials.slice(), wormPowerups: sim.powerups.slice() });
            }
            if (!elementalRevealHeld && replenishStoryOrbs(sim, storyPracticeRef.current, live, sizeRef.current, delta)) {
                useGameStore.setState({ wormPowerups: sim.powerups.slice() });
            }
            const outcome = storyOutcome(story, metrics);
            const practice = storyPracticeRef.current;
            // One marker: a pending power first, then the level's own target (an
            // unvisited pair, or the staged body crossing until the first clearance).
            if (story.mechanics || story.kind === 'tunnel' || story.kind === 'jump') {
                const kindTarget = story.kind === 'tunnel' ? metrics.nextTarget
                    : story.kind === 'jump' && !(metrics.bodyJumps > 0) ? practice.target ?? null : null;
                const target = (story.mechanics && sim.specials[0]) || kindTarget;
                if (live.wormStoryTarget !== target) useGameStore.setState({ wormStoryTarget: target });
            }
            const hud = storyHudSnapshot(practice.hud, story, metrics, state.wormRunId, outcome);
            if (hud !== practice.hud) {
                practice.hud = hud;
                useGameStore.setState({ wormStoryProgress: hud.progress, wormStoryChecklist: hud.checklist });
            }
            if (!sim.jumpRescueHeld) {
                if (shouldFinishStory(story, metrics, outcome)) live.completeWormStory(state.wormRunId, metrics);
                else if (metrics.elapsed >= story.limit) killWormSim(sim, ctxRef.current, { reason: 'story-timeout', levelId: story.id });
            }
        }
        // Publish the wormhole countdown and the run's clock through the plain bridge
        // (pause menu snapshot). The store's wormTimeAlive is written only at death
        // and at a win, so the pause card read 0:00 for the whole run from it.
        wormClock.countdown = sim.wormholeCountdown;
        wormClock.timeAlive = sim.timeAlive;
        wormBuffs.jumpRescueT = sim.jumpRescueT;
        // Mirror the authoritative buff clocks for the HUD. Plain field writes, so a
        // per-frame refresh costs nothing and freezes whenever the sim does.
        wormBuffs.tunnelNeeds = tunnelReadout(sim, sizeRef.current, ctxRef.current);
        const trailing = sim.tunnelPassages.at(-1);
        wormBuffs.tunnelTail = sim.alive && trailing && !trailing.clearCueSent ? {
            exit: trailing.tunnel?.exit,
            heals: !!trailing.heal || sim.tunnelPassages.some(p => p.tunnelKey === trailing.tunnelKey && p.heal),
        } : null;
        wormBuffs.tunnelTailClear = sim.alive && sim.tailClearCueT > 0;
        wormBuffs.tunnelCrossing = sim.alive && !!sim.activeTunnel && sim.phase !== 'windout';
        wormBuffs.signature = sim.alive ? signatureReadout(sim, sizeRef.current, ctxRef.current) : null;
        wormBuffs.elementalAbilities = sim.alive ? sim.elementalAbilities : null;
        wormBuffs.waterMomentum = sim.waterMomentum;
        wormBuffs.springReady = !sim.isJumping && !sim.rocketActive && !liveRotation.active && !sim.restRead
            && sim.phase === 'crawling' && !!springPadAt(sim);
        let springs = sim.bouncePads.size;
        for (const patch of sim.elementalPatches.values()) if (patch.type === 'grass') springs++;
        wormBuffs.springCount = springs;
        wormBuffs.meltdownT = sim.meltdownT;
        wormBuffs.staticT = sim.staticT;
        wormBuffs.explodeT = sim.explodeT;
        wormBuffs.orbShowerT = sim.orbShowerT;
        wormBuffs.magnetT = sim.magnetT;
        wormBuffs.magnetMaxT = sim.magnetMaxT;
        wormBuffs.orbCombo = sim.orbCombo;
        wormBuffs.orbComboLeft = sim.alive ? comboWindowLeft(sim) : 0;
        wormBuffs.rocketActive = sim.rocketActive;
        wormBuffs.viewPowerT = sim.viewPowerT;
        wormBuffs.elementalT = sim.elementalT;
        wormBuffs.elementalMaxT = sim.elementalMaxT;
        // Reference-copied, not cloned: the sim snapshots a fresh object per claim
        // and never mutates it, so the skin can compare identity to detect a new
        // claim without allocating anything per frame.
        wormBuffs.elementalOrigin = sim.elementalOrigin;
        publishTilePress(sim, sizeRef.current, ctxRef.current, delta);
        publishPits(sim, sizeRef.current, ctxRef.current, pitsPublishedRef.current);
        publishGuide(sim, sizeRef.current, ctxRef.current, guideRef.current, delta);
    }, []);

    const queueTurn = useCallback((dir) => {
        const sim = simRef.current, state = useGameStore.getState(), c = sim.combat;
        if (state.wormCombatMode && dir === 'combat-start') {
            if (c && !c.started && state.wormGamePhase === 'active' && !state.wormPauseMenuOpen) {
                c.started = true; useGameStore.setState({ wormPaused: false });
            }
            return;
        }
        if (dir === 'jump-release') { queueTurnSim(sim, dir); return; }
        if (dir === 'fire-stop') { if (c) c.fireHeld = false; return; }
        if (state.wormPaused || !sim.alive) return;
        // Watch-only lessons use the real simulation while withholding player
        // movement. Pause and lesson Replay/Next remain available in the HUD.
        if (wormDemoActive(state) && !state.demoWormFinished && wormDemoLesson(state).preview) return;
        // The first-run coach's step ends on its key, whatever the sim makes of it
        // (a jump that answers a rescue prompt counts).
        const learned = coachStepDoneBy(state, dir);
        if (learned) state.learnControl(learned.id);
        if (sim.jumpRescueT > 0) { queueTurnSim(sim, dir); return; }
        if (dir === 'fire' || dir === 'fire-start') {
            if (c?.started && (!c.ambient || c.encounter) && !c.won && sim.alive && !state.wormPaused && !c.held && sim.phase === 'crawling') { c.fireRequested = true; if (dir === 'fire-start') c.fireHeld = true; }
            return;
        }
        if (state.wormCombatMode && (!c?.started || c.won || state.wormPaused)) return;
        queueTurnSim(sim, dir);
    }, []);

    const killWorm = useCallback((details = null) => {
        killWormSim(simRef.current, ctxRef.current, details);
    }, []);

    // Lightning landed on `tile`: a bare tile flips into a wormhole (when the board is under
    // its tunnel cap) and a hole already there is struck too. Either way the tunnel is left
    // charged, so riding it pays part of its heal toll. Returns the tunnel, or null when nothing opened.
    const strikeTile = useCallback(tile => {
        const sim = simRef.current;
        const ctx = ctxRef.current;
        let resolved = ctx.resolveTunnel(tile.x, tile.y, tile.z, tile.dirKey);
        if (!resolved) {
            if (activeTunnelsRef.current.length >= activeTunnelCap(sizeRef.current)) return null;
            resolved = ctx.createMobiTunnel(tile);
        }
        if (!resolved) return null;
        sim.chargedTunnels.add(resolved.tunnelKey);
        return resolved;
    }, []);

    const jumpLift = useCallback(() => jumpLiftOf(simRef.current), []);

    // ── Run reset (retry / new setup / size change) ─────────────────────────────
    // Reset and stage before paint: the camera/body must never render the previous
    // run between initWormMode and the first simulation tick.
    useLayoutEffect(() => {
        const sim = simRef.current;
        if (deathMenuTimer.current) { clearTimeout(deathMenuTimer.current); deathMenuTimer.current = null; }
        demoPracticeRef.current = null;
        storyPracticeRef.current = null;
        combatRunRef.current = null; sim.combat = null; combatBridge.current = null;
        feedbackRef.current.reset();
        wormExpansion.amount = 0;
        useGameStore.setState({ exploded: false, explosionT: 0, wormExplodeActive: false });
        resetTunnelState();
        resetRumble();
        healBurstMap.clear();
        healParticleMap.clear();
        resetWormSim(sim, size, { orbCount: wormOrbCount, wormholeInterval });
        skillHopRef.current = makeHopTracker();
        burrowBridge.current = sim.burrows;
        resetWormBuffs();
        resetWormSegments();
        resetWormPress();
        const state = useGameStore.getState();
        const story = storyLevel(state.wormStoryLevel);
        let storyStart = null;
        if (story && !liveRotation.active) {
            const practice = stageStory(sim, size, story);
            storyPracticeRef.current = { ...practice, runId: state.wormRunId, rotationEpoch: state.rotationEpoch };
            storyStart = { cubies: practice.cubies, wormOrbInventory: practice.inventory,
                wormStoryTarget: practice.target, wormStoryReady: true, wormPaused: true };
        }
        useGameStore.getState().setWormBoostState('ready');
        pitsPublishedRef.current = { version: -1, list: '' };
        resetGuideState(guideRef.current);
        useGameStore.setState({
            wormPitGrids: NO_PITS,
            wormMobiLine: null,
            wormPowerups: sim.powerups,
            wormSpecials: [],
            wormExplodeActive: false, wormRocketActive: false,
            wormOrbShowerActive: false, wormMagnetActive: false,
            wormMagnetSeq: 0,
            wormSpecialNotice: null,
            wormElementalTheme: null, wormElementalPartner: null, wormFusionNotice: null, wormViewPower: null,
            wormOrbFlash: null,
            wormBodyTiles: 0,
            wormLengthTiles: segmentsToTiles(sim.tailLength),
            wormOrbInventory: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
            wormOrbPickups: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
            wormHealingProgress: {},
            wormHealedCount: 0,
            wormAlive: true,
            wormJumpRescueActive: false, wormRescueKind: null,
            showWormDeathMenu: false,
            wormDeathDetails: null,
            wormPhase: 'crawling',
            wormOnFlippedTile: false,
            // NOTE: do NOT reset wormPaused here. initWormMode sets it to true so
            // the scramble animation plays before gameplay begins; HealerWormMode3DWrapper
            // releases it to false after the countdown finishes.
            wormTimeAlive: 0,
            wormTunnelCount: 0,
            ...storyStart,
        });
        wormClock.countdown = wormholeInterval;
        wormClock.timeAlive = 0;
    }, [size, wormRunId, wormOrbCount, wormholeInterval]);

    useEffect(() => () => {
        resetTunnelState();
        resetRumble();
        healBurstMap.clear();
        healParticleMap.clear();
        if (burrowBridge.current === simRef.current.burrows) burrowBridge.current = null;
        if (deathMenuTimer.current) {
            clearTimeout(deathMenuTimer.current);
            deathMenuTimer.current = null;
        }
        wormExpansion.amount = 0;
        useGameStore.setState({ exploded: false, explosionT: 0, wormExplodeActive: false });
        // Leaving worm mode entirely: the bridges are module-level state that would
        // otherwise still be holding the last run's buff (and its dents) when the
        // mode remounts.
        resetWormBuffs();
        resetWormSegments();
        resetWormPress();
        useGameStore.setState({ wormExplodeActive: false, wormRocketActive: false, wormOrbShowerActive: false, wormMagnetActive: false, wormSpecialNotice: null, wormViewPower: null, wormJumpRescueActive: false, wormRescueKind: null, wormPitGrids: NO_PITS });
    }, []);

    // When a cube rotation commits, transform the whole sim (worm, powerups, trails,
    // step-history bake, in-flight tunnel) so everything follows its tile.
    useEffect(() => {
        let lastCommittedRotation = useGameStore.getState().lastRotation;
        const unsub = useGameStore.subscribe(
            s => s.rotationEpoch,
            () => {
                const st = useGameStore.getState();
                const rot = st.lastRotation;
                if (!rot || rot === lastCommittedRotation) return;
                lastCommittedRotation = rot;
                cancelAmbientEncounter(simRef.current.combat);
                // Keep coordinate readers synchronous with the committed cubies.
                // applyRotationToSim may immediately re-check a rest-read ring; waiting
                // for the React effect below would expose the pre-commit tunnel mouths.
                const snapshot = getWormTunnelSnapshot(st.cubies, sizeRef.current, st.rotationEpoch);
                tunnelLookupRef.current = snapshot.lookup;
                activeTunnelsRef.current = snapshot.tunnels;
                // ONE call for the whole move, however many planes it turned. This used
                // to loop applyRotationToSim once per layer, and the first layer cleared
                // the worm's crossing protection before the second was applied — so a
                // worm crossing into the second plane had its destination rotated away
                // (size 3, protected destination {0,2,2,PZ}, commit row 0 then row 2:
                // it came out at {0,2,0,NX}). Each plane still remaps its own cells by
                // its own direction; that now happens inside the transaction.
                applyRotationToSim(
                    simRef.current, sizeRef.current, ctxRef.current, rot,
                    {
                        inOpeningScramble: st.wormGamePhase === 'scrambling',
                        paused: st.wormPaused ?? false,
                    }
                );
            }
        );
        return unsub;
    }, []);

    // ── Public API ───────────────────────────────────────────────────────────────
    // Same shape the renderers/wormHelpers have always used: every field is a
    // { current } accessor. Each one is a live alias onto the sim object (getter +
    // setter), so both reads (renderers) and writes (cutWormTail, rideLiveRotation)
    // hit the single source of truth. Built once — the object identity is stable
    // across renders.
    const apiRef = useRef(null);
    if (apiRef.current === null) {
        const f = (key) => ({
            get current() { return simRef.current[key]; },
            set current(v) { simRef.current[key] = v; },
        });
        apiRef.current = {
            storyBombsNeeded: () => {
                const s = useGameStore.getState(), p = storyPracticeRef.current;
                return p?.runId === s.wormRunId && (p.mechanics.bombs ?? 0) < (storyLevel(s.wormStoryLevel)?.mechanics?.bombs ?? 0);
            },
            recordStoryBomb: id => ctxRef.current.onStoryMechanic('bombs', id),
            rewardBombDisarm: tile => queueOrbCascade(simRef.current, 'bomb', tile),
            signature: f('signature'),
            elementalPatches: f('elementalPatches'),
            bouncePads: f('bouncePads'),
            elementalAbilities: f('elementalAbilities'),
            timeAlive: f('timeAlive'),
            pos: f('pos'),
            moveDir: f('moveDir'),
            phase: f('phase'),
            tunnelProgress: f('tunnelProgress'),
            tunnelRide: f('tunnelRide'),
            activeTunnel: f('activeTunnel'),
            tunnelPassages: f('tunnelPassages'),
            onFlippedTile: f('onFlippedTile'),
            interpT: f('interpT'),
            crawlDistance: f('crawlDistance'),
            prevWorldPos: f('prevWorldPos'),
            rotationDeparture: f('rotationDeparture'),
            curWorldPos: f('curWorldPos'),
            prevTile: f('prevTile'),
            restRead: f('restRead'),
            crossingCorner: f('crossingCorner'),
            jumpT: f('jumpT'),
            jumpSpan: f('jumpSpan'),
            isJumping: f('isJumping'),
            rocketActive: f('rocketActive'),
            rocketT: f('rocketT'),
            expansionAmount: f('expansionAmount'),
            rocketFlight: f('rocketFlight'),
            landingGraceT: f('landingGraceT'),
            orbShowerT: f('orbShowerT'),
            magnetT: f('magnetT'),
            pendingOrbAttractionsRef: f('pendingOrbAttractions'),
            droppedOrbs: f('droppedOrbs'),
            pendingDropDissolves: f('pendingDropDissolves'),
            // Scatter a cut tail's orbs around the cut (droppedOrbs.js), or regrow them under Earth.
            dropOrbs: (drop) => dropCutOrbs(simRef.current, sizeRef.current, ctxRef.current, drop),
            specials: f('specials'),
            pendingSpecialFlashRef: f('pendingSpecialFlash'),
            headInterpPos: f('headInterpPos'),
            padFlight: f('padFlight'),
            onRaisedPlatform: f('onRaisedPlatform'),
            raisedDeparture: f('raisedDeparture'),
            currentNormal: f('currentNormal'),
            tailLength: f('tailLength'),
            bodyGait: f('bodyGait'),
            stepHistory: f('stepHistory'),
            orbPickupColorsRef: f('orbPickupColors'),
            orbPickupFaceIdsRef: f('orbPickupFaceIds'),
            orbPickupSegmentsRef: f('orbPickupSegments'),
            colorEpochRef: f('colorEpoch'),
            voidTunnelKeysRef: f('voidTunnelKeys'),
            chargedTunnels: f('chargedTunnels'),
            rand: f('rand'),
            elementalType: f('elementalType'),
            elementalPair: f('elementalPair'),
            fusionBursts: f('fusionBursts'),
            waterMomentum: f('waterMomentum'),
            staticT: f('staticT'),
            powerups: f('powerups'),
            // The open tunnels a strike charged; a key whose tunnel is gone (healed, expired) is dropped.
            chargedMouths: () => {
                const charged = simRef.current.chargedTunnels;
                if (!charged.size) return null;
                const open = activeTunnelsRef.current;
                for (const key of charged) if (!open.some(hit => hit.tunnelKey === key)) charged.delete(key);
                return open.filter(hit => charged.has(hit.tunnelKey));
            },
            strikeTile,
            // A fusion's strike lays a trail tile, frost or pad through the sim's own rule.
            addPatch: (tile, type, extra = null) => addElementalPatch(simRef.current, tile, type, extra),
            tunnelUseCountsRef: f('tunnelUseCounts'),
            willHealRef: f('willHeal'),
            healFiredRef: f('healFired'),
            pendingHealBurstRef: f('pendingHealBurst'),
            healPauseT: f('healPauseT'),
            healFocusTile: f('healFocusTile'),
            healBeatSeq: f('healBeatSeq'),
            corePass: f('corePass'),
            healBeatTier: f('healBeatTier'),
            cutFocusT: f('cutFocusT'),
            jumpRescueHeld: f('jumpRescueHeld'),
            cautionFall: f('cautionFall'),
            cutFocusPos: f('cutFocusPos'),
            cutFocusSlice: f('cutFocusSlice'),
            elementalFocusT: f('elementalFocusT'),
            elementalT: f('elementalT'),
            elementalMaxT: f('elementalMaxT'),
            pendingOrbFlashRef: f('pendingOrbFlash'),
            tileTrail: f('tileTrail'),
            pathHistory: f('pathHistory'),
            timeAliveRef: f('timeAlive'),
            feel: ctxRef.current.feel,
            jumpLift,
            tick,
            queueTurn,
            killWorm,
        };
    }
    return apiRef.current;
}
