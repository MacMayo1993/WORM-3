// src/levels/flipFreeplayBest.js
// Flip Cube free play's goal: solve in as few flips as you can. The run counts
// the player's flips as a level does (flipRun.flips), and the fewest a solve has
// taken on each cube size is kept here, so the HUD has a number to beat and the
// win card can say when it fell.
const KEY = 'worm3_flip_free_best';

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}

/** The fewest flips a free-play solve has taken on this size, or null. */
export function flipFreeplayBest(size) {
  const best = read()[size];
  return Number.isInteger(best) ? best : null;
}

/** Records a free-play solve; returns what the win card shows. */
export function recordFlipFreeplaySolve(size, flips) {
  const all = read(), previous = Number.isInteger(all[size]) ? all[size] : null;
  const newBest = previous === null || flips < previous;
  if (newBest) {
    all[size] = flips;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode: the run still shows its score */ }
  }
  return { flips, previous, best: newBest ? flips : previous, newBest, size };
}
