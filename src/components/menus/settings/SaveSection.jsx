import React, { useEffect, useRef, useState } from 'react';
import {
  discardPendingSave, exportSave, parseSave, pendingSaveProblem, persistSave, retryPendingSave, saveFileName, savePersistence,
  saveProblemText, serializeSave, stageSave, writeSave
} from '../../../progression/saveFile.js';
import '../../ui/arcadeTheme.css';
import './saveSection.css';

// Settings → About → Your save. Loaded with the About tab, not the first load.
//
// The save lives only in this browser, so this is where a player keeps a copy,
// moves it to another device, starts over, or asks the browser to keep it.
// Import and reset stage the new save and reload (saveFile.js explains why).
// A staged save that could not be laid down (no room in storage) is kept and
// reported here until the player retries or discards it.

const PERSISTENCE_TEXT = {
  persisted: 'Protected: this browser won’t clear your save to free up space.',
  'best-effort': 'This browser may clear your save to free up space, and Safari clears it after seven days without a visit unless the game is installed.',
};

const exportDate = iso => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'an unknown date' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
};

const readFile = file => (file.text ? file.text() : new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsText(file);
}));

export default function SaveSection({ reload = () => window.location.reload() }) {
  const [persistence, setPersistence] = useState(null);
  const [message, setMessage] = useState('');
  // { kind: 'import', save } or { kind: 'reset' } while a replace waits for a yes.
  const [confirming, setConfirming] = useState(null);
  // A failed import or reset kept from the last launch (saveFile.js).
  const [problem, setProblem] = useState(() => pendingSaveProblem());
  const fileRef = useRef(null);
  const confirmRef = useRef(null);

  useEffect(() => {
    let live = true;
    savePersistence().then(state => { if (live) setPersistence(state); });
    return () => { live = false; };
  }, []);
  useEffect(() => { if (confirming) confirmRef.current?.focus(); }, [confirming]);

  const download = () => {
    const blob = new Blob([serializeSave(exportSave())], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = saveFileName();
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('Save exported. Keep the file somewhere safe.');
  };

  const chooseFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let parsed;
    try { parsed = parseSave(await readFile(file)); } catch { parsed = { ok: false, error: 'That file could not be read.' }; }
    if (!parsed.ok) { setConfirming(null); setMessage(parsed.error); return; }
    setMessage('');
    setConfirming({ kind: 'import', save: parsed.save });
  };

  const replace = () => {
    const save = confirming.kind === 'import' ? confirming.save : null;
    if (stageSave(save)) { reload(); return; }
    // No room to stage it: write it now. writeSave puts the old save back if it fails.
    const result = writeSave(save?.data ?? null);
    if (result.ok) { reload(); return; }
    setConfirming(null);
    setMessage(saveProblemText({ kind: confirming.kind, ...result }));
  };

  const retry = () => { if (retryPendingSave()) reload(); else setMessage('The import could not be tried again. Import the file again.'); };
  const discard = () => { discardPendingSave(); setProblem(null); setMessage('Import discarded. Your save is unchanged.'); };

  const keep = async () => {
    const granted = await persistSave({ ask: true });
    setPersistence(await savePersistence());
    setMessage(granted ? 'Done: your save is protected.' : 'The browser said no. Exporting a copy is the sure way to keep your save.');
  };

  return (
    <section className="settings-section save-section" aria-labelledby="save-section-title">
      <h3 className="settings-section-title" id="save-section-title">Your save</h3>
      <p className="save-text">
        Your progress, Parity Points, purchases and settings are kept in this browser on this device. Export a copy to keep it safe or to
        move it to another device.
      </p>
      {PERSISTENCE_TEXT[persistence] && (
        <p className="save-text save-persistence" data-state={persistence}>
          {PERSISTENCE_TEXT[persistence]}
          {persistence === 'best-effort' && <> <button type="button" className="save-link" onClick={keep}>Ask it to keep my save</button></>}
        </p>
      )}

      {problem && !confirming && (
        <div className="save-confirm" role="alert">
          <p className="save-text">{saveProblemText(problem)}</p>
          <div className="save-keys">
            <button type="button" className="arcade-key" onClick={retry}>Try again</button>
            <button type="button" className="arcade-key" onClick={discard}>{problem.kind === 'reset' ? 'Cancel the reset' : 'Discard import'}</button>
          </div>
        </div>
      )}

      {confirming ? (
        <div className="save-confirm" role="group" aria-labelledby="save-confirm-text" ref={confirmRef} tabIndex={-1}>
          <p className="save-text" id="save-confirm-text">
            {confirming.kind === 'import'
              ? `Replace the save on this device with the one exported on ${exportDate(confirming.save.exportedAt)}? Export this device’s save first if you want to keep it.`
              : 'Erase all progress, Parity Points, purchases and settings on this device? This cannot be undone.'}
          </p>
          <div className="save-keys">
            <button type="button" className="arcade-key save-key--danger" onClick={replace}>
              {confirming.kind === 'import' ? 'Replace and reload' : 'Erase and reload'}
            </button>
            <button type="button" className="arcade-key" onClick={() => setConfirming(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="save-keys">
          <button type="button" className="arcade-key" onClick={download}>Export save</button>
          <button type="button" className="arcade-key" onClick={() => fileRef.current?.click()}>Import save</button>
          <button type="button" className="arcade-key save-key--danger" onClick={() => { setMessage(''); setConfirming({ kind: 'reset' }); }}>Reset save</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={chooseFile} aria-label="Save file to import" />
        </div>
      )}
      <p className="save-text save-message" role="status">{message}</p>
    </section>
  );
}
