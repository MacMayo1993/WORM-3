import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import WormCrawlerHUD from '../worm/WormCrawlerHUD.jsx';
import CaptureChrome from '../components/capture/CaptureChrome.jsx';
import { useGameStore } from '../hooks/useGameStore.js';
import { wormBuffs, resetWormBuffs } from '../worm/wormBuffs.js';
import { setWormTurnCallback } from '../worm/wormTurnBridge.js';
import { rotationClock } from '../worm/healerWorm/rotationClockBridge.js';
import { feel } from '../utils/feel.js';
vi.mock('../utils/feel.js', async original => ({ ...await original(), feel: vi.fn(), resumeFeel: vi.fn() }));

let host, root;
const renderPhase = phase => act(() => {
  useGameStore.setState({ wormPhase: phase });
  root.render(<WormCrawlerHUD phase={phase} wormAlive />);
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  useGameStore.setState({ captureMode: false, demoMode: false, wormHealerMode: true, wormAlive: true,
    wormStoryLevel: null, wormStoryStarted: false, wormStoryChecklist: null, wormStoryResult: null, wormCombatMode: false, wormGamePhase: 'active', wormPaused: false, wormCharacter: 'inch',
    wormElementalTheme: null, wormElementalPartner: null, wormFusionNotice: null, wormViewPower: null, wormExplodeActive: false, wormRocketActive: false, wormOrbShowerActive: false, wormMagnetActive: false, wormSpecialNotice: null, wormJumpRescueActive: false,
    wormMission: { title: 'Collect 3 face orbs', target: 3, progress: 0, reward: 30, xp: 60, sequence: 5 },
    wormRunAchievements: [], settings: { ...useGameStore.getState().settings, wormQuestsMinimized: false } });
  wormBuffs.signature = { character: 'inch', ready: true, seconds: 0, fraction: 1 };
  wormBuffs.tunnelNeeds = null;
  rotationClock.armed = true;
});
afterEach(() => {
  act(() => root.unmount()); host.remove();
  resetWormBuffs(); rotationClock.armed = false;
  vi.useRealTimers(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});
it('clears unavailable surface controls for every transit phase and restores them on exit', () => {
  renderPhase('crawling');
  expect(host.querySelector('.worm-primary-actions')).not.toBeNull();
  expect(host.textContent).toContain('Collect 3 face orbs');
  for (const phase of ['windup', 'entering', 'tunnel', 'exiting', 'windout']) {
    renderPhase(phase);
    expect(host.querySelector('.worm-primary-actions')).toBeNull();
    expect(host.querySelector('.worm-signature-control')).toBeNull();
    expect(host.querySelector('.worm-mission-live')).toBeNull();
    expect(host.querySelector('[aria-label="Orbs picked up by color"]')).toBeNull();
    expect(host.querySelector('.worm-rotation-clock')).toBeNull();
    expect(host.querySelector('[aria-label="Pause"]').disabled).toBe(false);
  }
  renderPhase('crawling');
  expect(host.querySelector('.worm-primary-actions')).not.toBeNull();
  expect(host.querySelector('.worm-signature-control')).not.toBeNull();
  expect(host.textContent).toContain('Collect 3 face orbs');
  expect(host.querySelector('[aria-label="Orbs picked up by color"]')).not.toBeNull();
  expect(host.querySelector('.worm-rotation-clock')).not.toBeNull();
});
it('folds healing into the top dock and keeps pause usable during transit', () => {
  renderPhase('crawling');
  wormBuffs.tunnelNeeds = { ready: true, inTransit: true, color: '#8094ef', savedFraction: 1, payableFraction: 0 };
  renderPhase('tunnel'); act(() => vi.advanceTimersByTime(110));
  expect(host.querySelectorAll('.worm-tunnel-needs')).toHaveLength(0);
  expect(host.querySelector('.worm-hud-bar').dataset.traversal).toBe('heal');
  expect(host.querySelector('[role="status"]').textContent).toContain('heal after your tail clears');
  expect(host.querySelector('.worm-hud-context .worm-buffs')).toBeNull();
  expect(host.querySelector('[aria-label="Healing energy deposited"]')).toBeNull();
  act(() => host.querySelector('[aria-label="Pause"]').click());
  expect(useGameStore.getState().wormPaused).toBe(true);
  act(() => [...host.querySelectorAll('button')].find(b => b.classList.contains('worm-pause-resume')).click());
  expect(useGameStore.getState().wormPaused).toBe(false);
  wormBuffs.tunnelNeeds = null;
  renderPhase('crawling'); act(() => vi.advanceTimersByTime(110));
  expect(host.querySelector('.worm-tunnel-needs')).toBeNull();
  expect(host.querySelector('.worm-primary-actions')).not.toBeNull();
});

it('keeps the next task visible and puts every task and star rule behind the Goals tab', () => {
  localStorage.setItem('worm3_story_tracker_collapsed', '0');
  const runId = useGameStore.getState().wormRunId;
  useGameStore.setState({ wormStoryLevel: 7, wormStoryReady: true, wormStoryStarted: true, wormStoryChecklist: { runId, levelId: 7, seconds: 250,
    starGoals: { orbs: 32, target: 28, collected: true, fast: true, clean: true, stars: 3 },
    hint: 'Rocket: steer the flight and land', goals: [
      { key: 'boosts', label: 'Finish boosts', value: 2, target: 2, done: true },
      { key: 'doubleJumps', label: 'Land double-jumps', value: 1, target: 2, done: false },
      { key: 'rockets', label: 'Land a rocket flight', value: 0, target: 1, done: false },
      { key: 'magnetOrbs', label: 'Catch orbs with a magnet', value: 0, target: 4, done: false },
      { key: 'healed', label: 'Heal tunnel pairs', value: 0, target: 2, done: false },
      { key: 'orbs', label: 'Collect orbs', value: 5, target: 24, done: false }] } });
  renderPhase('crawling');
  const top = host.querySelector('.worm-hud-top');
  const header = top.querySelector('.worm-story-glance');
  expect(header.getAttribute('aria-label')).toContain('Full Throttle');
  expect(top.querySelector('.worm-hud-bar').compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // Collapsed by default: the header alone carries the next task and the count, no list below.
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(top.querySelector('.worm-story-next').textContent).toContain('Land double-jumps 1/2');
  expect(top.querySelector('.worm-story-glance-level').textContent).toBe('L7');
  expect(header.textContent).toContain('Goals 1/6');
  expect(top.querySelector('.worm-star-requirements')).toBeNull();
  expect(header.getAttribute('aria-label')).toContain('Next: Land double-jumps, 1 of 2');
  const rows = () => [...top.querySelectorAll('.worm-story-live li')].map(li => li.textContent);
  expect(rows()).toEqual([]);
  expect(top.querySelector('.worm-story-live-hint')).toBeNull();
  expect(host.querySelector('.worm-primary-actions')).not.toBeNull();
  // The tab reveals all tasks and star rules, without expanding the default HUD.
  act(() => header.click());
  expect(useGameStore.getState().wormPaused).toBe(false);
  expect(header.getAttribute('aria-expanded')).toBe('true');
  expect(header.textContent).toContain('Goals 1/6');
  expect(rows()).toEqual(['Finish boosts2/2', 'Land double-jumps1/2', 'Land a rocket flight0/1', 'Catch orbs with a magnet0/4', 'Heal tunnel pairs0/2', 'Collect orbs5/24']);
  expect(top.querySelectorAll('.worm-star-requirements li')).toHaveLength(3);
  expect(top.querySelector('.worm-star-requirements').textContent).toContain('32/28');
  expect(top.querySelector('.worm-story-details').id).toBe(header.getAttribute('aria-controls'));
  expect(top.querySelector('.worm-story-live-hint').textContent).toBe('Rocket: steer the flight and land');
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(document.activeElement).toBe(header);
  expect(rows()).toEqual([]);
  expect(top.querySelector('.worm-star-requirements')).toBeNull();
  act(() => header.click());
  act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  expect(rows()).toEqual([]);
  act(() => header.click());
  act(() => useGameStore.setState({ wormRunId: runId + 1 }));
  expect(header.getAttribute('aria-expanded')).toBe('false');
  act(() => useGameStore.setState({ wormRunId: runId }));
  // Pause still opens the complete checklist.
  act(() => host.querySelector('[aria-label="Pause"]').click());
  expect(useGameStore.getState().wormPaused).toBe(true);
  expect(host.querySelectorAll('.worm-pause-card .worm-story-checklist li')).toHaveLength(6);
  expect(top.hasAttribute('inert')).toBe(true);
  act(() => host.querySelector('.worm-pause-resume').click());
  expect(useGameStore.getState().wormPaused).toBe(false);
  expect(top.hasAttribute('inert')).toBe(false);
});

it('replaces the next task with the finishing instruction once every task is done', () => {
  localStorage.removeItem('worm3_story_tracker_collapsed');
  const runId = useGameStore.getState().wormRunId;
  useGameStore.setState({ wormStoryLevel: 2, wormStoryReady: true, wormStoryStarted: true, wormStoryChecklist: { runId, levelId: 2, seconds: 60, settling: true, settlingHint: 'Your tail is still leaving a tunnel',
    goals: [{ key: 'uniqueTunnels', label: 'Cross tunnel pairs', value: 4, target: 4, done: true }] } });
  renderPhase('crawling');
  expect(host.querySelector('.worm-story-next').textContent).toContain('Your tail is still leaving a tunnel');
  act(() => host.querySelector('.worm-story-glance').click());
  expect(host.querySelector('.worm-story-details .worm-story-live-hint').textContent).toBe('Your tail is still leaving a tunnel');
  expect(host.querySelectorAll('.worm-story-live li')).toHaveLength(1);
});

it('puts Start level at the bottom, counts down, then shows automatic checked tasks', () => {
  const runId = useGameStore.getState().wormRunId;
  useGameStore.setState({ wormStoryLevel: 7, wormStoryReady: true, wormStoryStarted: false, wormStoryChecklist: null, wormPauseMenuOpen: false });
  renderPhase('crawling');
  expect(host.querySelectorAll('.worm-story-checklist li')).toHaveLength(4); // level 7: boosts, a rocket, heals, orbs
  expect(host.querySelector('.worm-hud-bottom .worm-story-checklist')).not.toBeNull();
  expect(host.querySelector('.worm-hud-top .worm-story-start')).toBeNull();
  expect(host.querySelector('.worm-primary-actions')).toBeNull();
  const start = host.querySelector('.worm-hud-bottom .worm-story-start');
  expect(start.textContent).toContain('Start level');
  act(() => start.click());
  expect(host.querySelector('.worm-story-start')).toBeNull();
  expect(document.querySelector('.worm-countdown-digit')).toBeNull();
  expect(useGameStore.getState().wormGamePhase).toBe('spawning');
  act(() => useGameStore.setState({ wormGamePhase: 'countdown', wormCountdownStep: 3 }));
  expect(document.querySelector('.worm-countdown-digit').textContent).toBe('3');
  expect(useGameStore.getState().wormPaused).toBe(true);
  expect(host.querySelector('[aria-label="Pause"]').disabled).toBe(true);
  // Complete the phase driver's handoff in this DOM-only harness.
  act(() => useGameStore.setState({ wormGamePhase: 'active', wormCountdownStep: null, wormPaused: false }));
  expect(document.querySelector('.worm-countdown')).toBeNull();
  expect(host.querySelector('.worm-primary-actions')).not.toBeNull();
  act(() => useGameStore.setState({ wormStoryChecklist: { runId, levelId: 7, seconds: 260,
    goals: [{ key: 'boosts', label: 'Finish boosts', value: 2, target: 2, done: true }] } }));
  expect(host.querySelector('.worm-story-checklist')).toBeNull();
  expect(host.querySelector('.worm-story-glance').getAttribute('aria-label')).toContain('1 of 1 tasks complete');
  expect(feel.mock.calls.filter(([event]) => event === 'storyTask')).toHaveLength(1);
  act(() => host.querySelector('[aria-label="Pause"]').click());
  expect(host.querySelector('.worm-pause-card .worm-story-checklist .is-complete').getAttribute('aria-label')).toContain('complete');
  // A retry must not show marks from the previous attempt.
  act(() => useGameStore.setState({ wormRunId: runId + 1 }));
  expect(host.querySelector('.worm-story-checklist .is-complete')).toBeNull();
});

it('shows element timers and momentum in the compact chip and instructions only in paused details', () => {
  useGameStore.setState({ wormStoryLevel: 8, wormStoryStarted: true, wormElementalTheme: 'water' });
  wormBuffs.elementalT = 10; wormBuffs.elementalMaxT = 12; wormBuffs.waterMomentum = 0.8;
  renderPhase('crawling'); act(() => vi.advanceTimersByTime(20));
  const chip = host.querySelector('[aria-label="WATER element active"]');
  expect(chip.closest('.worm-hud-status-row')).not.toBeNull();
  expect(chip.textContent).toContain('10s');
  expect(chip.querySelector('.worm-momentum-meter').style.transform).toBe('scaleX(0.8)');
  expect(host.textContent).not.toContain('Turns slow you');
  expect(host.querySelector('.worm-power-detail')).toBeNull();
  act(() => chip.click());
  expect(useGameStore.getState().wormPaused).toBe(true);
  expect(host.querySelector('.worm-power-info').textContent).toContain('Momentum +20%');
  expect(host.querySelector('.worm-power-info').textContent).toContain('Turns retain 65% momentum');
  act(() => vi.advanceTimersByTime(2000));
  expect(chip.textContent).toContain('10s');
  act(() => host.querySelector('.worm-pause-resume').click());
  expect(host.querySelector('.worm-power-detail')).toBeNull();
  expect(useGameStore.getState().wormPaused).toBe(false);
});

it('confirms each completed task once without adding a banner or replaying it on pause or retry', () => {
  localStorage.removeItem('worm3_story_tracker_collapsed');
  const runId = useGameStore.getState().wormRunId;
  const checklist = value => ({ runId, levelId: 8, seconds: 349,
    goals: [{ key: 'orbs', label: 'Collect orbs', value, target: 24, done: value >= 24 }] });
  useGameStore.setState({ wormStoryLevel: 8, wormStoryStarted: true, wormStoryChecklist: checklist(23) });
  renderPhase('crawling');
  act(() => useGameStore.setState({ wormStoryChecklist: checklist(24) }));
  expect(host.querySelector('.worm-task-confirmed').textContent).toContain('✓ Collect orbs');
  expect(feel).toHaveBeenCalledExactlyOnceWith('storyTask', { priority: 0 });
  act(() => useGameStore.setState({ wormStoryChecklist: { ...checklist(24), seconds: 348 } }));
  expect(feel).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(1500));
  expect(host.querySelector('.worm-task-confirmed')).toBeNull();
  expect(host.querySelector('.worm-story-next').textContent).toContain('Tasks 1/1');
  expect(host.querySelector('.worm-story-glance-level').textContent).toBe('L8');
  act(() => host.querySelector('[aria-label="Pause"]').click());
  act(() => host.querySelector('.worm-pause-resume').click());
  expect(feel.mock.calls.filter(([event]) => event === 'storyTask')).toHaveLength(1);
  act(() => useGameStore.setState({ wormRunId: runId + 1 }));
  expect(host.querySelector('.worm-story-glance').textContent).toContain('Goals 0/3');
  expect(feel.mock.calls.filter(([event]) => event === 'storyTask')).toHaveLength(1);
});

it('gives healing priority over power and spawn text while keeping emergency jump guidance', () => {
  useGameStore.setState({ wormElementalTheme: 'water', wormSpecialNotice: { seq: 1, type: 'magnet', kind: 'spawn' }, wormJumpRescueActive: true });
  wormBuffs.tunnelNeeds = { ready: false, pickupsNeeded: 2, color: '#8094ef', savedFraction: 0, payableFraction: 0 };
  renderPhase('crawling');
  expect(host.querySelector('.worm-tunnel-glance')).toBeNull();
  expect(host.querySelector('.worm-hud-bar').dataset.traversal).toBe('no-heal');
  expect(host.querySelector('.worm-buffs')).toBeNull();
  expect(host.querySelector('.worm-special-notice')).toBeNull();
  expect(host.querySelector('.worm-jump-rescue-cue')).not.toBeNull();
  expect(host.querySelector('.worm-hud-bar').title).toContain('will not heal');
});

it('resumes a user pause when starting capture and restores the HUD afterward', () => {
  useGameStore.setState({ captureMode: false });
  renderPhase('crawling');
  act(() => host.querySelector('[aria-label="Pause"]').click());
  expect(useGameStore.getState().wormPaused).toBe(true);
  act(() => useGameStore.getState().setCaptureMode(true));
  expect(useGameStore.getState().wormPaused).toBe(false);
  expect(useGameStore.getState().wormPauseMenuOpen).toBe(false);
  expect(host.querySelector('.worm-pause-card')).toBeNull();
  act(() => useGameStore.getState().setCaptureMode(false));
  expect(host.querySelector('[aria-label="Pause"]')).not.toBeNull();
});

it('keeps the rotation timer with hidden chrome while recording pickups and launch countdown', () => {
  useGameStore.setState({ captureMode: true, wormPhase: 'crawling', wormOrbFlash: null });
  rotationClock.secondsLeft = 1.7;
  rotationClock.total = 10;
  rotationClock.warning = 0.8;
  rotationClock.held = false;
  act(() => root.render(<CaptureChrome><WormCrawlerHUD phase="crawling" wormAlive /></CaptureChrome>));
  act(() => vi.advanceTimersByTime(32));
  const chrome = host.querySelector('.capture-chrome');
  expect(chrome.hidden).toBe(true);
  const clock = host.querySelector('.worm-hud-bar .worm-rotation-clock');
  expect(clock.textContent).toContain('s');
  expect(clock.closest('.capture-chrome').hidden).toBe(true);
  expect(document.querySelector('.capture-rotation-clock')).toBeNull();
  act(() => useGameStore.setState({ wormOrbFlash: { color: '#ff9933', seq: 1 } }));
  expect(document.querySelector('.worm-orb-flash').closest('[hidden], [inert]')).toBeNull();
  act(() => useGameStore.setState({ wormGamePhase: 'countdown', wormCountdownStep: 3, wormPaused: true }));
  expect(document.querySelector('.worm-rotation-clock')).toBeNull();
  const countdown = document.querySelector('.worm-countdown-digit');
  expect(countdown.textContent).toBe('3');
  expect(countdown.closest('[hidden], [inert]')).toBeNull();
  expect(useGameStore.getState().wormPaused).toBe(true);
  act(() => root.render(null));
  expect(document.querySelector('.capture-gameplay-visual')).toBeNull();
});

it('shows the cube view and sim-driven countdown, then removes it on expiry', () => {
  useGameStore.setState({ wormViewPower: 'view-glass' });
  wormBuffs.viewPowerT = 20;
  renderPhase('crawling');
  expect(host.textContent).toContain('Glass Cube');
  expect(host.querySelector('[aria-label="Glass Cube active"]').textContent).toContain('20s');
  wormBuffs.viewPowerT = 7;
  act(() => vi.advanceTimersByTime(100));
  expect(host.querySelector('[aria-label="Glass Cube active"]').textContent).toContain('7s');
  act(() => useGameStore.setState({ wormViewPower: null }));
  expect(host.querySelector('[aria-label="Glass Cube active"]')).toBeNull();
});

it('shows Orb Shower with a live ten-second countdown and removes it when rain ends', () => {
  useGameStore.setState({ wormOrbShowerActive: true }); wormBuffs.orbShowerT = 10;
  renderPhase('crawling');
  const chip = () => host.querySelector('[aria-label="Orb Shower active"]');
  expect(chip().textContent).toContain('10.0s');
  wormBuffs.orbShowerT = 4.2; act(() => vi.advanceTimersByTime(100));
  expect(chip().textContent).toContain('4.2s');
  act(() => useGameStore.setState({ wormOrbShowerActive: false })); expect(chip()).toBeNull();
});

it('shows a simulation-driven rotation countdown inline, including urgency and holds', () => {
  Object.assign(rotationClock, { armed: true, total: 10, secondsLeft: 10, warning: 0, held: false });
  renderPhase('crawling');
  act(() => vi.advanceTimersByTime(20));
  const clock = host.querySelector('.worm-rotation-clock');
  expect(clock.parentElement.classList.contains('worm-hud-row')).toBe(true);
  expect(clock.closest('.worm-hud-bar')).not.toBeNull();
  expect(clock.textContent).toContain('s');
  expect(clock.textContent).toContain('10.0s');
  expect(clock.dataset.urgent).toBe('false');
  rotationClock.secondsLeft = 0;
  act(() => vi.advanceTimersByTime(20));
  expect(clock.textContent).toContain('0.0s');
  expect(clock.dataset.urgent).toBe('true');
  rotationClock.held = true;
  act(() => vi.advanceTimersByTime(20));
  expect(clock.dataset.held).toBe('true');
  expect(clock.getAttribute('aria-label')).toBe('Rotation held at 0.0 seconds');
  rotationClock.armed = false;
  act(() => vi.advanceTimersByTime(20));
  expect(clock.hidden).toBe(true);
});

it('minimizes quests from the top bar, remembers the choice and restores them', () => {
  renderPhase('crawling');
  expect(host.querySelector('.worm-mission-glance')).not.toBeNull();
  act(() => host.querySelector('[aria-label="Minimize quests"]').click());
  expect(host.querySelector('.worm-mission-glance')).toBeNull();
  expect(useGameStore.getState().settings.wormQuestsMinimized).toBe(true);
  act(() => root.render(null)); renderPhase('crawling');
  expect(host.querySelector('.worm-mission-glance')).toBeNull();
  act(() => host.querySelector('[aria-label="Show quests"]').click());
  expect(host.querySelector('.worm-mission-glance')).not.toBeNull();
  act(() => host.querySelector('[aria-label="Pause"]').click());
  // The quests switch lives on the pause card's Settings page.
  act(() => [...host.querySelectorAll('.worm-pause-key')].find(b => b.textContent === 'Settings').click());
  act(() => host.querySelector('.worm-quest-setting').click());
  expect(useGameStore.getState().settings.wormQuestsMinimized).toBe(true);
});

it('minimizes the story row and keeps fractional tile goals exact when restored', () => {
  const runId = useGameStore.getState().wormRunId;
  useGameStore.setState({ wormStoryLevel: 1, wormStoryStarted: true, wormStoryChecklist: { runId, levelId: 1, seconds: 250,
    goals: [{ key: 'bodyLength', label: 'Grow your worm (tiles)', value: 99, target: 100, done: false }] } });
  renderPhase('crawling');
  expect(host.querySelector('.worm-story-next').textContent).toContain('8.91/9');
  act(() => host.querySelector('[aria-label="Minimize quests"]').click());
  expect(host.querySelector('.worm-story-tracker')).toBeNull();
  act(() => host.querySelector('[aria-label="Show quests"]').click());
  act(() => host.querySelector('.worm-story-glance').click());
  expect(host.querySelector('.worm-story-live li').textContent).toContain('8.91/9');
  expect(host.querySelector('.worm-story-live li').dataset.done).toBe('false');
});

it('shows integer pickup totals instead of tile growth without changing inventory', () => {
  useGameStore.setState({ wormBodyTiles: 4, wormLengthTiles: 1.98, wormOrbInventory: { 1: 12, 2: 2 }, wormOrbPickups: { 1: 4, 2: 1 } });
  renderPhase('crawling');
  expect(host.querySelector('[aria-label="Worm length: 1.98 tiles"]')).toBeNull();
  expect(host.querySelector('[aria-label="Front: 4 orbs picked up"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="Left: 1 orbs picked up"]')).not.toBeNull();
  expect(useGameStore.getState().wormBodyTiles).toBe(4);
});

it('opens ordered recipe details directly from the top power bubble', () => {
  useGameStore.setState({ wormElementalTheme: 'water', wormElementalPartner: null,
    wormSpecials: [{ type: 'fire', id: 'partner' }] });
  wormBuffs.elementalT = 8; wormBuffs.elementalMaxT = 10;
  renderPhase('crawling');
  expect(host.querySelector('.worm-fusion-preview')).toBeNull();
  expect(host.querySelector('.worm-fusion-guide')).toBeNull();
  act(() => host.querySelector('.worm-buff-chip').click());
  expect(host.querySelector('[aria-label="Active power information"]')).not.toBeNull();
  expect(host.querySelector('.worm-fusion-preview').textContent).toContain('Water → Fire: Quench');
  expect(useGameStore.getState().wormPaused).toBe(true);
  const guide = host.querySelector('.worm-fusion-guide');
  expect(guide.open).toBe(false);
  expect(guide.querySelectorAll('li')).toHaveLength(30);
  expect(guide.textContent).toContain('Fire → Water: Steam');
  expect(guide.textContent).toContain('Water → Fire: Quench');
  expect(guide.textContent).toContain('Ice → Water: Frozen Wake');
  expect(guide.textContent).not.toContain('Currently uses');
  act(() => useGameStore.setState({ wormElementalTheme: 'fire', wormElementalPartner: 'water', wormSpecials: [] }));
  expect(host.querySelector('.worm-power-detail').textContent).toContain('Water → Fire: Quench');
  expect(host.querySelector('.worm-power-detail').textContent).toContain('without speeding bomb fuses');
  act(() => useGameStore.setState({ wormElementalTheme: null, wormElementalPartner: null, wormSpecials: [] }));
  wormBuffs.elementalT = 0;
});

it('keeps the fusion bubble compact and shows its benefits only after a tap', () => {
  wormBuffs.elementalT = 10; wormBuffs.elementalMaxT = 10; wormBuffs.waterMomentum = 1;
  useGameStore.setState({ wormElementalTheme: 'ice', wormElementalPartner: 'water', wormSpecials: [] });
  renderPhase('crawling');
  const fusion = () => host.querySelector('.worm-buff-item.is-fusion');
  expect(fusion().textContent).toContain('Fusion active');
  expect(fusion().textContent).toContain('Slipstream');
  expect(fusion().textContent).not.toContain('+40%');
  expect(host.querySelector('.worm-fusion-live')).toBeNull();
  expect(fusion().querySelectorAll('.worm-element-medal')).toHaveLength(2);
  expect(host.querySelector('.worm-pause-card')).toBeNull();
  act(() => useGameStore.setState({ wormElementalTheme: 'grass', wormElementalPartner: 'water' }));
  expect(fusion().textContent).toContain('Bloom');
  act(() => fusion().querySelector('button').click());
  expect(useGameStore.getState().wormPaused).toBe(true);
  expect(host.querySelector('.worm-power-info').textContent).toContain('Rain grows a pad every 4 tiles');
  act(() => host.querySelector('.worm-power-info .worm-pause-resume').click());
  expect(useGameStore.getState().wormPaused).toBe(false);
  act(() => useGameStore.setState({ wormElementalTheme: null, wormElementalPartner: null }));
  expect(fusion()).toBeNull();
  wormBuffs.elementalT = 0;
});

it.each([
  ['water', null, null],
  ['fire', 'ice', { key: 'ice>fire', seq: 1 }],
])('does not replay a power announcement or open a dialog after a tunnel (%s, %s)', (theme, partner, notice) => {
  wormBuffs.elementalT = 10; wormBuffs.elementalMaxT = 10;
  useGameStore.setState({ wormElementalTheme: theme, wormElementalPartner: partner, wormSpecials: [] });
  renderPhase('crawling');
  act(() => useGameStore.setState({ wormFusionNotice: notice }));
  for (let pass = 0; pass < 2; pass++) {
    for (const phase of ['windup', 'entering', 'tunnel', 'exiting', 'windout', 'crawling']) {
      renderPhase(phase);
      act(() => vi.advanceTimersByTime(4000));
      expect(host.querySelector('.worm-fusion-banner')).toBeNull();
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      expect(useGameStore.getState().wormPaused).toBe(false);
    }
  }
  const bubble = host.querySelector('.worm-buff-chip');
  expect(bubble.tagName).toBe('BUTTON');
  expect(bubble.getAttribute('aria-haspopup')).toBe('dialog');
  bubble.focus();
  act(() => bubble.click()); // Touch click and keyboard activation share this handler.
  const panel = host.querySelector('.worm-power-info');
  expect(panel).not.toBeNull();
  expect(useGameStore.getState().wormPaused).toBe(true);
  expect(useGameStore.getState().wormPauseMenuOpen).toBe(true);
  if (partner) {
    expect(panel.textContent).toContain('Ice → Fire: Meltdown');
    expect(panel.textContent).toContain('melt the ground');
  } else expect(panel.textContent).toContain('Water');
  act(() => panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(useGameStore.getState().wormPaused).toBe(false);
  expect(useGameStore.getState().wormPauseMenuOpen).toBe(false);
  expect(document.activeElement).toBe(bubble);
  wormBuffs.elementalT = 0;
});

it('opens view-pickup information from its bubble and resumes on dismissal', () => {
  useGameStore.setState({ wormViewPower: 'view-glass' });
  renderPhase('crawling');
  const bubble = host.querySelector('.worm-buff-chip');
  expect(bubble).not.toBeNull();
  act(() => bubble.click());
  const panel = host.querySelector('.worm-power-info');
  expect(panel.textContent).toContain('Glass Cube');
  expect(useGameStore.getState().wormPaused).toBe(true);
  act(() => panel.parentElement.click());
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(useGameStore.getState().wormPaused).toBe(false);
});

it('lets the arrival pause and resume without releasing gameplay early', () => {
  useGameStore.setState({ wormGamePhase: 'spawning', wormCountdownStep: 2, wormPaused: true });
  renderPhase('crawling');
  expect(host.querySelector('.worm-instrument').dataset.arriving).toBe('true');
  expect(document.querySelector('.worm-countdown--arrival')).not.toBeNull();
  act(() => host.querySelector('[aria-label="Pause"]').click());
  expect(useGameStore.getState().wormPauseMenuOpen).toBe(true);
  expect(document.querySelector('.worm-countdown')).toBeNull();
  act(() => host.querySelector('.worm-pause-resume').click());
  expect(useGameStore.getState().wormPauseMenuOpen).toBe(false);
  expect(useGameStore.getState().wormPaused).toBe(true);
  expect(document.querySelector('.worm-countdown--arrival')).not.toBeNull();
  act(() => useGameStore.setState({ wormGamePhase: 'active', wormCountdownStep: null, wormPaused: false }));
  expect(host.querySelector('.worm-instrument').hasAttribute('data-arriving')).toBe(false);
});

it('holds and releases flight through the touch Jump button and uses Fire during Boost cooldown', () => {
  const turns = vi.fn(); setWormTurnCallback(turns);
  wormBuffs.elementalAbilities = { fireReady: true };
  useGameStore.setState({ wormBoostState: 'cooldown' });
  renderPhase('crawling'); act(() => vi.advanceTimersByTime(110));
  const jump = host.querySelector('.worm-jump');
  act(() => jump.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  expect(turns.mock.calls.map(([action]) => action)).toEqual(['jump-hold', 'jump']);
  act(() => jump.dispatchEvent(new Event('pointerup', { bubbles: true })));
  expect(turns).toHaveBeenLastCalledWith('jump-release');
  act(() => jump.dispatchEvent(new Event('pointercancel', { bubbles: true })));
  expect(turns).toHaveBeenLastCalledWith('jump-release');
  const boost = host.querySelector('[aria-label="Boost"]');
  expect(boost.textContent).toContain('Flame dash');
  expect(boost.getAttribute('aria-disabled')).toBe('false');
  act(() => boost.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  expect(turns).toHaveBeenLastCalledWith('boost');
  wormBuffs.elementalAbilities = null; setWormTurnCallback(null);
});

it.each([['air', null], ['fire', 'air']])('labels the touch flight control for Air (%s, %s)', (theme, partner) => {
  useGameStore.setState({ wormElementalTheme: theme, wormElementalPartner: partner });
  renderPhase('crawling');
  const jump = host.querySelector('.worm-jump');
  // The key's label, not its whole text: the key also carries its keyboard legend.
  const label = () => jump.querySelector('.worm-control-label').textContent;
  expect(label()).toContain('Hold to fly');
  expect(jump.getAttribute('aria-label')).toContain('release to land');
  act(() => useGameStore.setState({ wormElementalTheme: null, wormElementalPartner: null }));
  expect(label()).toBe('Jump');
  expect(jump.querySelector('.worm-keycap').textContent).toBe('Space');
});

it('prioritizes the portal instruction over flight and keeps the same jump input', () => {
  const turns = vi.fn(); setWormTurnCallback(turns);
  useGameStore.setState({ wormElementalTheme: 'air', wormPhase: 'crawling' });
  act(() => root.render(<WormCrawlerHUD phase="crawling" wormAlive onFlippedTile />));
  const jump = host.querySelector('.worm-jump');
  const label = () => jump.querySelector('.worm-control-label').textContent;
  expect(label()).toBe('Jump to ride');
  expect(jump.getAttribute('aria-label')).toBe('Jump onto the raised tunnel');
  expect(jump.dataset.state).toBe('portal');
  act(() => jump.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })));
  expect(turns).toHaveBeenLastCalledWith('jump');
  act(() => useGameStore.setState({ wormJumpRescueActive: true }));
  expect(label()).toBe('Jump now');
  expect(jump.dataset.state).toBe('rescue');
  setWormTurnCallback(null);
});


it('provides a clear interactive cube stage above Free Play victory results', () => {
  useGameStore.setState({ wormGamePhase: 'solved' });
  renderPhase('crawling');
  const result = host.querySelector('.worm-freeplay-completion');
  expect(result.querySelector('.story-completion-cube')).not.toBeNull();
  expect(result.textContent).toContain('Pinch to zoom');
  expect(result.textContent).toContain('New game');
  expect(result.classList.contains('arcade-paper')).toBe(false);
});

it('colors the pause dock red for unfunded or dangerous tunnels and clears it on exit', () => {
  wormBuffs.tunnelNeeds = { ready: false, inTransit: true };
  renderPhase('tunnel');
  const bar = host.querySelector('.worm-hud-bar');
  expect(bar.dataset.traversal).toBe('no-heal');
  wormBuffs.tunnelNeeds = { ready: true, inTransit: true, collapsing: true };
  act(() => vi.advanceTimersByTime(110));
  expect(bar.dataset.traversal).toBe('no-heal');
  expect(bar.title).toContain('Dangerous');
  wormBuffs.tunnelNeeds = { ready: true, inTransit: true, healingAllowed: false };
  act(() => vi.advanceTimersByTime(110));
  expect(bar.dataset.traversal).toBe('no-heal');
  wormBuffs.tunnelNeeds = null;
  act(() => vi.advanceTimersByTime(110));
  expect(bar.dataset.traversal).toBeUndefined();
});

it('shows distinct non-color symbols beside Pause and signals clearance only after the trailing state', () => {
  const read = () => act(() => vi.advanceTimersByTime(110));
  const cue = () => host.querySelector('.worm-traversal-cue');
  const narration = () => host.querySelector('.worm-hud-bar [role="status"]').textContent;
  wormBuffs.tunnelNeeds = { ready: true, exit: { dirKey: 'NX' } };
  renderPhase('crawling');
  expect(cue().dataset.cue).toBe('heal');
  expect(narration()).toContain('Exit: cube left');
  expect(cue().querySelector('.worm-traversal-short').textContent).toBe('Left');
  const healShape = cue().querySelector('path').getAttribute('d');
  wormBuffs.tunnelNeeds = { ...wormBuffs.tunnelNeeds, ready: false };
  read();
  expect(cue().dataset.cue).toBe('ride');
  expect(cue().querySelector('path').getAttribute('d')).not.toBe(healShape);

  wormBuffs.tunnelNeeds = null;
  wormBuffs.tunnelTail = { heals: false };
  renderPhase('windout');
  read();
  expect(narration()).toBe('Tail exiting');
  wormBuffs.tunnelTail = null;
  wormBuffs.tunnelTailClear = true;
  renderPhase('crawling');
  read();
  expect(cue().dataset.cue).toBe('clear');
  expect(narration()).toBe('Tail clear');
  expect(cue().querySelector('.worm-traversal-short').textContent).toBe('Clear');
  expect(host.querySelector('[aria-label="Pause"]').disabled).toBe(false);

  act(() => {
    resetWormBuffs();
    useGameStore.setState({ wormRunId: useGameStore.getState().wormRunId + 1 });
  });
  expect(cue()).toBeNull();
});

it('offers Stationary from the in-run Settings and keeps far-side changes player controlled', () => {
  const previous = useGameStore.getState();
  const farSide = () => host.querySelector('[title="Far side"]');
  const steer = vi.fn();
  setWormTurnCallback(steer);
  try {
    renderPhase('crawling');
    expect(farSide()).toBeNull();
    act(() => host.querySelector('[aria-label="Pause"]').click());
    act(() => [...host.querySelectorAll('.worm-pause-key')].find(b => b.textContent === 'Settings').click());
    const select = host.querySelector('select');
    expect(select.labels[0].textContent).toBe('Camera mode');
    expect(select.value).toBe('follow');
    expect(host.querySelector('input[type="range"]')).not.toBeNull();
    act(() => {
      select.value = 'stationary';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(useGameStore.getState().settings.wormCameraMode).toBe('stationary');
    expect(host.querySelector('input[type="range"]')).toBeNull();
    act(() => host.querySelector('.worm-pause-card').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    act(() => host.querySelector('.worm-pause-resume').click());
    const count = useGameStore.getState().wormStationaryViewRequest;
    act(() => farSide().click());
    expect(useGameStore.getState().wormStationaryViewRequest).toBe(count + 1);
    const view = useGameStore.getState();
    const right = host.querySelector('[aria-label="Rotate view right"]');
    act(() => {
      right.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      right.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(useGameStore.getState().wormStationaryViewStep).toBe((view.wormStationaryViewStep + 1) % 8);
    expect(useGameStore.getState().wormSteadyViewStep).toBe(view.wormSteadyViewStep);
    expect(steer).not.toHaveBeenCalled();
    renderPhase('tunnel');
    expect(farSide()).not.toBeNull();
  } finally {
    setWormTurnCallback(null);
    act(() => useGameStore.setState(previous));
  }
});

it('offers three camera choices, and Steady Follow touch view turns are separate from worm steering', () => {
  const previous = useGameStore.getState();
  const steer = vi.fn();
  setWormTurnCallback(steer);
  try {
    renderPhase('crawling');
    act(() => host.querySelector('[aria-label="Pause"]').click());
    act(() => [...host.querySelectorAll('.worm-pause-key')].find(b => b.textContent === 'Settings').click());
    const select = host.querySelector('select');
    expect([...select.options].map(option => option.textContent)).toEqual(['Follow worm', 'Steady Follow', 'Stationary']);
    act(() => {
      select.value = 'steady';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(host.querySelector('.worm-pause-card').textContent).not.toContain('Follow the face');
    act(() => host.querySelector('.worm-pause-card').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    act(() => host.querySelector('.worm-pause-resume').click());
    const right = host.querySelector('[aria-label="Rotate view right"]');
    const start = useGameStore.getState().wormSteadyViewStep;
    act(() => {
      right.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      right.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(useGameStore.getState().wormSteadyViewStep).toBe((start + 1) % 8);
    expect(steer).not.toHaveBeenCalled();
    act(() => host.querySelector('.worm-steer-key').dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(steer).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().wormSteadyViewStep).toBe((start + 1) % 8);
    expect(host.querySelector('.worm-far-side-key[title="Far side"]')).toBeNull();
  } finally {
    setWormTurnCallback(null);
    act(() => useGameStore.setState(previous));
  }
});
