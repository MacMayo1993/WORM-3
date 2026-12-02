import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import WormSwipeControls from '../worm/WormSwipeControls.jsx';
import CaptureController from '../components/capture/CaptureController.jsx';
import { useGameStore } from '../hooks/useGameStore.js';
vi.mock('@react-three/fiber', () => ({ useThree: () => ({ camera: {} }) }));
let root, host, turn;
const finger = (x = 10, y = 10, id = 1) => ({ clientX: x, clientY: y, identifier: id });
const touch = (type, touches, changedTouches = touches, target = window) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(e, { touches: { value: touches }, changedTouches: { value: changedTouches } });
  act(() => target.dispatchEvent(e));
};
beforeEach(() => {
  vi.useFakeTimers(); globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  useGameStore.setState({ captureMode: true, wormHealerMode: true, wormControlMode: 'non-oriented' });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host); turn = vi.fn();
  act(() => root.render(<><CaptureController /><WormSwipeControls onTurn={turn} worm={{}} /></>));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); delete globalThis.IS_REACT_ACT_ENVIRONMENT; });
it('keeps taps for jumps, swipes for turns and up-swipes for boosts', () => {
  touch('touchstart', [finger()]); touch('touchend', [], [finger()]);
  expect(turn).toHaveBeenLastCalledWith('jump');
  touch('touchstart', [finger()]); touch('touchend', [], [finger(50)]);
  expect(turn).toHaveBeenLastCalledWith('right');
  touch('touchstart', [finger(10, 70)]); touch('touchend', [], [finger()]);
  expect(turn).toHaveBeenLastCalledWith('boost');
});
it('supports hold-to-fire and stops on release without jumping', () => {
  touch('touchstart', [finger()]); act(() => vi.advanceTimersByTime(350));
  expect(turn).toHaveBeenLastCalledWith('fire-start');
  touch('touchend', [], [finger()]); expect(turn).toHaveBeenLastCalledWith('fire-stop');
  expect(turn).not.toHaveBeenCalledWith('jump');
});
it('cancels pending fire when swiping or using the two-finger exit', () => {
  touch('touchstart', [finger()]); touch('touchmove', [finger(70)]);
  act(() => vi.advanceTimersByTime(350)); expect(turn).not.toHaveBeenCalledWith('fire-start');
  touch('touchend', [], [finger(70)]); turn.mockClear();
  touch('touchstart', [finger()]); touch('touchstart', [finger(), finger(60, 10, 2)]);
  act(() => vi.advanceTimersByTime(1000));
  touch('touchend', [], [finger(), finger(60, 10, 2)]);
  expect(useGameStore.getState().captureMode).toBe(false);
  expect(turn).not.toHaveBeenCalledWith('fire-start'); expect(turn).not.toHaveBeenCalledWith('jump');
});
it('does not turn ordinary HUD taps into capture jumps', () => {
  act(() => useGameStore.getState().setCaptureMode(false));
  touch('touchstart', [finger()]); touch('touchend', [], [finger()]);
  expect(turn).not.toHaveBeenCalledWith('jump');
});
it('leaves keyboard input on camera buttons to the UI', () => {
  const panel = document.createElement('div'); panel.dataset.gameInput = 'ui';
  const button = document.createElement('button'); panel.append(button); host.append(panel);
  turn.mockClear();
  for (const key of [' ', 'ArrowLeft', 'q', 'f']) act(() => button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  expect(turn).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })));
  expect(turn).toHaveBeenCalledWith('jump');
});
it('holds Air flight independently of fire and releases it on Space-up or blur', () => {
  const worm = { elementalType: { current: 'air' }, elementalPair: { current: null }, elementalT: { current: 10 } };
  act(() => root.render(<WormSwipeControls onTurn={turn} worm={worm} />));
  turn.mockClear();
  const key = (type, value, repeat = false) => act(() => window.dispatchEvent(new KeyboardEvent(type, { key: value, repeat, bubbles: true })));
  key('keydown', ' ');
  key('keydown', ' ', true);
  expect(turn.mock.calls.filter(([action]) => action === 'jump')).toHaveLength(1);
  expect(turn).toHaveBeenCalledWith('jump-hold');
  worm.elementalT.current = 0;
  key('keydown', ' ', true);
  expect(turn.mock.calls.filter(([action]) => action === 'jump')).toHaveLength(1);
  key('keyup', 'f');
  expect(turn).toHaveBeenCalledWith('fire-stop');
  expect(turn).not.toHaveBeenCalledWith('jump-release');
  key('keyup', ' ');
  expect(turn).toHaveBeenLastCalledWith('jump-release');
  turn.mockClear();
  key('keydown', ' ');
  act(() => window.dispatchEvent(new Event('blur')));
  expect(turn).toHaveBeenCalledWith('jump-release');
  expect(turn).toHaveBeenCalledWith('fire-stop');
});

it('leaves touch gestures on camera buttons to the UI without taking cube swipes', () => {
  const panel = document.createElement('div'); panel.dataset.gameInput = 'ui';
  const button = document.createElement('button'); panel.append(button); host.append(panel);
  turn.mockClear();
  touch('touchstart', [finger()], undefined, button);
  act(() => vi.advanceTimersByTime(400));
  touch('touchend', [], [finger()], button);
  expect(turn).not.toHaveBeenCalled();
  touch('touchstart', [finger()]); touch('touchend', [], [finger(50)]);
  expect(turn).toHaveBeenCalledWith('right');
});
it('boosts on Shift in any steering and on Up in relative steering, but not during a jump rescue', () => {
  const key = value => act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })));
  turn.mockClear();
  key('Shift');
  expect(turn).toHaveBeenLastCalledWith('boost');
  key('ArrowUp');
  expect(turn).toHaveBeenCalledTimes(2);
  expect(turn).toHaveBeenLastCalledWith('boost');
  act(() => useGameStore.setState({ wormJumpRescueActive: true }));
  turn.mockClear();
  key('Shift');
  expect(turn).not.toHaveBeenCalled();
  act(() => useGameStore.setState({ wormJumpRescueActive: false, wormControlMode: 'oriented' }));
  act(() => root.render(<><CaptureController /><WormSwipeControls onTurn={turn} worm={{ pos: { current: {} } }} /></>));
  turn.mockClear();
  key('ArrowUp');
  expect(turn).not.toHaveBeenCalledWith('boost');
  key('Shift');
  expect(turn).toHaveBeenLastCalledWith('boost');
});
