import React, { act } from 'react';
import { createRoot, extend } from '@react-three/fiber';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import FlipCheckMarks from '../3d/FlipCheckMarks.jsx';
import { makeCubies } from '../game/cubeState.js';
import { flipCheckTiles } from '../game/flipCheck.js';
import { useGameStore } from '../hooks/useGameStore.js';

extend(THREE);

it('marks every misplaced free-play tile, hides during turns, and releases both rings', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const before = useGameStore.getState();
  const size = 6, cubies = makeCubies(size);
  for (const slab of cubies) for (const row of slab) for (const cubie of row) {
    if ((cubie.x + cubie.y + cubie.z) % 2) {
      for (const sticker of Object.values(cubie.stickers)) sticker.curr = 1 + sticker.curr % 6;
    }
  }
  const wrong = flipCheckTiles(cubies, size).length;
  expect(wrong).toBeGreaterThan(54);
  useGameStore.setState({ size, cubies, flipFreeplay: true, currentLevelData: null, animState: null, flipCheck: false });
  const canvas = document.createElement('canvas');
  const gl = { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas,
    xr: { addEventListener() {}, removeEventListener() {} }, shadowMap: {}, renderLists: { dispose() {} }, forceContextLoss() {} };
  const root = createRoot(canvas);
  root.configure({ gl, frameloop: 'never', size: { width: 412, height: 915 } });
  let store, disposals;
  try {
    await act(async () => { store = root.render(<FlipCheckMarks />); });
    const rings = store.getState().scene.getObjectsByProperty('name', 'FlipCheckMarks');
    expect(rings).toHaveLength(2);
    disposals = rings.map(r => vi.spyOn(r, 'dispose'));
    expect(rings.every(r => !r.visible)).toBe(true);
    await act(async () => useGameStore.setState({ flipCheck: true }));
    expect(rings.every(r => r.visible && r.count === wrong)).toBe(true);
    expect(rings[1].instanceMatrix).toBe(rings[0].instanceMatrix);
    await act(async () => useGameStore.setState({ animState: { t: 0 } }));
    expect(rings.every(r => !r.visible)).toBe(true);
    await act(async () => useGameStore.setState({ animState: null }));
    expect(rings.every(r => r.visible)).toBe(true);
  } finally {
    await act(async () => root.unmount());
    useGameStore.setState(before, true);
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
  for (const dispose of disposals) expect(dispose).toHaveBeenCalled();
});
