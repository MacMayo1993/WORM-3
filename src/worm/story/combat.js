import { makeAmbientCombat, retreatAmbientEncounter, stepAmbientCombat } from '../combat/ambientCombat.js';
import { combatKey, makeEnemy, stepCombat, COMBAT } from '../combat/portalCombat.js';

const QUIET = 6;
const safeMouth = (tile, player) => !player.aimBlocked && tile.dirKey === player.head.dirKey &&
  Math.hypot(tile.x-player.head.x, tile.y-player.head.y, tile.z-player.head.z) >= 2;

export function makeStoryCombat(size) {
  return Object.assign(makeAmbientCombat(size), { story: true, quiet: QUIET });
}

// The director accepts only live flipped pairs from the committed-board snapshot.
// An appearance counts against the budget even if the player never fires.
export function stepStoryCombat(c, delta, player, encounterLimit, tunnels, onHit) {
  const dt = Math.max(0, Math.min(delta, 0.05));
  if (!c.encounter) {
    stepAmbientCombat(c, dt, player, [], onHit);
    if (player.blocked || player.alive === false || player.phase !== 'active' || player.rotating || player.hazardBusy || c.health <= 0 || c.quiet > 0 || c.encounters >= encounterLimit) return;
    for (const { tunnel } of tunnels) {
      const mouth = [tunnel.entry, tunnel.exit].find(tile => safeMouth(tile, player));
      if (!mouth) continue;
      c.portal = { ...mouth }; c.sourceId = tunnel.pairId; c.portalOpen = true; c.encounter = true;
      c.warning = 2.5; c.remaining = 22; c.ammo = COMBAT.magazine;
      c.notice = 'Flipped tile stirring · Face the enemy and fire'; c.noticeT = 4;
      break;
    }
    return;
  }
  const source = tunnels.find(({ tunnel }) => tunnel.pairId === c.sourceId)?.tunnel;
  const mouthStillOpen = source && [source.entry, source.exit].some(tile => combatKey(tile) === combatKey(c.portal));
  if (!mouthStillOpen || player.rotating || player.alive === false || player.phase !== 'active') {
    retreatAmbientEncounter(c); c.quiet = QUIET; return;
  }
  if (player.blocked) { c.fireHeld = false; c.fireRequested = false; return; }
  c.noticeT = Math.max(0, c.noticeT - dt);
  if (player.healed > c.healed) c.health = Math.min(COMBAT.health, c.health + player.healed - c.healed);
  c.healed = player.healed;
  if (c.warning > 0) {
    c.warning = Math.max(0, c.warning - dt);
    if (c.warning === 0) {
      if (!safeMouth(c.portal, player)) {
        retreatAmbientEncounter(c); c.quiet = 3; return;
      }
      c.enemies = [makeEnemy(c, ['crawler', 'scout', 'brute'][c.encounters % 3])];
      c.encounters++;
    }
    return;
  }
  c.element = player.elementT > 0 ? player.element : null; c.elementT = player.elementT;
  let touched = false;
  stepCombat(c, dt, { ...player, portalOpen: true, canFinish: false }, health => { touched = true; onHit?.(health); });
  c.remaining -= dt;
  if (touched || c.enemies.length === 0 || c.remaining <= 0) {
    retreatAmbientEncounter(c, touched || c.enemies.length === 0);
    c.quiet = QUIET;
  }
}
