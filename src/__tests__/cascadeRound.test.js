import { expect, it } from 'vitest';
import { makeCubies } from '../game/cubeState.js';
import { rotateSliceCubies } from '../game/cubeRotation.js';
import { ANTIPODAL_COLOR } from '../utils/constants.js';
import { buildManifoldGridMap, findAntipodalStickerByGrid } from '../game/manifoldLogic.js';
import { createHealController } from '../chaos/healController.js';
import { newCascade, buyCascadeTool, completeCascade, readCascadeBests, CASCADE_BESTS_KEY } from '../game/cascadeEconomy.js';

function round(size = 3) {
  let state = { size, chaosLevel: 3, disparityFlipCap: 8, disparityGameLength: 'medium', cubies: makeCubies(size),
    disparityRoundId: 1, chaosFocusFaces: [], cubiePops: {}, disparityParityScore: 0, chaosResyncEpoch: 0 };
  state.cascadeRun = newCascade(1, state);
  const store = { getState: () => state, setState: patch => { state = { ...state, ...patch }; } };
  const map = () => buildManifoldGridMap(state.cubies, size);
  const damage = (id, flips = 1) => {
    const m = map(), st = m.get(id).sticker;
    for (const t of [st, findAntipodalStickerByGrid(m, st, size).sticker]) {
      t.curr = ANTIPODAL_COLOR[t.orig]; t.flips = flips;
    }
  };
  const controller = createHealController(store);
  return { ...store, ...controller, map, damage, tapId: id => controller.tap(map().get(id)), run: () => state.cascadeRun };
}

it.each([2,3,4,5])('re-resolves a delayed wave after a real rotation on %i×%i', size => {
  const r = round(size);
  r.damage('M1-001'); r.damage('M1-002');
  r.tapId('M1-001');
  expect(r.run().score).toBe(1);
  r.setState({ cubies: rotateSliceCubies(r.getState().cubies, size, 'depth', size-1, 1) });
  r.advance(130);
  expect(r.map().get('M1-002').sticker.flips).toBe(0);
  expect(r.run()).toMatchObject({ score: 2, charge: 2, biggest: 2 });
  expect(r.run().labels[0]).toMatchObject({ gain: 2, stickers: 4 });
  expect(r.getState().disparityParityScore).toBe(10);
});

it('awards one repair across overlapping jobs and skips a newly capped target', () => {
  const r = round();
  for (const id of ['M1-001','M1-002','M1-003']) r.damage(id);
  r.tapId('M1-001'); r.tapId('M1-003');
  r.damage('M1-002',8);
  r.advance(130); r.advance(130);
  expect(r.run().score).toBe(2);
  expect(r.map().get('M1-002').sticker.flips).toBe(8);
  r.damage('M1-002'); r.tapId('M1-002'); r.tapId('M4-002');
  expect(r.run().score).toBe(3);
});

it('quotes purchases atomically and remembers the amplifier rank at tap time', () => {
  const r = round();
  r.setState({ cascadeRun: { ...r.run(), charge: 40 } });
  r.damage('M1-001'); r.damage('M1-002'); r.tapId('M1-001');
  const purchased = buyCascadeTool(r.run(),'amplifier',12);
  expect(buyCascadeTool(purchased,'amplifier',12)).toBe(purchased);
  r.setState({ cascadeRun: purchased });
  r.advance(130);
  expect(r.run().score).toBe(2);
  r.damage('M1-001'); r.tapId('M1-001');
  expect(r.run().score).toBe(4);
  expect(r.getState().disparityParityScore).toBe(15);
});

it('bridges a healthy gap only on a successful crossing and never pays bridge PP', () => {
  const r = round();
  r.setState({ cascadeRun: buyCascadeTool({ ...r.run(), charge: 8 }, 'bridge', 8) });
  r.damage('M1-001'); r.damage('M1-003'); r.tapId('M1-001');
  const gap = r.map().get('M1-002').sticker;
  gap.flips = 8; r.advance(130);
  expect(r.run()).toMatchObject({ bridge: true, score: 1 });
  gap.flips = 0; r.damage('M1-001'); r.tapId('M1-001'); r.advance(130);
  expect(r.run()).toMatchObject({ bridge: false, score: 3 });
  expect(r.getState().disparityParityScore).toBe(10);
  expect(gap.flips).toBe(0);
});

it('Pulse Worm skips empty ticks, respects focus and active time, and earns only Charge', () => {
  const r = round();
  r.setState({ cascadeRun: buyCascadeTool({ ...r.run(), charge: 12 }, 'worm', 12), chaosFocusFaces:[2,5] });
  r.advance(30000);
  expect(r.run().score).toBe(0);
  r.damage('M1-001',7); r.damage('M2-004',3);
  r.setState({ animState: {} }); r.advance(10000);
  r.setState({ animState: null }); r.advance(7999);
  expect(r.run().score).toBe(0);
  r.advance(1);
  expect(r.run()).toMatchObject({ score: 3, helperScore: 3, biggest: 0 });
  expect(r.map().get('M2-004').sticker.flips).toBe(0);
  expect(r.getState().disparityParityScore).toBe(0);
});

it('drops work at a winner or round change and accepts legacy saves', () => {
  const r = round();
  r.damage('M1-001'); r.damage('M1-002'); r.tapId('M1-001');
  r.setState({ disparityWinner: { pair: [] } }); r.advance(500);
  expect(r.tapId('M1-002')).toBe(false);
  r.setState({ disparityWinner:null, disparityRoundId:2, cascadeRun:newCascade(2,r.getState()) });
  r.advance(500);
  expect(r.run().score).toBe(0);
  const bests = completeCascade({}, { ...r.run(), score: 15, biggest: 3 });
  expect(completeCascade(bests,r.run())).toEqual(bests);
  localStorage.setItem(CASCADE_BESTS_KEY,'{"3/3/8/medium":null}');
  expect(readCascadeBests()).toEqual({});
  localStorage.removeItem(CASCADE_BESTS_KEY);
});

it('offers lower prices on short boards and requires a fresh quote for each rank', () => {
  const r = round(2);
  const run = { ...newCascade(1,{ ...r.getState(), disparityFlipCap:3 }), charge:8 };
  expect(buyCascadeTool(run,'worm',12)).toBe(run);
  expect(buyCascadeTool(run,'worm',3)).toMatchObject({ charge:5,worm:true });
});

it('recognizes a six-operation manual across a seam as twelve stickers and 30 global PP', () => {
  const r = round(4);
  // Three touching tiles on the front face lead over its top edge onto the roof.
  const ids = ['M1-001', 'M1-002', 'M1-003', 'M3-013', 'M3-014', 'M3-015'];
  ids.forEach(id => r.damage(id));
  r.tapId(ids[0]);
  for (let i=0;i<6;i++) r.advance(130);
  expect(r.run()).toMatchObject({score:6, charge:6, biggest:6, manualScore:6});
  expect(r.run().labels[0]).toMatchObject({gain:6, stickers:12});
  expect(r.getState().disparityParityScore).toBe(30);
});

it('leaves the last threatened pairs to the player', () => {
  const r = round();
  const keep = new Set(['M1-001','M2-001','M3-001','M4-001','M5-001','M6-001']);
  for (const [id, tile] of r.map()) if (!keep.has(id)) tile.sticker.flips = 8;
  r.setState({ cascadeRun: { ...r.run(), worm:true } });
  r.damage('M1-001');
  r.advance(8000); expect(r.run().score).toBe(0);
  r.tapId('M1-001'); expect(r.run().score).toBe(1);
});
