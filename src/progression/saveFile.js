// The player's save as one file: export, import, reset and persistent storage.
//
// A save is every localStorage entry the game owns: progress, wallet, purchases,
// settings, Story stars, Teach's course, the mode gate. They all start with
// `worm3_` (Teach's with `worm3-`), so the save is that prefix, less a few
// entries that belong to this device or this moment rather than to the player.
//
// Import and reset never write the live keys directly. The store writes its
// slices back to storage on every change, synchronously, so a timer firing
// between an import and the reload could put the old wallet back over the new
// one. Instead the new save is staged in sessionStorage (PENDING_SAVE_KEY) and
// the page reloads; applyPendingSave() runs from the first import in main.jsx,
// before the store reads storage, and lays it down then.

export const SAVE_FORMAT = 'worm3-save';
export const SAVE_FORMAT_VERSION = 1;
export const PENDING_SAVE_KEY = 'worm3_pending_save';

const SAVE_KEY = /^worm3[_-]/;
// Device-only or one-shot entries: the ?unlockall test switch, the stale-chunk
// reload guard, the settings parked during the demo, and the staging slot.
export const LOCAL_ONLY_KEYS = new Set(['worm3_unlock_all', 'worm3_chunk_reload', 'worm3_predemo_settings', PENDING_SAVE_KEY]);

export const isSaveKey = key => typeof key === 'string' && SAVE_KEY.test(key) && !LOCAL_ONLY_KEYS.has(key);

const storageKeys = storage => {
  const keys = [];
  for (let i = 0; i < storage.length; i++) keys.push(storage.key(i));
  return keys;
};

/** The save as a plain object, ready for JSON. */
export function exportSave(storage = globalThis.localStorage, now = new Date()) {
  const data = {};
  for (const key of storageKeys(storage).filter(isSaveKey).sort()) data[key] = storage.getItem(key);
  return { format: SAVE_FORMAT, version: SAVE_FORMAT_VERSION, exportedAt: now.toISOString(), data };
}

export const serializeSave = save => JSON.stringify(save, null, 2);

export const saveFileName = (now = new Date()) => `worm3-save-${now.toISOString().slice(0, 10)}.json`;

/**
 * Reads a save file's text. Returns { ok: true, save, entries } or
 * { ok: false, error } with a sentence for the player.
 */
export function parseSave(text) {
  let save;
  try { save = JSON.parse(text); } catch { return { ok: false, error: 'That file is not a WORM³ save.' }; }
  if (!save || save.format !== SAVE_FORMAT || typeof save.data !== 'object' || save.data === null || Array.isArray(save.data)) {
    return { ok: false, error: 'That file is not a WORM³ save.' };
  }
  if (!Number.isInteger(save.version) || save.version > SAVE_FORMAT_VERSION) {
    return { ok: false, error: 'That save comes from a newer version of WORM³. Update the game, then import it.' };
  }
  const data = {};
  for (const [key, value] of Object.entries(save.data)) if (isSaveKey(key) && typeof value === 'string') data[key] = value;
  const entries = Object.keys(data).length;
  if (!entries) return { ok: false, error: 'That save is empty.' };
  return { ok: true, save: { ...save, data }, entries };
}

/** Replaces the game's entries in storage with the save's (or with nothing, for a reset). */
export function writeSave(data, storage = globalThis.localStorage) {
  for (const key of storageKeys(storage)) if (isSaveKey(key)) storage.removeItem(key);
  for (const [key, value] of Object.entries(data || {})) if (isSaveKey(key) && typeof value === 'string') storage.setItem(key, value);
}

/**
 * Stages an import (a parsed save's data) or a reset (null) for the next load.
 * Returns false when sessionStorage is unavailable; the caller then writes
 * directly, which is right everywhere but the race described above.
 */
export function stageSave(data, session = globalThis.sessionStorage) {
  try {
    session.setItem(PENDING_SAVE_KEY, JSON.stringify({ data: data ?? {} }));
    return true;
  } catch {
    return false;
  }
}

/** Lays down a staged import or reset. Runs once, before the store loads. */
export function applyPendingSave(storage = globalThis.localStorage, session = globalThis.sessionStorage) {
  let pending;
  try {
    pending = session?.getItem(PENDING_SAVE_KEY);
    if (pending === null || pending === undefined) return false;
    session.removeItem(PENDING_SAVE_KEY);
    writeSave(JSON.parse(pending).data, storage);
    return true;
  } catch {
    return false;
  }
}

// ── Persistent storage ───────────────────────────────────────────────────────
// Browsers may clear a site's storage under pressure, and Safari clears it after
// seven days without a visit unless the game is installed. A persisted origin
// is exempt from the first, and in browsers that honour it, the second.

/** 'persisted', 'best-effort', or 'unsupported'. */
export async function savePersistence(nav = globalThis.navigator) {
  try {
    if (!nav?.storage?.persisted) return 'unsupported';
    return (await nav.storage.persisted()) ? 'persisted' : 'best-effort';
  } catch {
    return 'unsupported';
  }
}

/**
 * Asks for persistent storage. Unasked (ask: false) it only calls where the
 * browser has said it will grant without a prompt (the permissions API reads
 * 'granted'), because Firefox answers persist() with a permission prompt and
 * one should never appear unprompted. The Settings key passes ask: true.
 */
export async function persistSave({ nav = globalThis.navigator, ask = false } = {}) {
  try {
    const storage = nav?.storage;
    if (!storage?.persist) return false;
    if (await storage.persisted?.()) return true;
    if (!ask) {
      const status = await nav.permissions?.query?.({ name: 'persistent-storage' });
      if (status?.state !== 'granted') return false;
    }
    return !!(await storage.persist());
  } catch {
    return false;
  }
}
