import { useEffect, useRef } from 'react';
import { useGameStore } from './useGameStore.js';
import { buildManifoldGridMap, findAntipodalStickerByGrid } from '../game/manifoldLogic.js';
import { ANTIPODAL_COLOR } from '../utils/constants.js';
import { chaosStormEvents, stormMeshIndex } from '../game/chaosStormEvents.js';
import { pushChaosStormEvents, clearChaosStorm } from '../manifold/chaosStormBridge.js';
import { clearCubieKicks } from '../3d/cubieKick.js';
import { resolveColors } from '../utils/colorSchemes.js';
import { pruneExpiredFx } from '../utils/transientFx.js';
import { isChaosSizeSupported } from '../utils/chaosSetup.js';

const MAX_CASCADES = 4;

// A chaos kill severs its wormhole. Manual flips have always handed TunnelSnap
// the pair's endpoints so the cord visibly breaks; chaos kills now do the same
// instead of the cord blinking out on the next render.
function chaosTunnelDeaths(events, size, prevDeaths, now) {
  const overloads = events.filter((ev) => ev.type === 'overload' && ev.to);
  if (!overloads.length) return null;
  const settings = useGameStore.getState().settings;
  const palette = resolveColors(settings, settings?.biomeMode?.faceAssignment) || {};
  const next = { ...pruneExpiredFx(prevDeaths, now) };
  for (const ev of overloads) {
    next[ev.pairId] = {
      startMs: now,
      durationMs: 900,
      meshIdx1: stormMeshIndex(ev.from, size),
      meshIdx2: stormMeshIndex(ev.to, size),
      dirKey1: ev.from.dirKey,
      dirKey2: ev.to.dirKey,
      color1: palette[ANTIPODAL_COLOR[ev.from.curr]] ?? '#ffffff',
      color2: palette[ANTIPODAL_COLOR[ev.to.curr]] ?? '#ffffff',
    };
  }
  return next;
}

function makeCowWriter(state) {
  let next = state;
  const touchedCubies = new Map();

  const cloneLayerIfNeeded = (x) => {
    if (next === state) next = state.slice();
    if (next[x] === state[x]) next[x] = state[x].slice();
  };

  const getCubieForWrite = (x, y, z) => {
    const key = `${x},${y},${z}`;
    const cached = touchedCubies.get(key);
    if (cached) return cached;
    cloneLayerIfNeeded(x);
    if (next[x][y] === state[x][y]) next[x][y] = state[x][y].slice();
    const cloned = { ...next[x][y][z], stickers: { ...next[x][y][z].stickers } };
    next[x][y][z] = cloned;
    touchedCubies.set(key, cloned);
    return cloned;
  };

  return { get: () => next, getCubieForWrite };
}

function applyChaosFlipsBatch(state, flips, size, manifoldMap, flipCap) {
  if (!flips?.length || !manifoldMap) return state;

  const { get, getCubieForWrite } = makeCowWriter(state);

  const applyOne = (loc) => {
    if (!loc) return;
    const c = getCubieForWrite(loc.x, loc.y, loc.z);
    const st = c.stickers[loc.dirKey];
    if (!st) return;
    const currentFlips = st.flips || 0;
    if (currentFlips >= flipCap) return;
    c.stickers[loc.dirKey] = {
      ...st,
      curr: ANTIPODAL_COLOR[st.curr],
      flips: Math.min(flipCap, currentFlips + 1),
    };
  };

  for (const [x, y, z, dirKey] of flips) {
    const sticker = state[x]?.[y]?.[z]?.stickers?.[dirKey];
    if (!sticker) continue;
    const anti = findAntipodalStickerByGrid(manifoldMap, sticker, size);
    applyOne({ x, y, z, dirKey });
    applyOne(anti);
  }

  return get();
}

function applyChaosRecoveriesBatch(state, recoveries, size, manifoldMap, flipCap) {
  if (!recoveries?.length || !manifoldMap) return state;

  const { get, getCubieForWrite } = makeCowWriter(state);

  const recoverOne = (loc) => {
    if (!loc) return;
    const c = getCubieForWrite(loc.x, loc.y, loc.z);
    const st = c.stickers[loc.dirKey];
    if (!st) return;
    const currentFlips = st.flips || 0;
    // Mirror the worker's guard exactly: dead tiles (at the cap) never recover.
    // Without the cap check the main thread could revive a pair member the
    // worker skipped, permanently desyncing the two copies of the cube.
    if (currentFlips <= 0 || currentFlips >= flipCap) return;
    c.stickers[loc.dirKey] = {
      ...st,
      curr: ANTIPODAL_COLOR[st.curr],
      flips: currentFlips - 1,
    };
  };

  for (const [x, y, z, dirKey] of recoveries) {
    const sticker = state[x]?.[y]?.[z]?.stickers?.[dirKey];
    if (!sticker) continue;
    const anti = findAntipodalStickerByGrid(manifoldMap, sticker, size);
    recoverOne({ x, y, z, dirKey });
    recoverOne(anti);
  }

  return get();
}

export function useChaosWorker({
  chaosMode,
  chaosLevel,
  size,
  cubies,
  cubiesRef,
  disparityFlipCap,
  explosionT,
  animState,
  rotationEpoch,
  setCubies,
  setCascades,
  disparityRef,
  flipPctRef,
  addDisparityDeathsBulk,
  addDisparityEliminatedFacesBulk,
  chaosResyncEpoch,
}) {
  const projectiscopeEditing = useGameStore(s => s.projectiscopeEditing);
  const workerRef = useRef(null);
  const manifoldMapRef = useRef(null);
  const disparityFlipCapRef = useRef(disparityFlipCap);
  const lastStatsFlushRef = useRef(0);
  const winnerTimeoutRef = useRef(null);
  // Generation guard — bumped on START and on every full resync (reset/shuffle/size
  // change). Stamped into those worker messages and echoed back on each TICK, so flip
  // batches computed from a superseded cube (in flight when the player resets) are
  // dropped instead of dirtying the freshly-reset board.
  const genRef = useRef(0);
  // Running seed for the storm's render events (bolt shapes, spark scatter).
  const stormSeedRef = useRef(0);

  useEffect(() => {
    disparityFlipCapRef.current = disparityFlipCap;
  }, [disparityFlipCap]);

  useEffect(() => {
    const worker = new Worker(new URL('../workers/chaosWorker.js', import.meta.url), { type: 'module' });
    workerRef.current = worker;

    // If the sim thread ever crashes mid-round the game would otherwise freeze
    // silently with a wager on the table. Ending the round via setChaosLevel(0)
    // reuses the STOP path below: the stamped bet is refunded, the parity score
    // is cashed out, and lingering cascade visuals are cleared.
    const failRound = (err) => {
      console.error('[chaosWorker] worker error — ending chaos round safely', err);
      useGameStore.getState().setChaosLevel(0);
    };
    worker.onerror = failRound;
    worker.onmessageerror = failRound;

    worker.onmessage = (e) => {
      if (e.data.payload?.gen != null && e.data.payload.gen !== genRef.current) return;
      if (e.data.type === 'METRICS') {
        // Initial snapshot posted on START so HUDs have data before the first tick.
        useGameStore.getState().setChaosStats(e.data.payload.metrics);
        return;
      }
      if (e.data.type === 'REVIVE') {
        // The worker reconciled its death ledger against a cube we sent it and
        // found tiles it had buried that are alive again (the player healed
        // them). Drop those death records so the ALIVE counter, the death log
        // and the tiles on screen agree.
        const { revived, restoredFaces } = e.data.payload || {};
        if (revived?.length) useGameStore.getState().removeDisparityDeathsBulk(revived);
        if (restoredFaces?.length) useGameStore.getState().removeDisparityEliminatedFacesBulk(restoredFaces);
        return;
      }
      if (e.data.type !== 'TICK') return;
      if (useGameStore.getState().chaosLevel <= 0 || useGameStore.getState().disparityWinner) return;
      // Drop flip batches from a superseded run — the cube was reset/shuffled/resized
      // after the worker computed this TICK, so applying it would dirty the new board.
      if (e.data.payload?.gen != null && e.data.payload.gen !== genRef.current) return;
      const { flips, cascades, recoveries, deaths, eliminatedFaces, winner, finalState, metrics, ignition } = e.data.payload;

      // Store ids for this tick's bolts, minted here so the storm can retire the
      // HUD's matching entry when its bolt finishes.
      const tickNow = Date.now();
      const appendedCascades = cascades?.length > 0
        ? cascades.map((c, i) => ({
          ...c,
          id: tickNow + i + Math.random(),
          key: `${c.from?.join(',')}→${c.to?.join(',')}`,
        }))
        : null;

      // Describe the tick to the storm BEFORE its flips land: the events need
      // each tile's pre-flip state (a first flip opens a wormhole) and the board
      // the worker computed against. Flips never move stickers, so a manifold map
      // from any earlier tick still locates every twin.
      if (appendedCascades || ignition || flips?.length > 0 || recoveries?.length > 0 || deaths?.length > 0) {
        const live = useGameStore.getState();
        if (!manifoldMapRef.current) manifoldMapRef.current = buildManifoldGridMap(live.cubies, size);
        const { events, nextSeed } = chaosStormEvents(
          { cascades, flips, recoveries, deaths, ignition },
          live.cubies,
          size,
          manifoldMapRef.current,
          disparityFlipCapRef.current,
          { seed: stormSeedRef.current, cascadeIds: appendedCascades?.map((c) => c.id) ?? [] }
        );
        stormSeedRef.current = nextSeed;
        pushChaosStormEvents(events);
        if (live.showTunnels) {
          const tunnelDeaths = chaosTunnelDeaths(events, size, live.tunnelDeaths, performance.now());
          if (tunnelDeaths) useGameStore.setState({ tunnelDeaths });
        }
      }

      if (flips?.length > 0 || recoveries?.length > 0) {
        // Compose against the LATEST store state via the functional updater —
        // NOT cubiesRef.current. The ref only catches up on a React re-render,
        // so when two TICKs are handled before the next commit (the worker posts
        // a chain tick and a Conway tick back-to-back every Conway cadence), the
        // second handler read a stale ref and setCubies(value) clobbered the
        // first tick's flips. Those flips never reached the visible cube even
        // though the worker's authoritative state — where deaths are detected —
        // kept them, so the winner fired while many tiles still looked alive.
        // Reading state.cubies at apply time makes the batches accumulate.
        setCubies((prev) => {
          // manifoldMapRef may have been invalidated (set to null) by the
          // rotationEpoch effect below — rebuild lazily here, on the next flip,
          // instead of eagerly on every rotation. Flips never move stickers, so a
          // map built from `prev` stays valid across composed flip-only updates.
          if (!manifoldMapRef.current) {
            manifoldMapRef.current = buildManifoldGridMap(prev, size);
          }
          let next = prev;
          if (flips?.length > 0) {
            next = applyChaosFlipsBatch(next, flips, size, manifoldMapRef.current, disparityFlipCapRef.current);
          }
          if (recoveries?.length > 0) {
            next = applyChaosRecoveriesBatch(next, recoveries, size, manifoldMapRef.current, disparityFlipCapRef.current);
          }
          return next;
        });
      }

      if (appendedCascades) {
        setCascades((prev) => {
          const merged = [...prev, ...appendedCascades];
          // Drop oldest entries when over the cap — skip entries with missing coords
          // to avoid passing malformed data into ChaosWave's geometry creation.
          const valid = merged.filter(c => c?.from && c?.to);
          return valid.length > MAX_CASCADES ? valid.slice(-MAX_CASCADES) : valid;
        });
      }

      if (deaths?.length > 0) {
        const now = Date.now();
        const seen = useGameStore.getState().disparityDeathByGridId || {};
        const deduped = deaths.filter((d) => d?.gridId && !seen[d.gridId]);
        if (deduped.length > 0) {
          addDisparityDeathsBulk(deduped.map((d, i) => ({ id: now + i + Math.random(), ...d })));
        }
      }

      if (eliminatedFaces?.length > 0) {
        addDisparityEliminatedFacesBulk(eliminatedFaces);
      }

      // Reconcile the rendered board before recording the final burst.
      if (finalState && winner?.length) setCubies(finalState);
      useGameStore.getState().recordChaosTick(e.data.payload);

      if (winner?.length) {
        // Flush any lingering bolt visuals when the winner pair is finalized.
        setCascades([]);
        clearChaosStorm();
        const finalWinner = winner;
        useGameStore.getState().setDisparityWinner({ pair: finalWinner });
        const winnerState = useGameStore.getState().disparityWinner;
        const winnerGeneration = genRef.current;
        const announce = () => {
          const live = useGameStore.getState();
          if (live.chaosLevel > 0 && live.disparityWinner === winnerState && genRef.current === winnerGeneration) {
            live.setShowDisparityWinner(true);
          }
        };
        // Let death animations finish, then hold the marked final pair briefly
        // before opening results. The winner is already frozen above.
        // Track the timer so exiting chaos mode inside the window cancels it —
        // otherwise the winner screen pops over whatever mode the player is in.
        if (winnerTimeoutRef.current) clearTimeout(winnerTimeoutRef.current);
        winnerTimeoutRef.current = setTimeout(() => {
          winnerTimeoutRef.current = null;
          announce();
        }, 1800);
      }

      if (metrics) {
        disparityRef.current = metrics.disparity;
        flipPctRef.current = metrics.flipPct;
        // Throttle store updates to ~3×/s instead of every TICK (~5-12×/s).
        // The refs above are updated immediately for internal consumers;
        // only the TopMenuBar HUD subscription needs the store write.
        const now = performance.now();
        if (now - lastStatsFlushRef.current > 300) {
          lastStatsFlushRef.current = now;
          useGameStore.getState().setChaosStats(metrics);
        }
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
      if (winnerTimeoutRef.current) {
        clearTimeout(winnerTimeoutRef.current);
        winnerTimeoutRef.current = null;
      }
    };
    // disparityFlipCap is intentionally excluded: the handler reads disparityFlipCapRef
    // (synced above) and flip-cap changes are propagated via the dedicated SET_FLIP_CAP
    // effect below. Including the raw value here would terminate and recreate the whole
    // worker thread on every flip-cap change instead of sending a lightweight message.
  }, [addDisparityDeathsBulk, addDisparityEliminatedFacesBulk, cubiesRef, disparityRef, flipPctRef, setCascades, setCubies, size]);

  useEffect(() => {
    const worker = workerRef.current;
    if (!worker) return;

    // Also guard restored/directly installed state that bypasses store actions.
    // Fall through to the normal STOP/refund/cleanup path for an unsafe board.
    if (chaosMode && !isChaosSizeSupported(size)) useGameStore.getState().setChaosLevel(0);
    if (chaosMode && isChaosSizeSupported(size)) {
      clearChaosStorm();
      manifoldMapRef.current = buildManifoldGridMap(cubies, size);
      // The player's first strike, handed to the sim once. Consumed here so the
      // pick marker leaves the tile and the next round starts without one.
      const ignition = useGameStore.getState().chaosIgnition;
      useGameStore.getState().setChaosIgnition(null);
      useGameStore.getState().setChaosIgnitionPicking(false);
      const live = useGameStore.getState();
      const run = live.cascadeRun?.roundId === live.disparityRoundId ? live.cascadeRun : null;
      useGameStore.getState().clearDisparityGame();
      useGameStore.getState().startChaosExperience(run);
      genRef.current += 1;
      worker.postMessage({
        type: 'START',
        payload: {
          cubies,
          size,
          chaosLevel,
          disparityFlipCap,
          cascade: !!run,
          explosionT,
          animating: !!animState || projectiscopeEditing,
          ignition: ignition?.gridId ? { gridId: ignition.gridId } : null,
          gen: genRef.current,
        },
      });
      return;
    }

    worker.postMessage({ type: 'STOP' });
    setCascades([]);
    clearChaosStorm();
    clearCubieKicks();
    if (winnerTimeoutRef.current) {
      clearTimeout(winnerTimeoutRef.current);
      winnerTimeoutRef.current = null;
    }
    // Chaos stopped without this round resolving — refund any bet stamped for
    // it. (A resolved bet was already cleared by the resolver; a bet placed
    // for the *next* round hasn't been stamped with a roundId yet, so it is
    // deliberately left alone.)
    const bet = useGameStore.getState().activeBet;
    if (bet && bet.roundId != null) {
      useGameStore.getState().refundActiveBet();
    }
    // Tiles healed before the round was abandoned were still earned — cash the
    // parity score out rather than letting clearDisparityGame discard it.
    useGameStore.getState().cashOutParityScore();
    useGameStore.setState({ cascadeRun: null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaosMode, size]);

  useEffect(() => {
    if (!workerRef.current || !chaosMode || !isChaosSizeSupported(size)) return;
    // Use cubiesRef to read current state without triggering on every chaos flip.
    // This effect must only fire on actual cube rotations (rotationEpoch), not on
    // every disparity flip — otherwise the worker state rolls back to the main
    // thread's lagging snapshot and M2/corner stickers spaz from being re-flipped.
    const lastRotation = useGameStore.getState().lastRotation;
    if (lastRotation) {
      // Single-slice rotation: replay the lightweight move params on the worker's
      // own state instead of structured-cloning the entire cubies array across the
      // postMessage boundary. Invalidate the cached manifold map rather than rebuild
      // it eagerly — the next TICK that actually applies a flip will rebuild it lazily.
      manifoldMapRef.current = null;
      workerRef.current.postMessage({ type: 'ROTATE_SLICE', payload: lastRotation });
    } else {
      // Full resync (size change, shuffle reset, loaded state) — no single move to
      // replay, so fall back to a full clone + eager rebuild. Bump the generation so
      // any flip TICKs already in flight (computed from the pre-reset cube) are dropped
      // instead of dirtying the board the player just reset. Rotations (ROTATE_SLICE
      // above) deliberately keep their generation so in-flight flips stay in sync with
      // the worker's replayed state.
      genRef.current += 1;
      manifoldMapRef.current = buildManifoldGridMap(cubiesRef.current, size);
      workerRef.current.postMessage({ type: 'SYNC_CUBIES', payload: { cubies: cubiesRef.current, gen: genRef.current } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaosMode, rotationEpoch]);

  // Out-of-band cube edits (the player's heal wave) bump chaosResyncEpoch. The
  // worker owns a private copy of the cube, so without this push it keeps
  // spreading damage the player already cleared and its death ledger drifts
  // away from the board — which is exactly what made the ALIVE counter
  // disagree with the un-tombstoned tiles on screen.
  useEffect(() => {
    if (!workerRef.current || !chaosMode || !isChaosSizeSupported(size) || !chaosResyncEpoch || useGameStore.getState().disparityWinner) return;
    genRef.current += 1;
    manifoldMapRef.current = buildManifoldGridMap(cubiesRef.current, size);
    workerRef.current.postMessage({ type: 'SYNC_CUBIES', payload: { cubies: cubiesRef.current, gen: genRef.current } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaosResyncEpoch]);

  useEffect(() => {
    if (!workerRef.current) return;
    workerRef.current.postMessage({ type: 'SET_FLIP_CAP', payload: { disparityFlipCap } });
  }, [disparityFlipCap]);

  useEffect(() => {
    if (!workerRef.current) return;
    workerRef.current.postMessage({ type: 'SET_CHAOS_LEVEL', payload: { chaosLevel } });
  }, [chaosLevel]);

  useEffect(() => {
    if (!workerRef.current) return;
    workerRef.current.postMessage({ type: 'SET_EXPLOSION', payload: { explosionT } });
  }, [explosionT]);

  useEffect(() => {
    if (!workerRef.current) return;
    workerRef.current.postMessage({ type: 'SET_ANIMATING', payload: { animating: !!animState || projectiscopeEditing } });
  }, [animState, projectiscopeEditing]);
}
