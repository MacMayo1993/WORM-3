// src/workers/environmentDecode.js
// Turns a fetched panorama (.exr or .hdr) into the plain fields a DataTexture
// needs. Pure, so the environment worker can run it off the main thread and a
// test can run it on a real file.
//
// The panoramas are DWAA-compressed EXRs (environmentEncoding.test.js), and
// decoding DWAA in JavaScript is slow: a menu panorama took about two seconds of
// a phone's main thread, which froze the loading cover halfway through.
import { DataUtils } from 'three';
import { EXRLoader, RGBELoader } from 'three-stdlib';

export const environmentExtension = (url) => url.split('?')[0].split('.').at(-1).toLowerCase();

export function decodeEnvironmentBuffer(buffer, extension) {
  const loader = extension === 'hdr' ? new RGBELoader() : extension === 'exr' ? new EXRLoader() : null;
  if (!loader) throw new Error(`Unsupported environment file: .${extension}`);
  const { width, height, data, format, type } = loader.parse(buffer);
  // Same orientation as each loader's own load(): RGBE rows run top-down, EXR bottom-up.
  return { width, height, data, format, type, flipY: extension === 'hdr' };
}

// Reflections are worked out from a copy this wide (three's PMREM makes cube
// faces a quarter of the source's width, so 256, as the play scene's city map
// already gives). From a 4096-wide panorama the faces were 1024 and the GPU
// built two 3072×4096 half-float targets and blurred them while the loading
// cover played, which froze it on phones. The panorama itself stays full size
// for the sky.
export const REFLECTION_WIDTH = 1024;

let halfTable = null;
const halfToFloat = () => {
  if (!halfTable) {
    halfTable = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) halfTable[i] = DataUtils.fromHalfFloat(i);
  }
  return halfTable;
};

// A box-filtered copy of a decoded panorama for the reflections, or null when it
// is already no wider than `target`. Same format, type and row order.
export function reflectionData({ width, height, data, format, type, flipY }, target = REFLECTION_WIDTH) {
  if (width <= target) return null;
  const w = target, h = Math.max(1, Math.round((height * target) / width));
  const channels = data.length / (width * height);
  const half = data instanceof Uint16Array;
  const read = half ? halfToFloat() : null;
  const column = new Uint32Array(width), across = new Uint32Array(w);
  for (let x = 0; x < width; x++) across[(column[x] = Math.floor((x * w) / width))]++;
  const down = new Uint32Array(h);
  const sums = new Float32Array(w * h * channels);
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y * h) / height);
    down[row]++;
    const base = row * w;
    let s = y * width * channels;
    for (let x = 0; x < width; x++) {
      const t = (base + column[x]) * channels;
      for (let c = 0; c < channels; c++, s++) sums[t + c] += half ? read[data[s]] : data[s];
    }
  }
  const out = half ? new Uint16Array(sums.length) : new Float32Array(sums.length);
  for (let row = 0, t = 0; row < h; row++) for (let x = 0; x < w; x++) {
    const count = down[row] * across[x];
    for (let c = 0; c < channels; c++, t++) out[t] = half ? DataUtils.toHalfFloat(sums[t] / count) : sums[t] / count;
  }
  return { width: w, height: h, data: out, format, type, flipY };
}
