import { afterEach, expect, it, vi } from 'vitest';
import { makeCubies } from '../game/cubeState.js';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('delivers a frozen winner again when a last-moment heal supersedes its message', async () => {
  vi.useFakeTimers({ toFake:['performance','setTimeout','clearTimeout'] });
  const messages = [];
  const worker = { postMessage: message => messages.push(message) };
  vi.stubGlobal('self', worker);
  let seed = 313;
  vi.spyOn(Math,'random').mockImplementation(() => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296));
  await import('../workers/chaosWorker.js');
  const cubies = makeCubies(2);
  worker.onmessage({ data: { type:'START', payload:{ size:2, cubies, gen:1, chaosLevel:5, disparityFlipCap:3 } } });
  vi.advanceTimersByTime(60000);
  const winner = messages.find(m => m.payload?.winner?.length);
  expect(winner?.payload.gen).toBe(1);
  worker.onmessage({ data:{ type:'SYNC_CUBIES', payload:{ cubies, gen:2 } } });
  expect(messages.at(-1).payload).toMatchObject({ gen:2, winner:winner.payload.winner, finalState:winner.payload.finalState });
  worker.onmessage({ data:{ type:'STOP' } });
});
