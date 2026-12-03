import { useEffect, useState } from 'react';
import { DataTexture, DefaultLoadingManager, EquirectangularReflectionMapping, LinearFilter, LinearSRGBColorSpace } from 'three';
import { RGBELoader, EXRLoader } from 'three-stdlib';
import { environmentExtension, reflectionData } from '../workers/environmentDecode.js';

// drei's suspending loader is not used for optional scenery: a failed
// useLoader request is rethrown during rendering, which reports a browser error
// even when a React boundary preserves the cube.
//
// The presets are drei's own pinned files (pmndrs/drei-assets@456060a, Poly
// Haven CC0), shipped in public/environments/presets/ instead of fetched from
// raw.githack.com on every cold start. The game uses two: city for reflections
// and the menus, night for the Level 10 cutscene. The other preset names can
// only come from a theme saved before they were retired, and take the city map
// rather than reach for a host outside the game's own.
export const PRESET_FILES = { city: 'potsdamer_platz_1k.hdr', night: 'dikhololo_night_1k.hdr' };
const PRESET_ROOT = `${import.meta.env?.BASE_URL ?? '/'}environments/presets/`;
// Absolute, so the loader's Request is valid outside a page too (tests, workers).
export const presetUrl = preset => {
  if (!preset) return null;
  const path = `${PRESET_ROOT}${PRESET_FILES[preset] ?? PRESET_FILES.city}`;
  try { return new URL(path, globalThis.location?.href).href; } catch { return path; }
};
const resources = new Map();

// A wide panorama's reflections come from a small copy of it (REFLECTION_WIDTH
// in environmentDecode.js), kept beside the texture the sky draws.
const reflectionMaps = new WeakMap();
/** The map to light and reflect with for a loaded panorama: its small copy, or itself. */
export const reflectionMapOf = texture => reflectionMaps.get(texture) ?? texture;

function loadOnMainThread(url) {
  const extension = environmentExtension(url);
  const Loader = extension === 'hdr' ? RGBELoader : extension === 'exr' ? EXRLoader : null;
  if (!Loader) return Promise.reject(new Error(`Unsupported environment file: ${url}`));
  return new Loader().loadAsync(url).then(texture => {
    const image = texture?.image;
    const reflection = image?.data && reflectionData({ width: image.width, height: image.height, data: image.data,
      format: texture.format, type: texture.type, flipY: texture.flipY });
    if (reflection) reflectionMaps.set(texture, environmentTexture(reflection));
    return texture;
  });
}

// Decoding a DWAA panorama took about two seconds of a phone's main thread and
// froze the loading cover halfway through, so maps are fetched and decoded in
// a worker (environmentWorker.js). Where no worker can start (tests, a browser
// without module workers, a worker that dies) the main thread loads as before.
// The worker is closed once it has sat idle for WORKER_IDLE_MS.
export const WORKER_IDLE_MS = 20000;
const decoder = { worker: null, broken: false, jobs: new Map(), next: 0, idle: 0 };

function stopWorker(broken) {
  clearTimeout(decoder.idle);
  decoder.worker?.terminate();
  decoder.worker = null;
  if (broken) decoder.broken = true;
  const jobs = [...decoder.jobs.values()];
  decoder.jobs.clear();
  for (const job of jobs) job.fallback();
}

function startWorker() {
  if (decoder.worker || decoder.broken) return decoder.worker;
  if (typeof Worker === 'undefined') return null;
  try {
    const worker = new Worker(new URL('../workers/environmentWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = decoder.jobs.get(data.id);
      if (!job) return;
      decoder.jobs.delete(data.id);
      if (!decoder.jobs.size) decoder.idle = setTimeout(() => stopWorker(false), WORKER_IDLE_MS);
      if (data.error) job.reject(new Error(data.error));
      else job.resolve(data.texData, data.reflection);
    };
    worker.onerror = event => {
      event?.preventDefault?.();
      stopWorker(true);
    };
    decoder.worker = worker;
  } catch {
    decoder.broken = true;
  }
  return decoder.worker;
}

// The fields each loader's own load() sets on its DataTexture.
function environmentTexture({ width, height, data, format, type, flipY }) {
  const texture = new DataTexture(data, width, height, format, type);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = flipY;
  texture.needsUpdate = true;
  return texture;
}

export function loadEnvironment(url) {
  const worker = startWorker();
  if (!worker) return loadOnMainThread(url);
  // The scene's loading cover waits on drei's progress, which counts the items
  // of three's default loading manager, so the worker's file is counted there
  // just as the main-thread loader's own fetch would be.
  const manager = DefaultLoadingManager;
  manager.itemStart(url);
  return new Promise((resolve, reject) => {
    const id = ++decoder.next;
    clearTimeout(decoder.idle);
    decoder.jobs.set(id, {
      resolve: (texData, reflection) => {
        manager.itemEnd(url);
        const texture = environmentTexture(texData);
        if (reflection) reflectionMaps.set(texture, environmentTexture(reflection));
        resolve(texture);
      },
      reject: error => { manager.itemError(url); manager.itemEnd(url); reject(error); },
      // Start the main-thread load before ending this item, so the count never
      // touches zero and lifts the cover early.
      fallback: () => { const load = loadOnMainThread(url); manager.itemEnd(url); load.then(resolve, reject); }
    });
    let href = url;
    try { href = new URL(url, globalThis.location?.href).href; } catch { /* already absolute */ }
    worker.postMessage({ id, url: href });
  });
}

function disposeEnvironment(texture) {
  reflectionMaps.get(texture)?.dispose();
  texture.dispose();
}

function acquire(url) {
  let resource = resources.get(url);
  if (!resource) {
    resource = { users: 0, texture: null, disposed: false, releaseTimer: null };
    resources.set(url, resource);
    resource.promise = Promise.resolve().then(() => loadEnvironment(url)).then(texture => {
      if (resource.disposed) { disposeEnvironment(texture); return null; }
      for (const map of new Set([texture, reflectionMapOf(texture)])) {
        map.mapping = EquirectangularReflectionMapping;
        map.colorSpace = LinearSRGBColorSpace;
      }
      resource.texture = texture;
      return texture;
    }).catch(error => {
      // Handle network/decoding failure here, never in a render or global error
      // listener. The scene's ordinary lights and solid backdrop remain intact.
      console.warn('[SafeEnvironment] environment map unavailable; continuing without it.', error?.message ?? error);
      return null;
    });
  }
  clearTimeout(resource.releaseTimer);
  resource.users++;
  return resource;
}

function release(url, resource) {
  resource.users--;
  if (resource.users) return;
  // StrictMode and same-turn scene switches can immediately acquire it again.
  // Otherwise dispose once the last reflection/panorama consumer is gone.
  resource.releaseTimer = setTimeout(() => {
    resource.disposed = true;
    if (resource.texture) disposeEnvironment(resource.texture);
    resources.delete(url);
  }, 0);
}

export default function useOptionalEnvironment({ preset, files, path = '' } = {}) {
  const url = files ? `${path}${files}` : presetUrl(preset);
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    if (!url) return undefined;
    let active = true;
    const resource = acquire(url);
    resource.promise.then(texture => { if (active) setLoaded({ url, texture, resource }); });
    return () => { active = false; release(url, resource); };
  }, [url]);
  // A newly selected panorama never receives the previous request's texture,
  // including when an older fetch resolves after switching away from it.
  return loaded?.url === url && resources.get(url) === loaded.resource ? loaded.texture : null;
}
