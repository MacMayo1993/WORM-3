// src/workers/environmentWorker.js
// Fetches and decodes panoramas off the main thread (see environmentDecode.js).
// The client is useOptionalEnvironment.js; the pixels come back transferred,
// not copied, with a small copy for the reflections when the panorama is wide.
import { decodeEnvironmentBuffer, environmentExtension, reflectionData } from './environmentDecode.js';

self.onmessage = async ({ data: { id, url } }) => {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
    const texData = decodeEnvironmentBuffer(await response.arrayBuffer(), environmentExtension(url));
    // The small copy the reflections are built from (see REFLECTION_WIDTH).
    const reflection = reflectionData(texData);
    self.postMessage({ id, texData, reflection }, reflection ? [texData.data.buffer, reflection.data.buffer] : [texData.data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};
