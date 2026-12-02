import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COACH_STEPS, coachMilestone, coachStepDoneBy, coachStepFor, coachText } from '../worm/controlsCoach.js';
import { useGameStore } from '../hooks/useGameStore.js';
import { newProgress } from '../progression/model.js';
import WormCrawlerHUD from '../worm/WormCrawlerHUD.jsx';

vi.mock('../utils/feel.js', async original => ({ ...(await original()), feel: vi.fn(), resumeFeel: vi.fn() }));

const run = (over = {}) => ({ wormHealerMode: true, demoMode: false, wormCombatMode: false, playerProgress: newProgress(), ...over });
const learned = (...ids) => ({ ...newProgress(), milestones: Object.fromEntries(ids.map(id => [coachMilestone(id), 1])) });

describe('who is coached, and on what', () => {
  it('teaches a new player to turn, then to jump, then nothing', () => {
    expect(coachStepFor(run())?.id).toBe('turn');
    expect(coachStepFor(run({ playerProgress: learned('turn') }))?.id).toBe('jump');
    expect(coachStepFor(run({ playerProgress: learned('turn', 'jump') }))).toBeNull();
  });

  it('never coaches the demo, combat, or a player who has already played', () => {
    expect(coachStepFor(run({ demoMode: true }))).toBeNull();
    expect(coachStepFor(run({ wormCombatMode: true }))).toBeNull();
    expect(coachStepFor(run({ wormHealerMode: false }))).toBeNull();
    expect(coachStepFor(run({ playerProgress: { ...newProgress(), wormStory: { stars: { 1: 2 }, claimed: {} } } }))).toBeNull();
    expect(coachStepFor(run({ playerProgress: { ...newProgress(), milestones: { 'first:mobi:ride': 1 } } }))).toBeNull();
  });

  it('ends a step only on its own key, and words it for the device and steering', () => {
    expect(coachStepDoneBy(run(), 'jump')).toBeNull();
    expect(coachStepDoneBy(run(), 'turnLeft')?.id).toBe('turn');
    expect(coachStepDoneBy(run(), 'right')?.id).toBe('turn');
    expect(coachStepDoneBy(run({ playerProgress: learned('turn') }), 'jump')?.id).toBe('jump');
    const [turn] = COACH_STEPS;
    expect(coachText(turn)).toMatch(/← or →/);
    expect(coachText(turn, { fixed: true })).toMatch(/arrow key/);
    expect(coachText(turn, { touch: true })).toMatch(/Tap ◀ or ▶/);
  });

  it('records a learned control once per save, and never from the demo', () => {
    const prior = useGameStore.getState();
    try {
      useGameStore.setState({ demoMode: true, playerProgress: newProgress() });
      useGameStore.getState().learnControl('turn');
      expect(useGameStore.getState().playerProgress.milestones[coachMilestone('turn')]).toBeUndefined();
      useGameStore.setState({ demoMode: false });
      useGameStore.getState().learnControl('turn');
      expect(useGameStore.getState().playerProgress.milestones[coachMilestone('turn')]).toBe(1);
      const before = useGameStore.getState().playerProgress;
      useGameStore.getState().learnControl('turn');
      expect(useGameStore.getState().playerProgress).toBe(before);
    } finally {
      useGameStore.setState(prior, true);
    }
  });
});

describe('the coach in play', () => {
  let host, root, prior;
  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    prior = useGameStore.getState();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    useGameStore.setState({
      captureMode: false, demoMode: false, wormHealerMode: true, wormAlive: true, wormPhase: 'crawling', wormGamePhase: 'active',
      wormPaused: false, wormPauseMenuOpen: false, wormStoryLevel: 1, wormStoryStarted: true, wormCombatMode: false,
      wormControlMode: 'non-oriented', playerProgress: newProgress(),
    });
  });
  afterEach(() => {
    act(() => root.unmount()); host.remove();
    useGameStore.setState(prior, true);
    vi.useRealTimers(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const coach = () => host.querySelector('.worm-coach');

  it('waits a beat after GO, then says one step at a time until each is done', () => {
    act(() => root.render(<WormCrawlerHUD phase="crawling" wormAlive />));
    expect(coach()).toBeNull();
    act(() => vi.advanceTimersByTime(1600));
    expect(coach().dataset.step).toBe('turn');
    expect(coach().textContent).toMatch(/Press ← or → to turn/);
    act(() => useGameStore.getState().learnControl('turn'));
    expect(coach()).toBeNull();
    act(() => vi.advanceTimersByTime(1600));
    expect(coach().dataset.step).toBe('jump');
    act(() => useGameStore.getState().learnControl('jump'));
    act(() => vi.advanceTimersByTime(5000));
    expect(coach()).toBeNull();
  });

  it('stays hidden before the Story level starts and while paused', () => {
    useGameStore.setState({ wormStoryStarted: false });
    act(() => root.render(<WormCrawlerHUD phase="crawling" wormAlive />));
    act(() => vi.advanceTimersByTime(3000));
    expect(coach()).toBeNull();
    act(() => useGameStore.setState({ wormStoryStarted: true, wormPaused: true }));
    act(() => vi.advanceTimersByTime(3000));
    expect(coach()).toBeNull();
    act(() => useGameStore.setState({ wormPaused: false }));
    act(() => vi.advanceTimersByTime(1600));
    expect(coach()).not.toBeNull();
  });
});
