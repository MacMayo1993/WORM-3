import { isParityLocked } from './signatures.js';
import { getNextSurfacePosition, getStableKey } from '../wormLogic.js';
import { tunnelDeposit } from './economy.js';
import { liveRotation } from '../liveRotation.js';
import { BASE_TAIL_LENGTH, HEAL_COST, ORB_SEGMENT_GROWTH, WORMHOLE_MAX_TRAVERSALS } from './constants.js';

// Inventory and deposits are segments; the UI reports actual pickups required.
export function healingNeed({ deposited = 0, inventory = {}, faceId, tailLength, isPrism = false }) {
  const saved = Math.max(0, Math.min(HEAL_COST, deposited));
  const remaining = HEAL_COST - saved;
  const reserve = isPrism ? Object.values(inventory).reduce((a, b) => a + Math.max(0, b || 0), 0) : Math.max(0, inventory[faceId] || 0);
  const payable = Math.min(remaining, reserve, Math.max(0, tailLength - BASE_TAIL_LENGTH));
  const missing = Math.max(0, remaining - payable);
  return { saved, remaining, payable, missing, pickupsNeeded: Math.ceil(missing / ORB_SEGMENT_GROWTH),
    ready: missing === 0, savedFraction: saved / HEAL_COST, payableFraction: payable / HEAL_COST };
}
// A tunnel's sign floats above its pad. Pads hover a short hop off the cube, so
// a sign near the chase camera sits at its eye level and would wall off the view
// ahead, where the HUD card already reads out that pad. Shrink signs as the camera
// nears them: full size beyond SIGN_FULL_DISTANCE, gone inside SIGN_HIDE_DISTANCE.
export const SIGN_HIDE_DISTANCE = 2.6;
export const SIGN_FULL_DISTANCE = 5;
export function nearSignScale(distance) {
  const u = Math.max(0, Math.min(1, (distance - SIGN_HIDE_DISTANCE) / (SIGN_FULL_DISTANCE - SIGN_HIDE_DISTANCE)));
  return u * u * (3 - 2 * u);
}
/** What a Story tunnel heal is waiting for, in the player's words (storyTunnelHealGate). */
export function healGateText(gate) {
  if (!gate) return 'Complete the level requirement first';
  const parts = [];
  if (gate.ringHeals) parts.push(`surround ${gate.ringHeals} ${gate.ringHeals === 1 ? 'tunnel' : 'tunnels'}`);
  if (gate.signatures) parts.push(`use your ability ${gate.signatures === 1 ? 'once' : `${gate.signatures} more times`}`);
  const what = parts.join(' and ');
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} first · your orbs stay on you`;
}
export function tunnelDanger(need) {
  if (need.voided) return 'collapsed';
  if (need.inTransit) return need.collapsing ? 'collapsing' : null;
  if (!need.locked && need.uses >= WORMHOLE_MAX_TRAVERSALS) return 'lethal';
  return null;
}
export function tunnelAt(sim, ctx, pos, distance = 0) {
  const cubies = ctx.getCubies();
  const sticker = cubies?.[pos.x]?.[pos.y]?.[pos.z]?.stickers?.[pos.dirKey];
  if (!sticker || sticker.curr === sticker.orig) return null;
  const resolved = ctx.resolveTunnel(pos.x, pos.y, pos.z, pos.dirKey);
  if (!resolved) return null;
  const key = getStableKey(pos.x, pos.y, pos.z, pos.dirKey, cubies);
  const exit = resolved.tunnel?.exit;
  const partnerKey = exit && getStableKey(exit.x, exit.y, exit.z, exit.dirKey, cubies);
  const deposited = tunnelDeposit(ctx.getHealingProgress(), key, partnerKey);
  const isPrism = ctx.isPrismCharacter();
  const traversalTrial = !!ctx.isStoryTunnelTrial?.();
  return { key, pos: { ...pos }, distance, exit: resolved.tunnel?.exit, faceId: sticker.curr, color: ctx.getOrbColor(sticker.curr), isPrism,
    // Funding alone does not satisfy story objectives that gate tunnel healing.
    healingAllowed: ctx.allowTunnelHeal?.(resolved.tunnel) !== false,
    healGate: ctx.tunnelHealGate?.(resolved.tunnel) ?? null,
    locked: isParityLocked(sim, pos, ctx), lockSeconds: Math.ceil(sim.signature.mobiTunnel?.reentryT ?? 0),
    voided: sim.voidTunnelKeys.has(resolved.tunnelKey), uses: sim.tunnelUseCounts.get(resolved.tunnelKey) ?? 0,
    ...healingNeed({ deposited, inventory: ctx.getOrbInventory(), faceId: sticker.curr, tailLength: sim.tailLength, isPrism }),
    ...(traversalTrial ? { traversalTrial: true, ready: true, pickupsNeeded: 0 } : {}) };
}
export function tunnelReadout(sim, size, ctx) {
  if (!sim.alive || !['active', 'finalHealing'].includes(ctx.getGamePhase()) || liveRotation.active || sim.restRead) return null;
  if (sim.phase !== 'crawling') {
    const need = sim.activeTunnel && tunnelAt(sim, ctx, sim.activeTunnel.entry);
    return need ? { ...need, exit: sim.activeTunnel.exit, inTransit: true, collapsing: !!sim.pendingVoidKill } : null;
  }
  let pos = sim.pos, direction = sim.moveDir;
  for (let distance = 0; distance <= 3; distance++) {
    const need = tunnelAt(sim, ctx, pos, distance);
    if (need) return { ...need, aroundCorner: pos.dirKey !== sim.pos.dirKey, inTransit: false };
    const next = getNextSurfacePosition(pos, direction, size);
    if (!next) break;
    pos = next; direction = next.moveDir ?? direction;
  }
  return null;
}

const DIRECTIONS = { PX: 'right', NX: 'left', PY: 'top', NY: 'bottom', PZ: 'front', NZ: 'back' };

// The in-world marker and pause dock use the same oriented route as the sim.
export function readableTunnelExit(need) {
  return need?.exit && !need.locked && !tunnelDanger(need) ? need.exit : null;
}

export function traversalCue(need, pending, cleared, crossing = false) {
  if (!crossing && cleared) return { icon: 'clear', text: 'Tail clear', short: 'Clear', status: undefined };
  if (!crossing && pending) return {
    icon: pending.heals ? 'heal' : 'ride', text: 'Tail exiting', short: 'Tail', status: pending.heals ? 'heal' : 'no-heal',
  };
  if (!need) return null;
  const danger = tunnelDanger(need);
  const heals = need.ready && need.healingAllowed !== false && !danger && !need.locked;
  const exit = readableTunnelExit(need);
  const face = DIRECTIONS[exit?.dirKey];
  return {
    icon: danger || need.locked ? 'stop' : heals ? 'heal' : 'ride',
    text: danger ? (need.inTransit ? 'Dangerous tunnel' : 'Unsafe tunnel')
      : need.locked ? 'Tunnel locked' : face ? `Exit: cube ${face}` : heals ? 'Heal ready' : 'Travel only',
    short: danger ? 'Unsafe' : need.locked ? 'Locked' : face ? face[0].toUpperCase() + face.slice(1) : heals ? 'Heal' : 'Ride',
    status: heals ? 'heal' : 'no-heal',
    detail: danger || need.locked ? undefined : heals ? 'Tunnel will heal after your tail clears.' : 'Tunnel will not heal.',
  };
}

// The outline sits just outside the head as drawn (WormBody's headDrawRadius),
// and never shrinks below a few pixels so a far head is still marked. It used
// to be sized to the camera distance (0.13 × depth), a fixed ~7° of the view
// whatever the head's size: with the head small and far down the core's
// opening, and the crossing shot narrowed onto it, that drew a wide cream
// circle round the anti-cube's aperture instead of round the worm.
export const HEAD_OUTLINE_GAP = 1.35;
export const HEAD_OUTLINE_MIN_PX = 9;

/** World radius of the head outline at `depth` from a camera of `fovDeg` over `viewHeight` pixels. */
export function headOutlineRadius(headRadius, depth, fovDeg, viewHeight) {
  const perPixel = (2 * depth * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, viewHeight);
  return Math.max(headRadius * HEAD_OUTLINE_GAP, HEAD_OUTLINE_MIN_PX * perPixel);
}
