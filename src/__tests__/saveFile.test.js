import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PENDING_SAVE_KEY, SAVE_FORMAT, applyPendingSave, discardPendingSave, exportSave, isSaveKey, parseSave, pendingSaveProblem,
  persistSave, retryPendingSave, saveFileName, saveProblemText, savePersistence, serializeSave, stageSave, writeSave
} from '../progression/saveFile.js';

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

// A Storage with a byte budget, shared (as an origin's is) with whatever else is in it.
class LimitedStorage {
  constructor(limit) { this.limit = limit; this.map = new Map(); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  removeItem(key) { this.map.delete(key); }
  setItem(key, value) {
    value = String(value);
    let used = key.length + value.length;
    for (const [k, v] of this.map) if (k !== key) used += k.length + v.length;
    if (used > this.limit) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    this.map.set(key, value);
  }
  snapshot() { return Object.fromEntries(this.map); }
}

describe('the save file', () => {
  it('holds every worm3 entry, Teach included, and nothing of the device or another site', () => {
    localStorage.setItem('worm3_player_progress_v1', '{"xp":40}');
    localStorage.setItem('worm3-teach-course-v1', '{"lesson":3}');
    localStorage.setItem('worm3_unlock_all', '1');
    localStorage.setItem('other_site', 'x');
    const save = exportSave(localStorage, new Date('2026-12-02T10:00:00Z'));
    expect(save).toMatchObject({ format: SAVE_FORMAT, version: 1, exportedAt: '2026-12-02T10:00:00.000Z' });
    expect(save.data).toEqual({ 'worm3-teach-course-v1': '{"lesson":3}', 'worm3_player_progress_v1': '{"xp":40}' });
    expect(saveFileName(new Date('2026-12-02T10:00:00Z'))).toBe('worm3-save-2026-12-02.json');
    expect(isSaveKey(PENDING_SAVE_KEY)).toBe(false);
  });

  it('reads back what it wrote and refuses anything else with a sentence', () => {
    localStorage.setItem('worm3_parity_points', '250');
    const parsed = parseSave(serializeSave(exportSave()));
    expect(parsed).toMatchObject({ ok: true, entries: 1 });
    expect(parsed.save.data).toEqual({ worm3_parity_points: '250' });
    expect(parseSave('not json').error).toMatch(/not a WORM³ save/);
    expect(parseSave('{"format":"other","data":{}}').ok).toBe(false);
    expect(parseSave(JSON.stringify({ format: SAVE_FORMAT, version: 9, data: { worm3_x: '1' } })).error).toMatch(/newer version/);
    expect(parseSave(JSON.stringify({ format: SAVE_FORMAT, version: 1, data: { other: '1', worm3_unlock_all: '1' } })).error).toMatch(/empty/);
    // Foreign keys and non-string values never come in with a save.
    const mixed = parseSave(JSON.stringify({ format: SAVE_FORMAT, version: 1, data: { worm3_a: '1', worm3_b: 2, evil: 'x' } }));
    expect(mixed.save.data).toEqual({ worm3_a: '1' });
  });

  it('replaces the game’s entries only, keeping other sites and device switches', () => {
    localStorage.setItem('worm3_old', 'gone');
    localStorage.setItem('worm3_unlock_all', '1');
    localStorage.setItem('other_site', 'kept');
    expect(writeSave({ worm3_new: 'here', other: 'never' })).toEqual({ ok: true });
    expect(localStorage.getItem('worm3_old')).toBeNull();
    expect(localStorage.getItem('worm3_new')).toBe('here');
    expect(localStorage.getItem('other')).toBeNull();
    expect(localStorage.getItem('worm3_unlock_all')).toBe('1');
    expect(localStorage.getItem('other_site')).toBe('kept');
  });

  it('never exports the demo’s parked settings, but clears them on import and reset', () => {
    // useDemoMode writes this snapshot back on the next launch: left in place it
    // would overwrite imported settings, or bring back settings a reset erased.
    localStorage.setItem('worm3_settings', '{"colorScheme":"neon"}');
    localStorage.setItem('worm3_predemo_settings', '{"colorScheme":"old"}');
    expect(exportSave().data).toEqual({ worm3_settings: '{"colorScheme":"neon"}' });
    expect(parseSave(JSON.stringify({ format: SAVE_FORMAT, version: 1, data: { worm3_predemo_settings: '{}', worm3_a: '1' } })).save.data)
      .toEqual({ worm3_a: '1' });
    writeSave({ worm3_settings: '{"colorScheme":"imported"}' });
    expect(localStorage.getItem('worm3_predemo_settings')).toBeNull();
    expect(localStorage.getItem('worm3_settings')).toBe('{"colorScheme":"imported"}');
    localStorage.setItem('worm3_predemo_settings', '{"colorScheme":"old"}');
    stageSave(null);
    applyPendingSave();
    expect(localStorage.getItem('worm3_predemo_settings')).toBeNull();
    expect(localStorage.getItem('worm3_settings')).toBeNull();
  });

  it('stages an import or a reset for the next load, where it is laid down once', () => {
    localStorage.setItem('worm3_parity_points', '10');
    expect(stageSave({ exportedAt: '2026-12-01T00:00:00Z', data: { worm3_parity_points: '999' } })).toBe(true);
    // The old page may still write before it unloads; the staged save wins.
    localStorage.setItem('worm3_parity_points', '11');
    expect(applyPendingSave()).toEqual({ status: 'applied', kind: 'import' });
    expect(localStorage.getItem('worm3_parity_points')).toBe('999');
    expect(sessionStorage.getItem(PENDING_SAVE_KEY)).toBeNull();
    expect(applyPendingSave()).toEqual({ status: 'none' });
    stageSave(null);
    expect(applyPendingSave()).toEqual({ status: 'applied', kind: 'reset' });
    expect(localStorage.getItem('worm3_parity_points')).toBeNull();
  });
});

describe('a save that does not fit', () => {
  const existing = { worm3_player_progress_v1: '{"xp":900}', worm3_parity_points: '350', worm3_predemo_settings: '{"look":"mine"}' };
  const seed = storage => { for (const [k, v] of Object.entries(existing)) storage.setItem(k, v); storage.setItem('other_app', 'x'.repeat(200)); };
  const big = { worm3_player_progress_v1: 'y'.repeat(400), worm3_parity_points: '4242' };

  it('puts the previous save back exactly when a write runs out of room', () => {
    const storage = new LimitedStorage(500);
    seed(storage);
    const before = storage.snapshot();
    expect(writeSave(big, storage)).toEqual({ ok: false, reason: 'quota', restored: true });
    expect(storage.snapshot()).toEqual(before);
  });

  it('keeps a failed import, reports it once, and never rewrites the save on later launches', () => {
    const storage = new LimitedStorage(500);
    seed(storage);
    const before = storage.snapshot();
    // Staging in sessionStorage succeeds: it has room of its own.
    expect(stageSave({ exportedAt: '2026-12-01T00:00:00Z', data: big })).toBe(true);
    expect(applyPendingSave(storage)).toEqual({ status: 'failed', fresh: true, kind: 'import', reason: 'quota', restored: true });
    expect(storage.snapshot()).toEqual(before);
    // Still there, marked, for the player; the next launch reports it without retrying.
    expect(JSON.parse(sessionStorage.getItem(PENDING_SAVE_KEY)).data).toEqual(big);
    const write = vi.spyOn(storage, 'setItem');
    expect(applyPendingSave(storage)).toMatchObject({ status: 'failed', fresh: false, reason: 'quota' });
    expect(write).not.toHaveBeenCalled();
    expect(pendingSaveProblem()).toMatchObject({ kind: 'import', reason: 'quota', restored: true, exportedAt: '2026-12-01T00:00:00Z' });
    expect(saveProblemText(pendingSaveProblem())).toMatch(/didn’t fit .* your previous save was kept\. Free up space/);
  });

  it('tries a kept import again once space is freed, or drops it on discard', () => {
    const storage = new LimitedStorage(500);
    seed(storage);
    stageSave({ data: big });
    applyPendingSave(storage);
    expect(retryPendingSave()).toBe(true);
    expect(pendingSaveProblem()).toBeNull();
    storage.removeItem('other_app');
    expect(applyPendingSave(storage)).toEqual({ status: 'applied', kind: 'import' });
    expect(storage.getItem('worm3_parity_points')).toBe('4242');
    expect(storage.getItem('worm3_predemo_settings')).toBeNull();
    expect(sessionStorage.getItem(PENDING_SAVE_KEY)).toBeNull();

    stageSave({ data: { worm3_x: 'z'.repeat(900) } });
    applyPendingSave(storage);
    discardPendingSave();
    expect(pendingSaveProblem()).toBeNull();
    expect(applyPendingSave(storage)).toEqual({ status: 'none' });
    expect(storage.getItem('worm3_parity_points')).toBe('4242');
  });

  it('says so when the rollback itself cannot be written, and drops an unreadable staged save', () => {
    const storage = new LimitedStorage(500);
    seed(storage);
    const setItem = storage.setItem.bind(storage);
    let calls = 0;
    // The import's first write lands, then storage refuses everything (another tab filled it).
    storage.setItem = (k, v) => { if (++calls > 1) throw new DOMException('full', 'QuotaExceededError'); setItem(k, v); };
    expect(writeSave({ worm3_a: '1', worm3_b: '2' }, storage)).toEqual({ ok: false, reason: 'quota', restored: false });
    expect(saveProblemText({ kind: 'import', reason: 'quota', restored: false })).toMatch(/couldn’t be put back\. Export what is left/);

    sessionStorage.setItem(PENDING_SAVE_KEY, '{not json');
    expect(applyPendingSave()).toMatchObject({ status: 'failed', fresh: true, reason: 'unreadable' });
    expect(sessionStorage.getItem(PENDING_SAVE_KEY)).toBeNull();
  });
});

describe('persistent storage', () => {
  const nav = ({ persisted = false, granted = true, permission = 'prompt' } = {}) => ({
    storage: { persisted: vi.fn(async () => persisted), persist: vi.fn(async () => granted) },
    permissions: { query: vi.fn(async () => ({ state: permission })) },
  });

  it('asks unprompted only where the browser has said it will grant without a prompt', async () => {
    const firefox = nav({ permission: 'prompt' });
    expect(await persistSave({ nav: firefox })).toBe(false);
    expect(firefox.storage.persist).not.toHaveBeenCalled();
    const chromium = nav({ permission: 'granted' });
    expect(await persistSave({ nav: chromium })).toBe(true);
    expect(chromium.storage.persist).toHaveBeenCalledOnce();
  });

  it('asks outright when the player presses the key, and reports the state', async () => {
    const browser = nav({ permission: 'prompt', granted: false });
    expect(await persistSave({ nav: browser, ask: true })).toBe(false);
    expect(browser.storage.persist).toHaveBeenCalledOnce();
    expect(await savePersistence(nav({ persisted: true }))).toBe('persisted');
    expect(await savePersistence(nav())).toBe('best-effort');
    expect(await savePersistence({})).toBe('unsupported');
    expect(await persistSave({ nav: {} })).toBe(false);
  });
});
