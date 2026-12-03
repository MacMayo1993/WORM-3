// src/workers/environmentWorker.js
// Fetches and decodes panoramas off the main thread (see environmentDecode.js).
// The client is useOptionalEnvironment.js; the pixels come back transferred,
// not copied.
import { decodeEnvironmentBuffer, environmentExtension } from './environmentDecode.js';

self.onmessage = async ({ data: { id, url } }) => {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
    const texData = decodeEnvironmentBuffer(await response.arrayBuffer(), environmentExtension(url));
    self.postMessage({ id, texData }, [texData.data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};
