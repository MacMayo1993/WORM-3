// Imported first in main.jsx, before anything reads the save: lays down a save
// imported or reset in Settings (staged in sessionStorage, see saveFile.js) so
// the store loads the new one, not the one the old page left behind.
import { applyPendingSave } from './saveFile.js';

applyPendingSave();
