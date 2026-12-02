import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import SaveSection from '../components/menus/settings/SaveSection.jsx';
import { PENDING_SAVE_KEY, SAVE_FORMAT } from '../progression/saveFile.js';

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
