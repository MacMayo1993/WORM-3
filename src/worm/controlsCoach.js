// src/worm/controlsCoach.js
//
// The first WORM run teaches the two moves that matter before anything else:
// turn and jump. A new save goes from the intro straight into Story level 1
// (modeUnlocks.js), and nothing there said which keys turn the worm, while Up
// did nothing in the default steering. Mobi says one step at a time, in the
// HUD beside his other lines (ControlsCoach in WormCrawlerHUD), and each step
// ends the moment the player presses its key (useWormCrawler's queueTurn calls
// noteCoachInput), once per save (milestone `first:coach:<id>`).
//
// A player who already knows the controls is never coached: any Story stars, or
// a finished tunnel ride (Mobi's `first:mobi:ride`), says so.

export const COACH_STEPS = [
  {
    id: 'turn',
    intents: ['left', 'right', 'turnLeft', 'turnRight', 'up', 'down'],
    keys: 'Press ← or → to turn. You never stop moving, so steer for the orbs!',
    keysFixed: 'Press an arrow key to head that way. You never stop moving, so steer for the orbs!',
    touch: 'Tap ◀ or ▶ to turn. You never stop moving, so steer for the orbs!',
  },
  {
    id: 'jump',
    intents: ['jump'],
    keys: 'Press Space to jump over your own body or a gap.',
    keysFixed: 'Press Space to jump over your own body or a gap.',
    touch: 'Tap Jump to hop over your own body or a gap.',
  },
];

export const coachMilestone = id => `first:coach:${id}`;

const knowsControls = progress => Object.keys(progress?.wormStory?.stars ?? {}).length > 0 || !!progress?.milestones?.['first:mobi:ride'];

/** The step this run should coach, or null (demo, combat, a veteran, or every step learned). */
export function coachStepFor(state) {
  if (!state?.wormHealerMode || state.demoMode || state.wormCombatMode) return null;
  const progress = state.playerProgress;
  if (knowsControls(progress)) return null;
  return COACH_STEPS.find(step => !progress?.milestones?.[coachMilestone(step.id)]) ?? null;
}

/** The sentence for a step on this device and steering mode. */
export const coachText = (step, { touch = false, fixed = false } = {}) => (touch ? step.touch : fixed ? step.keysFixed : step.keys);

/** The step an input completes, if it is the one being coached. */
export function coachStepDoneBy(state, intent) {
  const step = coachStepFor(state);
  return step && step.intents.includes(intent) ? step : null;
}
