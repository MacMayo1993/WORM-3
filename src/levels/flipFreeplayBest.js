// src/levels/flipFreeplayBest.js
// Flip Cube free play's goal: solve in as few flips as you can. The run counts
// the player's flips as a level does (flipRun.flips), and the fewest a solve has
// taken on each cube size is kept here, so the HUD has a number to beat and the
// win card can say when it fell.
const KEY = 'worm3_flip_free_best';

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}

function validBest(best) {
  return Number.isInteger(best) && best >= 0 ? best : null;
}

/** The fewest flips a free-play solve has taken on this size, or null. */
export function flipFreeplayBest(size) {
  return validBest(read()[size]);
}

/** Records a free-play solve; returns what the win card shows. */
export function recordFlipFreeplaySolve(size, flips) {
  const all = read();
  const previous = validBest(all[size]);
  const newBest = previous === null || flips < previous;
  if (newBest) {
    all[size] = flips;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode: the run still shows its score */ }
  }
  return { flips, previous, best: newBest ? flips : previous, newBest, size };
}
