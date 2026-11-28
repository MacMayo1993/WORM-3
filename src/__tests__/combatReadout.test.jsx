import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGameStore } from '../hooks/useGameStore.js';
import { CombatCard, CombatFireButton } from '../worm/combat/CombatControls.jsx';
import { combatBridge, makeCombat, stepCombat } from '../worm/combat/portalCombat.js';

let host, root, previousAlive;
beforeEach(() => {
  vi.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  previousAlive = useGameStore.getState().wormAlive;
  useGameStore.setState({ wormAlive: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  combatBridge.current = null;
  useGameStore.setState({ wormAlive: previousAlive });
  vi.useRealTimers();
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

it.each([null, 'fire'])('hides live wave details after sealing with surviving enemies (infusion: %s)', element => {
  const tile = { x: 2, y: 2, z: 4, dirKey: 'PZ' };
  const c = makeCombat(5, tile);
  Object.assign(c, { started: true, waveSpawned: 3, score: 100, kills: 1, element, elementT: element ? 10 : 0 });
  c.enemies = [1, 2].map(id => ({ id, tile, emerging: 0 }));
  combatBridge.current = c;
  act(() => root.render(<CombatCard />));
  expect(host.textContent).toContain(element ? 'Fire · 10s' : '2 remaining');

  act(() => {
    stepCombat(c, .05, { blocked: false, portalOpen: false, canFinish: true });
    vi.advanceTimersByTime(100);
  });
  expect(c.won).toBe(true);
  expect(c.enemies).toHaveLength(0);
  expect(host.textContent).toContain('Portal sealed!');
  expect(host.textContent).toContain('100 pts');
  expect(host.textContent).toContain('1 defeated');
  expect(host.textContent).toContain('Try again');
  expect(host.querySelector('.worm-combat-readout').textContent).not.toMatch(/remaining|Fire/);
});

it('hides the live wave count on death while keeping the final score', () => {
  const c = makeCombat(5, { x: 2, y: 2, z: 4, dirKey: 'PZ' });
  Object.assign(c, { started: true, score: 100 });
  combatBridge.current = c;
  act(() => root.render(<CombatCard />));
  expect(host.textContent).toContain('3 remaining');
  act(() => useGameStore.setState({ wormAlive: false }));
  expect(host.textContent).toContain('Run ended.');
  expect(host.textContent).toContain('100 pts');
  expect(host.querySelector('.worm-combat-readout').textContent).not.toContain('remaining');
});

it('keeps idle combat controls still and updates the next displayed ammo, warning and timer', () => {
  const c = makeCombat(5, { x: 2, y: 2, z: 4, dirKey: 'PZ' });
  Object.assign(c, { started: true, ammo: 2, element: 'fire', elementT: 2.8, spawnTimer: 10 });
  combatBridge.current = c;
  const commits = vi.fn();
  act(() => root.render(<React.Profiler id="controls" onRender={commits}><CombatCard /><CombatFireButton /></React.Profiler>));
  commits.mockClear();
  for (let i = 0; i < 10; i++) act(() => {
    c.elementT -= .05;
    vi.advanceTimersByTime(100);
  });
  expect(commits).not.toHaveBeenCalled();
  act(() => {
    Object.assign(c, { ammo: 0, elementT: 1.8, spawnTimer: 0, intermission: 0 });
    vi.advanceTimersByTime(100);
  });
  expect(host.textContent).toContain('Fire · 2s');
  expect(host.textContent).toContain('Portal charging');
  expect(host.querySelector('[aria-label="Fire parity shot, 0 of 3 ready"]')).toBeTruthy();
});
