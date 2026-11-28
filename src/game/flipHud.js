// src/game/flipHud.js
// What the Flip Cube HUD shows, as pure functions of the run (FlipPuzzleHUD.jsx).
//
// A level that has both relapse rolls and the cube's own turns used to show two
// clocks side by side; the HUD now shows the one event coming next. A cube turn
// that is under way, or has just landed, outranks both: the player sees
// "Turning!" while it plays and a tick for a moment after, so the loop closes.
import { LESSON_MS, ROLL_MS } from './flipRelapse.js';

/** How long the "Turned" tick stays after the cube's own turn lands. */
export const TURNED_MS = 2000;
/** Check names how many tiles are off only once there are fewer than this. */
export const CHECK_COUNT_UNDER = 12;

const secondsOf = ms => Math.ceil(Math.max(0, ms) / 1000);
const turnWords = s => `the cube turns a layer in ${s} seconds`;

/**
 * The next timed event for the HUD's one clock, or null.
 * `relapse`: relapse rolls are live (there is a scarred pair to roll).
 * `lesson`: the relapse lesson is showing (its own short clock).
 */
export function flipNextEvent(run, level, { relapse = false, lesson = false, turning = false } = {}) {
  const elapsed = run.elapsed;
  const turns = level?.cubeTurns && run.nextCubeTurn != null ? level.cubeTurns : null;
  if (turns && (turning || run.cubeTurn)) return { kind: 'turning', label: 'Turning!', fraction: 1,
    aria: turning ? 'The cube is turning a layer' : 'The cube is about to turn a layer' };
  if (turns && run.lastCubeTurnAt != null && elapsed - run.lastCubeTurnAt < TURNED_MS) {
    return { kind: 'turned', label: 'Turned', fraction: 1, aria: 'The cube has turned a layer' };
  }
  const events = [];
  if (relapse) {
    const left = (lesson ? LESSON_MS : run.nextRoll) - elapsed;
    events.push({ kind: 'relapse', left, period: lesson ? LESSON_MS : ROLL_MS });
  }
  if (turns) events.push({ kind: 'turn', left: run.nextCubeTurn - elapsed, period: turns.every * 1000 });
  if (!events.length) return null;
  events.sort((a, b) => a.left - b.left);
  const next = events[0], other = events[1];
  const s = secondsOf(next.left);
  const aria = (next.kind === 'relapse' ? `Next relapse roll in ${s} seconds` : `The cube turns a layer in ${s} seconds`)
    + (other ? (other.kind === 'turn' ? `; ${turnWords(secondsOf(other.left))}` : `; next relapse roll in ${secondsOf(other.left)} seconds`) : '');
  return { kind: next.kind, label: next.kind === 'relapse' ? `${s}s` : `Turn ${s}s`, seconds: s,
    fraction: Math.min(1, Math.max(0, next.left) / next.period), aria, also: other?.kind ?? null };
}

/** Check's label: the count only once it is short enough to act on. */
export function checkLabel(wrong) {
  if (wrong === 0) return 'All right';
  return wrong < CHECK_COUNT_UNDER ? `${wrong} off` : 'Check';
}
