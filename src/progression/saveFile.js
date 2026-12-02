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
//
// Laying a save down can fail: staging it in sessionStorage says nothing about
// room in localStorage, which other apps on the origin share. writeSave() keeps
// a copy of everything it replaces and puts it back exactly if any write
// throws, and applyPendingSave() keeps a failed import (marked, so it is not
// retried on every launch) for the player to retry or discard, and reports it.

export const SAVE_FORMAT = 'worm3-save';
export const SAVE_FORMAT_VERSION = 1;
export const PENDING_SAVE_KEY = 'worm3_pending_save';

const SAVE_KEY = /^worm3[_-]/;
// Entries that never travel with a save, in two kinds.
// The device's own: the ?unlockall test switch, the stale-chunk reload guard and
// the staging slot. An import or a reset leaves them where they are.
export const DEVICE_KEYS = new Set(['worm3_unlock_all', 'worm3_chunk_reload', PENDING_SAVE_KEY]);
// One-shot entries that would undo a replace after the reload, so a replace
// clears them. The demo parks the player's settings here, and its recovery
// effect (useDemoMode) writes them back on the next launch: left in place they
// overwrote imported settings, or brought back settings a reset had erased.
export const CLEARED_ON_REPLACE = new Set(['worm3_predemo_settings']);
export const LOCAL_ONLY_KEYS = new Set([...DEVICE_KEYS, ...CLEARED_ON_REPLACE]);

export const isSaveKey = key => typeof key === 'string' && SAVE_KEY.test(key) && !LOCAL_ONLY_KEYS.has(key);
// What a replace removes: the save, and the entries that would undo it.
const isReplacedKey = key => isSaveKey(key) || CLEARED_ON_REPLACE.has(key);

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

const isQuotaError = error => error?.name === 'QuotaExceededError' || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  || error?.code === 22 || error?.code === 1014;

/**
 * Replaces the game's entries in storage with the save's (or with nothing, for a
 * reset), clearing the entries that would undo it (CLEARED_ON_REPLACE).
 * Returns { ok: true }, or { ok: false, reason: 'quota' | 'storage', restored }
 * after putting every replaced entry back as it was; `restored` is false only
 * if that rollback itself could not be written.
 */
export function writeSave(data, storage = globalThis.localStorage) {
  let backup = [];
  try {
    backup = storageKeys(storage).filter(isReplacedKey).map(key => [key, storage.getItem(key)]);
    for (const [key] of backup) storage.removeItem(key);
    for (const [key, value] of Object.entries(data || {})) if (isSaveKey(key) && typeof value === 'string') storage.setItem(key, value);
    return { ok: true };
  } catch (error) {
    let restored = true;
    try {
      // Take out what this write managed to add, then put the old save back.
      for (const key of storageKeys(storage).filter(isReplacedKey)) storage.removeItem(key);
      for (const [key, value] of backup) storage.setItem(key, value);
    } catch {
      restored = false;
    }
    return { ok: false, reason: isQuotaError(error) ? 'quota' : 'storage', restored };
  }
}

/**
 * Stages an import (a parsed save) or a reset (null) for the next load.
 * Returns false when sessionStorage cannot hold it; the caller then writes
 * directly, which is right everywhere but the race described above.
 */
export function stageSave(save, session = globalThis.sessionStorage) {
  const pending = save ? { kind: 'import', exportedAt: save.exportedAt ?? null, data: save.data ?? {} } : { kind: 'reset', data: {} };
  try {
    session.setItem(PENDING_SAVE_KEY, JSON.stringify(pending));
    return true;
  } catch {
    return false;
  }
}

const readPending = session => {
  try {
    const raw = session?.getItem(PENDING_SAVE_KEY);
    if (raw === null || raw === undefined) return null;
    const pending = JSON.parse(raw);
    return pending && typeof pending.data === 'object' && pending.data !== null ? pending : { unreadable: true };
  } catch {
    return { unreadable: true };
  }
};

/**
 * Lays down a staged import or reset. Runs once, before the store loads.
 * Returns { status: 'none' | 'applied' | 'failed' }. A failure keeps the
 * staged save, marked `failed`, so this launch reports it (`fresh`) and later
 * launches leave it for the player (Settings → About → Your save) instead of
 * rewriting the save on every start.
 */
export function applyPendingSave(storage = globalThis.localStorage, session = globalThis.sessionStorage) {
  const pending = readPending(session);
  if (!pending) return { status: 'none' };
  if (pending.unreadable) {
    // Nothing to retry: a staged save that cannot be read is dropped, and said so.
    try { session.removeItem(PENDING_SAVE_KEY); } catch { /* storage gone */ }
    return { status: 'failed', fresh: true, kind: 'import', reason: 'unreadable', restored: true };
  }
  if (pending.failed) return { status: 'failed', fresh: false, kind: pending.kind, ...pending.failed };
  const result = writeSave(pending.data, storage);
  if (result.ok) {
    try { session.removeItem(PENDING_SAVE_KEY); } catch { /* storage gone */ }
    return { status: 'applied', kind: pending.kind };
  }
  const failed = { reason: result.reason, restored: result.restored };
  // If the mark cannot be written, the unmarked copy stays and is retried next launch.
  try { session.setItem(PENDING_SAVE_KEY, JSON.stringify({ ...pending, failed })); } catch { /* kept as staged */ }
  return { status: 'failed', fresh: true, kind: pending.kind, ...failed };
}

/** A staged save that could not be laid down, waiting for the player, or null. */
export function pendingSaveProblem(session = globalThis.sessionStorage) {
  const pending = readPending(session);
  return pending?.failed ? { kind: pending.kind, exportedAt: pending.exportedAt ?? null, ...pending.failed } : null;
}

/** Clears a failed import's mark so the next launch tries it again. */
export function retryPendingSave(session = globalThis.sessionStorage) {
  const pending = readPending(session);
  if (!pending?.failed) return false;
  const { failed: _failed, ...again } = pending;
  try { session.setItem(PENDING_SAVE_KEY, JSON.stringify(again)); return true; } catch { return false; }
}

/** Drops a failed import; the save on the device stays as it is. */
export function discardPendingSave(session = globalThis.sessionStorage) {
  try { session.removeItem(PENDING_SAVE_KEY); } catch { /* storage gone */ }
}

/** One sentence for the player about a save that could not be laid down. */
export function saveProblemText(problem) {
  if (!problem) return '';
  const what = problem.kind === 'reset' ? 'The reset could not be finished' : problem.reason === 'quota'
    ? 'The save you imported didn’t fit in this browser’s storage' : 'The save you imported couldn’t be written to this browser’s storage';
  if (problem.reason === 'unreadable') return 'The save you imported couldn’t be read back after the reload, so your save was left as it was. Import the file again.';
  return problem.restored
    ? `${what}, so your previous save was kept.${problem.reason === 'quota' ? ' Free up space for this site, then try again.' : ' Try again.'}`
    : `${what}, and part of your previous save couldn’t be put back. Export what is left before you close this tab.`;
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
