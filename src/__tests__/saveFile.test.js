import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PENDING_SAVE_KEY, SAVE_FORMAT, applyPendingSave, exportSave, isSaveKey, parseSave, persistSave, savePersistence,
  saveFileName, serializeSave, stageSave, writeSave
} from '../progression/saveFile.js';

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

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
    writeSave({ worm3_new: 'here', other: 'never' });
    expect(localStorage.getItem('worm3_old')).toBeNull();
    expect(localStorage.getItem('worm3_new')).toBe('here');
    expect(localStorage.getItem('other')).toBeNull();
    expect(localStorage.getItem('worm3_unlock_all')).toBe('1');
    expect(localStorage.getItem('other_site')).toBe('kept');
  });

  it('stages an import or a reset for the next load, where it is laid down once', () => {
    localStorage.setItem('worm3_parity_points', '10');
    expect(stageSave({ worm3_parity_points: '999' })).toBe(true);
    // The old page may still write before it unloads; the staged save wins.
    localStorage.setItem('worm3_parity_points', '11');
    expect(applyPendingSave()).toBe(true);
    expect(localStorage.getItem('worm3_parity_points')).toBe('999');
    expect(sessionStorage.getItem(PENDING_SAVE_KEY)).toBeNull();
    expect(applyPendingSave()).toBe(false);
    stageSave(null);
    applyPendingSave();
    expect(localStorage.getItem('worm3_parity_points')).toBeNull();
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
