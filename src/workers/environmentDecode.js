// src/workers/environmentDecode.js
// Turns a fetched panorama (.exr or .hdr) into the plain fields a DataTexture
// needs. Pure, so the environment worker can run it off the main thread and a
// test can run it on a real file.
//
// The panoramas are DWAA-compressed EXRs (environmentEncoding.test.js), and
// decoding DWAA in JavaScript is slow: a menu panorama took about two seconds of
// a phone's main thread, which froze the loading cover halfway through.
import { EXRLoader, RGBELoader } from 'three-stdlib';

export const environmentExtension = (url) => url.split('?')[0].split('.').at(-1).toLowerCase();

export function decodeEnvironmentBuffer(buffer, extension) {
  const loader = extension === 'hdr' ? new RGBELoader() : extension === 'exr' ? new EXRLoader() : null;
  if (!loader) throw new Error(`Unsupported environment file: .${extension}`);
  const { width, height, data, format, type } = loader.parse(buffer);
  // Same orientation as each loader's own load(): RGBE rows run top-down, EXR bottom-up.
  return { width, height, data, format, type, flipY: extension === 'hdr' };
}
