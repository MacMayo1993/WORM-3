// Imported first in main.jsx, before anything reads the save: lays down a save
// imported or reset in Settings (staged in sessionStorage, see saveFile.js) so
// the store loads the new one, not the one the old page left behind.
//
// If it cannot be laid down (most often: the import does not fit in this
// browser's storage), the previous save is already back in place and the
// import is kept for a retry. The player is told here, once, because the reload
// lands on the menu and would otherwise look like the import silently vanished;
// Settings → About → Your save keeps saying so and offers Try again / Discard.
import { applyPendingSave, saveProblemText } from './saveFile.js';

export function showSaveProblemNotice(problem, doc = document) {
  if (!problem || doc.getElementById('worm3-save-notice')) return;
  const notice = doc.createElement('div');
  notice.id = 'worm3-save-notice';
  notice.setAttribute('role', 'alert');
  notice.style.cssText = [
    'position:fixed', 'left:50%', 'top:max(16px, env(safe-area-inset-top))', 'transform:translateX(-50%)',
    // Above the store and progression screens, like the update toast.
    'z-index:100200', 'display:flex', 'align-items:center', 'gap:8px',
    'width:max-content', 'max-width:calc(100vw - 24px)', 'box-sizing:border-box',
    'padding:10px 12px', 'border-radius:12px',
    'background:var(--night-sheet,#18251d)', 'color:var(--night-text,#fffdf2)',
    'border:1px solid #c9796b', 'box-shadow:0 8px 28px #0007',
    'font:600 13px var(--ui-font,system-ui)',
  ].join(';');
  const label = doc.createElement('span');
  label.textContent = `${saveProblemText(problem)}${problem.reason === 'unreadable' ? '' : ' Settings → About → Your save has it ready.'}`;
  label.style.cssText = 'flex:1;min-width:0;line-height:1.35';
  const dismiss = doc.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Dismiss');
  dismiss.textContent = '✕';
  dismiss.style.cssText = 'border:none;cursor:pointer;background:transparent;color:inherit;min-width:44px;min-height:48px;font:inherit;flex-shrink:0';
  dismiss.addEventListener('click', () => notice.remove());
  notice.append(label, dismiss);
  const mount = () => doc.body.appendChild(notice);
  if (doc.body) mount(); else doc.addEventListener('DOMContentLoaded', mount, { once: true });
}

const result = applyPendingSave();
if (result.status === 'failed' && result.fresh) {
  console.error('[save] a staged save could not be laid down', result);
  if (typeof document !== 'undefined') showSaveProblemNotice(result);
}
