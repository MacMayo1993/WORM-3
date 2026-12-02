import { PALETTE_FACE_NAMES, resolveColors } from './colorSchemes.js';
// src/utils/disparityBetting.js
// Disparity Parity Roulette — bet types, resolution logic, and payout math.

// ── Face identity ─────────────────────────────────────────────────────────────
// Face IDs match CLAUDE.md: 1=PZ(Red) 2=NX(Green) 3=PY(White) 4=NZ(Orange) 5=PX(Blue) 6=NY(Yellow)
export const FACE_INFO = {
  1: { name: 'Red',    hex: '#ef4444', antipodalFace: 4 },
  2: { name: 'Green',  hex: '#22c55e', antipodalFace: 5 },
  3: { name: 'White',  hex: '#e5e5e5', antipodalFace: 6 },
  4: { name: 'Orange', hex: '#f97316', antipodalFace: 1 },
  5: { name: 'Blue',   hex: '#3b82f6', antipodalFace: 2 },
  6: { name: 'Yellow', hex: '#FFD500', antipodalFace: 3 },
};

export const ANTIPODAL_PAIRS = [
  { id: 'RO', faces: [1, 4], label: 'Red – Orange', color: '#f97316' },
  { id: 'GB', faces: [2, 5], label: 'Green – Blue', color: '#22c55e' },
  { id: 'WY', faces: [3, 6], label: 'White – Yellow', color: '#FFD500' },
];

// UI colors follow the chosen palette while all bets retain stable face/pair IDs.
// Presets name their own colours; photo palettes fall back to a hue name.
function colorName(hex) {
  const value = String(hex).replace('#', '');
  const full = value.length === 3 ? [...value].map(c => c + c).join('') : value;
  const rgb = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255);
  if (rgb.some(n => !Number.isFinite(n))) return 'Color';
  const [r, g, b] = rgb, max = Math.max(...rgb), min = Math.min(...rgb), d = max - min;
  const light = (max + min) / 2;
  if (d < 0.09) return light > 0.87 ? 'White' : light < 0.16 ? 'Black' : 'Gray';
  if (light > 0.82 && r > b && g > b) return 'Cream';
  const rawHue = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hue = (rawHue * 60 + 360) % 360;
  return hue < 12 || hue >= 350 ? 'Red' : hue < 42 ? 'Orange' : hue < 68 ? 'Yellow'
    : hue < 155 ? 'Green' : hue < 180 ? 'Teal' : hue < 200 ? 'Cyan'
    : hue < 255 ? 'Blue' : hue < 290 ? 'Purple' : 'Pink';
}

export function bettingPalette(settings = {}) {
  const colors = resolveColors(settings, settings.biomeMode?.faceAssignment);
  const named = PALETTE_FACE_NAMES[settings.colorScheme || 'standard'];
  const names = Object.fromEntries(Object.keys(FACE_INFO).map(id => [id, named ? named[id] : colorName(colors[id])]));
  const faces = Object.fromEntries(Object.entries(FACE_INFO).map(([id, face]) => [id, {
    ...face, hex: colors[id],
    // Similar colors are legal in custom palettes; keep their identities distinguishable.
    name: Object.values(names).filter(name => name === names[id]).length > 1 ? `${names[id]} ${id}` : names[id],
  }]));
  const pairs = ANTIPODAL_PAIRS.map(pair => ({ ...pair,
    label: pair.faces.map(id => faces[id].name).join(' – '), color: faces[pair.faces[0]].hex,
  }));
  return { faces, pairs };
}

// ── Bet type definitions ──────────────────────────────────────────────────────
// Odds are total payout multipliers on the wager (stake is deducted at bet
// time). The final winning pair is always one of the three antipodal pairs, so
// picking a face (SURVIVOR) and picking its pair (PAIR) are the same 1-in-3
// event — both pay 2.7× (fair odds 3×, ~10% house edge). FIRST_OUT is 1-in-6
// (fair 6×) and pays 5.4×. The streak bonus (up to +50%) is the player's edge.
//
// Because SURVIVOR was PAIR under another name, it is no longer offered
// (`offered: false`, see OFFERED_BET_TYPES); it stays defined so a bet placed
// before it was retired still resolves and pays.
export const BET_TYPES = {
  SURVIVOR: {
    id: 'SURVIVOR',
    label: 'Last Color',
    tagline: 'One face survives to the end',
    desc: 'Pick a face color in the final winning pair.',
    odds: 2.7,
    icon: 'S',
    offered: false,
  },
  PAIR: {
    id: 'PAIR',
    label: 'Color Pair',
    tagline: 'Name the winning twin pair',
    desc: 'Pick the opposite color pair that survives.',
    odds: 2.7,
    icon: 'P',
  },
  FIRST_OUT: {
    id: 'FIRST_OUT',
    label: 'First Fall',
    tagline: 'Who collapses first?',
    desc: 'Pick the first face color to lose all its tiles.',
    odds: 5.4,
    icon: 'F',
  },
  SPEED: {
    id: 'SPEED',
    label: 'Speed Round',
    tagline: 'Fast or slow collapse?',
    desc: 'Predict whether the time from first elimination to last is above or below the displayed threshold.',
    odds: 1.8,
    icon: 'Z',
  },
};

/** The bets the forecast screen offers, in display order. */
export const OFFERED_BET_TYPES = Object.values(BET_TYPES).filter(bet => bet.offered !== false);

// ── SPEED benchmark ───────────────────────────────────────────────────────────
// Median round durations (first→last death, seconds) measured with
// scripts/measureSpeedOdds.mjs — 150 headless rounds per cell on a 3×3,
// after the 2026-07-16 flip-cap halving + per-tile contagion boost (see
// game/chaosSim.js — sourceCapProximity in chainTick).
// The FAST/SLOW threshold tracks the median for the round's settings so the
// bet is a genuine ~50/50 (matching its 1.8× odds). The old fixed 60 s
// threshold was 96–100% SLOW across every configuration.
// Keys are the wizard's flip-cap tiers; index is chaos level 1–5.
const SPEED_MEDIANS = {
  3:  [0, 36, 28, 18, 17, 11],
  8:  [0, 83, 74, 51, 34, 24],
  13: [0, 125, 111, 71, 51, 43],
  20: [0, 177, 163, 94, 62, 64],
};

export function speedThresholdFor(chaosLevel, flipCap) {
  const level = Math.max(1, Math.min(5, Math.round(chaosLevel || 3)));
  const cap = Number(flipCap) || 8;
  let bestTier = 8;
  for (const tier of Object.keys(SPEED_MEDIANS).map(Number)) {
    if (Math.abs(tier - cap) < Math.abs(bestTier - cap)) bestTier = tier;
  }
  return SPEED_MEDIANS[bestTier][level];
}

// "7 min" / "45s" — for benchmark display in the betting UI.
export function formatSpeedThreshold(sec) {
  return sec >= 120 ? `${Math.round(sec / 60)} min` : `${sec}s`;
}

// ── Streak multiplier ─────────────────────────────────────────────────────────
// Consecutive wins boost payout. Capped at +50%.
export function streakMultiplier(streak) {
  return Math.min(1 + (streak || 0) * 0.1, 1.5);
}

// ── Grid ID helpers ───────────────────────────────────────────────────────────
// "M3-042" → 3
export function getFaceFromGridId(gridId) {
  return parseInt(String(gridId).replace('M', '').split('-')[0], 10);
}

export function getWinnerFaces(pair) {
  return (pair || []).map(getFaceFromGridId);
}

// ── Bet resolution ────────────────────────────────────────────────────────────
// Returns { won: bool, description: string } — or { won: false, push: true,
// description } when the round produced no meaningful outcome for the bet
// (the wager should be returned, not lost).
export function resolveBet(bet, { disparityDeaths, disparityWinner, disparityEliminatedFaces, chaosLevel, disparityFlipCap, settings }) {
  if (!bet || !disparityWinner?.pair?.length) return null;

  const { type, pick } = bet;
  const { faces: faceInfo, pairs } = bettingPalette(bet.paletteSettings || settings);

  if (type === 'SURVIVOR') {
    const winnerFaces = getWinnerFaces(disparityWinner.pair);
    const won = winnerFaces.includes(pick);
    const faceName = faceInfo[pick]?.name ?? pick;
    const actual = winnerFaces.map(f => faceInfo[f]?.name ?? f).join(' & ');
    return {
      won,
      description: won
        ? `${faceName} was in the final pair!`
        : `The final pair was ${actual}, not ${faceName}.`,
    };
  }

  if (type === 'PAIR') {
    const winnerFaces = new Set(getWinnerFaces(disparityWinner.pair));
    const pairDef = pairs.find(p => p.id === pick);
    const won = pairDef ? pairDef.faces.every(f => winnerFaces.has(f)) : false;
    const actualFaces = getWinnerFaces(disparityWinner.pair);
    const actualPair = pairs.find(p => p.faces.every(f => actualFaces.includes(f)));
    return {
      won,
      description: won
        ? `${pairDef?.label} survived — perfect call!`
        : `The winner was ${actualPair?.label ?? 'unknown pair'}.`,
    };
  }

  if (type === 'FIRST_OUT') {
    const firstElim = disparityEliminatedFaces?.[0];
    const won = firstElim === pick;
    const faceName = faceInfo[pick]?.name ?? pick;
    const actualName = faceInfo[firstElim]?.name ?? firstElim;
    return {
      won,
      description: won
        ? `${faceName} fell first — you called it!`
        : `${actualName} was eliminated first, not ${faceName}.`,
    };
  }

  if (type === 'SPEED') {
    // Duration from first death event to last
    const sorted = [...(disparityDeaths || [])].sort((a, b) => a.timestamp - b.timestamp);
    if (sorted.length < 2) {
      // Not enough eliminations to time the round — push, wager returned.
      return {
        won: false,
        push: true,
        description: 'Too few eliminations to time the round — wager returned.',
      };
    }
    const elapsed = (sorted[sorted.length - 1].timestamp - sorted[0].timestamp) / 1000;
    // Threshold = measured median for the round's chaos level + flip cap, so
    // FAST/SLOW is a real coin flip at any settings.
    const threshold = speedThresholdFor(chaosLevel, disparityFlipCap);
    const wasFast = elapsed < threshold;
    const won = pick === 'FAST' ? wasFast : !wasFast;
    return {
      won,
      description: won
        ? `Round lasted ${Math.round(elapsed)}s vs the ${threshold}s benchmark — ${pick === 'FAST' ? 'fast as predicted' : 'nice and slow'}.`
        : `Round lasted ${Math.round(elapsed)}s vs the ${threshold}s benchmark — ${pick === 'FAST' ? 'too slow' : 'ended too fast'}.`,
    };
  }

  return null;
}

// ── Payout calculator ─────────────────────────────────────────────────────────
export function calcPayout(wager, odds, streak) {
  return Math.round(wager * odds * streakMultiplier(streak));
}
