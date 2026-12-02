import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import SaveSection from '../components/menus/settings/SaveSection.jsx';
import { PENDING_SAVE_KEY, SAVE_FORMAT } from '../progression/saveFile.js';
import { showSaveProblemNotice } from '../progression/applyPendingSave.js';

let host, root, reload;
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent === label);
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear(); sessionStorage.clear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  reload = vi.fn();
  await act(async () => root.render(<SaveSection reload={reload} />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); delete globalThis.IS_REACT_ACT_ENVIRONMENT; vi.restoreAllMocks(); });

it('exports the save as a dated JSON file', () => {
  localStorage.setItem('worm3_parity_points', '120');
  const blobs = [];
  URL.createObjectURL = vi.fn(blob => { blobs.push(blob); return 'blob:save'; });
  URL.revokeObjectURL = vi.fn();
  const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { expect(this.download).toMatch(/^worm3-save-\d{4}-\d{2}-\d{2}\.json$/); });
  act(() => button('Export save').click());
  expect(clicks).toHaveBeenCalledOnce();
  expect(blobs[0].type).toBe('application/json');
  expect(host.textContent).toContain('Save exported');
});

it('imports a save only after a yes, staging it and reloading', async () => {
  const input = host.querySelector('input[type="file"]');
  const file = new File([JSON.stringify({ format: SAVE_FORMAT, version: 1, exportedAt: '2026-11-30T12:00:00Z', data: { worm3_parity_points: '777' } })], 'save.json', { type: 'application/json' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush();
  expect(host.textContent).toMatch(/Replace the save on this device with the one exported on/);
  expect(reload).not.toHaveBeenCalled();
  act(() => button('Replace and reload').click());
  expect(JSON.parse(sessionStorage.getItem(PENDING_SAVE_KEY)).data).toEqual({ worm3_parity_points: '777' });
  expect(reload).toHaveBeenCalledOnce();
});

it('says why a file was refused and changes nothing', async () => {
  const input = host.querySelector('input[type="file"]');
  Object.defineProperty(input, 'files', { value: [new File(['hello'], 'notes.txt')], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush();
  expect(host.querySelector('[role="status"]').textContent).toMatch(/not a WORM³ save/);
  expect(sessionStorage.getItem(PENDING_SAVE_KEY)).toBeNull();
});

it('resets only after a yes, and Cancel backs out', () => {
  act(() => button('Reset save').click());
  expect(host.textContent).toMatch(/cannot be undone/);
  act(() => button('Cancel').click());
  expect(button('Reset save')).toBeTruthy();
  act(() => button('Reset save').click());
  act(() => button('Erase and reload').click());
  expect(JSON.parse(sessionStorage.getItem(PENDING_SAVE_KEY)).data).toEqual({});
  expect(reload).toHaveBeenCalledOnce();
});

it('reports an import kept after it did not fit, and offers to try again or discard it', async () => {
  const kept = { kind: 'import', exportedAt: '2026-11-30T12:00:00Z', data: { worm3_parity_points: '777' }, failed: { reason: 'quota', restored: true } };
  sessionStorage.setItem(PENDING_SAVE_KEY, JSON.stringify(kept));
  await act(async () => root.render(<SaveSection reload={reload} key="kept" />));
  expect(host.querySelector('[role="alert"]').textContent).toMatch(/didn’t fit .* previous save was kept/);
  act(() => button('Try again').click());
  expect(JSON.parse(sessionStorage.getItem(PENDING_SAVE_KEY)).failed).toBeUndefined();
  expect(reload).toHaveBeenCalledOnce();

  sessionStorage.setItem(PENDING_SAVE_KEY, JSON.stringify(kept));
  await act(async () => root.render(<SaveSection reload={reload} key="again" />));
  act(() => button('Discard import').click());
  expect(sessionStorage.getItem(PENDING_SAVE_KEY)).toBeNull();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).toContain('Your save is unchanged');
});

it('writes directly when staging has no room, and keeps the old save and stays put if that fails', async () => {
  localStorage.setItem('worm3_parity_points', '120');
  const setItem = Storage.prototype.setItem;
  // sessionStorage is full, and localStorage refuses the big import (but not the rollback).
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (this === sessionStorage || String(value).length > 100) throw new DOMException('full', 'QuotaExceededError');
    return setItem.call(this, key, value);
  });
  const input = host.querySelector('input[type="file"]');
  const file = new File([JSON.stringify({ format: SAVE_FORMAT, version: 1, exportedAt: '2026-11-30T12:00:00Z', data: { worm3_parity_points: '9'.repeat(200) } })], 'save.json');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush();
  act(() => button('Replace and reload').click());
  expect(reload).not.toHaveBeenCalled();
  expect(localStorage.getItem('worm3_parity_points')).toBe('120');
  expect(host.querySelector('[role="status"]').textContent).toMatch(/didn’t fit .* previous save was kept/);
  // A reset only removes, so it lands without staging.
  act(() => button('Reset save').click());
  act(() => button('Erase and reload').click());
  full.mockRestore();
  expect(localStorage.getItem('worm3_parity_points')).toBeNull();
  expect(reload).toHaveBeenCalledOnce();
});

it('tells the player at startup that an import did not fit', () => {
  showSaveProblemNotice({ kind: 'import', reason: 'quota', restored: true });
  const notice = document.getElementById('worm3-save-notice');
  expect(notice.getAttribute('role')).toBe('alert');
  expect(notice.textContent).toMatch(/didn’t fit .* Settings → About → Your save has it ready/);
  showSaveProblemNotice({ kind: 'import', reason: 'quota', restored: true });
  expect(document.querySelectorAll('#worm3-save-notice')).toHaveLength(1);
  notice.querySelector('button').click();
  expect(document.getElementById('worm3-save-notice')).toBeNull();
});
