import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { DefaultLoadingManager, HalfFloatType, LinearFilter, RGBAFormat } from 'three';
import { decodeEnvironmentBuffer, environmentExtension } from '../workers/environmentDecode.js';

// Decoding a DWAA panorama on the main thread froze the loading cover halfway
// through on phones; the worker does it now, and these hold what it hands back.

const file = (path) => {
  const bytes = readFileSync(join(process.cwd(), 'public/environments', path));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

describe('decodeEnvironmentBuffer', () => {
  it('decodes a shipped DWAA panorama into half-float RGBA rows, bottom-up', () => {
    const tex = decodeEnvironmentBuffer(file('desert.exr'), 'exr');
    expect(tex.width).toBeGreaterThan(0);
    expect(tex.height).toBeGreaterThan(0);
    expect(tex.data).toBeInstanceOf(Uint16Array);
    expect(tex.data.length).toBe(tex.width * tex.height * 4);
    expect(tex.type).toBe(HalfFloatType);
    expect(tex.format).toBe(RGBAFormat);
    expect(tex.flipY).toBe(false);
  });

  it('decodes the shipped city preset and flips it as RGBELoader does', () => {
    const tex = decodeEnvironmentBuffer(file('presets/potsdamer_platz_1k.hdr'), 'hdr');
    expect(tex.data.length).toBe(tex.width * tex.height * 4);
    expect(tex.type).toBe(HalfFloatType);
    expect(tex.flipY).toBe(true);
  });

  it('refuses a file it cannot read', () => {
    expect(() => decodeEnvironmentBuffer(new ArrayBuffer(8), 'png')).toThrow(/Unsupported/);
    expect(environmentExtension('/a/b/Cave.EXR?v=2')).toBe('exr');
  });
});

describe('the environment worker client', () => {
  let workers, mainLoads;

  class FakeWorker {
    constructor(url, options) {
      this.url = String(url);
      this.options = options;
      this.posted = [];
      this.terminated = false;
      workers.push(this);
    }
    postMessage(message) { this.posted.push(message); }
    terminate() { this.terminated = true; }
    reply(data) { this.onmessage({ data }); }
  }

  const load = async () => {
    vi.resetModules();
    vi.doMock('three-stdlib', () => ({
      RGBELoader: class { loadAsync(url) { return mainLoads(url); } },
      EXRLoader: class { loadAsync(url) { return mainLoads(url); } }
    }));
    return import('../3d/useOptionalEnvironment.js');
  };
  const texData = (flipY = false) => ({ width: 2, height: 1, data: new Uint16Array(8), format: RGBAFormat, type: HalfFloatType, flipY });

  beforeEach(() => {
    workers = [];
    mainLoads = vi.fn(() => Promise.resolve('main-thread texture'));
    vi.stubGlobal('Worker', FakeWorker);
    vi.spyOn(DefaultLoadingManager, 'itemStart');
    vi.spyOn(DefaultLoadingManager, 'itemEnd');
    vi.spyOn(DefaultLoadingManager, 'itemError');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.doUnmock('three-stdlib');
  });

  it('decodes in a module worker and builds the texture the loaders would', async () => {
    const { loadEnvironment } = await load();
    const pending = loadEnvironment('/WORM-3/environments/desert.exr');
    expect(workers).toHaveLength(1);
    expect(workers[0].url).toMatch(/environmentWorker/);
    expect(workers[0].options).toEqual({ type: 'module' });
    const [{ id, url }] = workers[0].posted;
    expect(url).toBe(new URL('/WORM-3/environments/desert.exr', location.href).href);
    // The cover waits on drei's progress, which counts this item.
    expect(DefaultLoadingManager.itemStart).toHaveBeenCalledWith('/WORM-3/environments/desert.exr');
    expect(DefaultLoadingManager.itemEnd).not.toHaveBeenCalled();

    const sent = texData(true);
    workers[0].reply({ id, texData: sent });
    const texture = await pending;
    expect(texture.image).toEqual({ data: sent.data, width: 2, height: 1 });
    expect(texture.type).toBe(HalfFloatType);
    expect(texture.minFilter).toBe(LinearFilter);
    expect(texture.magFilter).toBe(LinearFilter);
    expect(texture.generateMipmaps).toBe(false);
    expect(texture.flipY).toBe(true);
    expect(DefaultLoadingManager.itemEnd).toHaveBeenCalledWith('/WORM-3/environments/desert.exr');
    expect(mainLoads).not.toHaveBeenCalled();
  });

  it('reuses one worker and closes it once it has sat idle', async () => {
    vi.useFakeTimers();
    const { loadEnvironment, WORKER_IDLE_MS } = await load();
    const a = loadEnvironment('/a.exr');
    const b = loadEnvironment('/b.exr');
    expect(workers).toHaveLength(1);
    const [first, second] = workers[0].posted;
    workers[0].reply({ id: first.id, texData: texData() });
    await a;
    vi.advanceTimersByTime(WORKER_IDLE_MS);
    expect(workers[0].terminated).toBe(false); // still busy with b
    workers[0].reply({ id: second.id, texData: texData() });
    await b;
    vi.advanceTimersByTime(WORKER_IDLE_MS - 1);
    expect(workers[0].terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(workers[0].terminated).toBe(true);
    loadEnvironment('/c.exr');
    expect(workers).toHaveLength(2);
  });

  it('reports a file the worker could not fetch or decode', async () => {
    const { loadEnvironment } = await load();
    const pending = loadEnvironment('/missing.exr');
    workers[0].reply({ id: workers[0].posted[0].id, error: '404 Not Found for /missing.exr' });
    await expect(pending).rejects.toThrow(/404/);
    expect(DefaultLoadingManager.itemError).toHaveBeenCalledWith('/missing.exr');
    expect(DefaultLoadingManager.itemEnd).toHaveBeenCalledWith('/missing.exr');
    expect(mainLoads).not.toHaveBeenCalled();
  });

  it('hands its files to the main thread if the worker dies, without ending the count first', async () => {
    const { loadEnvironment } = await load();
    const pending = loadEnvironment('/cave.exr');
    const order = [];
    mainLoads.mockImplementation((url) => { order.push(`load ${url}`); return Promise.resolve('main-thread texture'); });
    DefaultLoadingManager.itemEnd.mockImplementation((url) => order.push(`end ${url}`));
    const event = { preventDefault: vi.fn() };
    workers[0].onerror(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(workers[0].terminated).toBe(true);
    await expect(pending).resolves.toBe('main-thread texture');
    expect(order).toEqual(['load /cave.exr', 'end /cave.exr']);
    // A broken worker is not retried: later maps load on the main thread at once.
    await expect(loadEnvironment('/snow.exr')).resolves.toBe('main-thread texture');
    expect(workers).toHaveLength(1);
  });

  it('loads on the main thread where there is no Worker', async () => {
    vi.stubGlobal('Worker', undefined);
    const { loadEnvironment } = await load();
    await expect(loadEnvironment('/forest.exr')).resolves.toBe('main-thread texture');
    expect(mainLoads).toHaveBeenCalledWith('/forest.exr');
    expect(DefaultLoadingManager.itemStart).not.toHaveBeenCalled();
  });
});
