// Charge belongs to one Cascade run. The shared PP wallet is settled separately.
export const PULSE_MS = 8000;
export const CASCADE_BESTS_KEY = 'worm3_cascade_bests_v1';
export const TOOL_NAMES = { amplifier: 'Amplifier', worm: 'Pulse Worm', bridge: 'Bridge Pulse' };

export function newCascade(roundId, { size, chaosLevel, disparityFlipCap, disparityGameLength }) {
  return {
    roundId, setup: [size, chaosLevel, disparityFlipCap, disparityGameLength].join('/'),
    // Fast, low-cap boards have fewer pairs available to repair.
    priceScale: disparityFlipCap <= 3 && size <= 3 ? 0.25 : size === 2 && disparityFlipCap === 8 ? 0.5 : 1,
    charge: 0, score: 0, manualScore: 0, helperScore: 0, biggest: 0,
    amplifier: 0, worm: false, bridge: false, bridgesBought: 0,
    pulseSeconds: 8, pulses: 0, labels: [], announcement: '',
  };
}

export function toolPrice(run, tool) {
  const scale = run.priceScale ?? 1;
  if (tool === 'amplifier' && run.amplifier < 2) return 12 * scale * (run.amplifier + 1);
  if (tool === 'worm' && !run.worm) return 12 * scale;
  if (tool === 'bridge' && !run.bridge) return 8 * scale;
  return null;
}

export function buyCascadeTool(run, tool, quotedPrice) {
  if (!run) return run;
  const price = toolPrice(run, tool);
  if (price == null || price !== quotedPrice || run.charge < price) return run;
  const next = { ...run, charge: run.charge - price };
  if (tool === 'amplifier') next.amplifier++;
  if (tool === 'worm') next.worm = true;
  if (tool === 'bridge') { next.bridge = true; next.bridgesBought++; }
  return next;
}

export function readCascadeBests() {
  try {
    const values = JSON.parse(localStorage.getItem(CASCADE_BESTS_KEY)) || {};
    return Object.fromEntries(Object.entries(values).filter(([key, value]) =>
      /^[2-5]\/[1-5]\/(3|8|13|20)\/(short|medium|long)$/.test(key) &&
      Number.isSafeInteger(value?.score) && value.score >= 0 &&
      Number.isSafeInteger(value?.biggest) && value.biggest >= 0));
  } catch { return {}; }
}

export function completeCascade(bests, run, restored = 0) {
  const previous = bests[run.setup];
  return { ...bests, [run.setup]: {
    score: Math.max(previous?.score || 0, run.score),
    biggest: Math.max(previous?.biggest || 0, run.biggest),
    restored: Math.max(Number.isSafeInteger(previous?.restored) ? previous.restored : 0, restored),
  } };
}

export function wormSkin(bests) {
  const restored = Math.max(0, ...Object.values(bests).map(best => Number.isSafeInteger(best.restored) ? best.restored : 0));
  if (restored >= 12) return { name: 'Aurora', color: '#81ddfa' };
  if (restored >= 6) return { name: 'Amber', color: '#ffca57' };
  return { name: 'Leaf', color: '#b4e45e' };
}
