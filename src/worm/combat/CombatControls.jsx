import React, { useEffect, useRef, useState } from 'react';
import { shallow } from 'zustand/shallow';
import { useGameStore } from '../../hooks/useGameStore.js';
import { callWormTurn } from '../wormTurnBridge.js';
import { combatBridge, COMBAT } from './portalCombat.js';
import { ELEMENTS, WAVES } from './combatDefs.js';
import SignatureButton from '../SignatureButton.jsx';
import './combat.css';

// The simulation owns a mutable bridge. Sample just the values each control
// displays so a quiet encounter does not schedule a React update every 100 ms.
function useCombatReadout(select) {
  const [, redraw] = useState(0);
  const readout = select(combatBridge.current);
  const rendered = useRef(readout);
  rendered.current = readout;
  useEffect(() => {
    const id = setInterval(() => {
      const next = select(combatBridge.current);
      if (shallow(rendered.current, next)) return;
      redraw(n => n + 1);
    }, 100);
    return () => clearInterval(id);
  }, [select]);
  return readout;
}

const ambientReadout = c => c && ({
  ambient: c.ambient, encounter: c.encounter, notice: c.noticeT > 0 ? c.notice : '',
  warning: Math.ceil(c.warning || 0), health: c.health,
});

const fireReadout = c => c && ({
  element: c.element, ammo: c.ammo, started: c.started, won: c.won, held: c.held,
  ambient: c.ambient, encounter: c.encounter, shotsFired: c.shotsFired, aimHeld: c.aimHeld,
});

function cardReadout(c) {
  if (!c) return null;
  const wave = WAVES[c.wave];
  return {
    wave: c.wave, element: c.element, elementT: Math.ceil(c.elementT), started: c.started,
    won: c.won, endReason: c.endReason, intermission: Math.ceil(c.intermission), held: c.held,
    health: c.health, kills: c.kills, score: c.score, combo: c.combo, wavesCleared: c.wavesCleared,
    shotsHit: c.shotsHit, shotsFired: c.shotsFired, bestCombo: c.bestCombo,
    remaining: Math.max(0, wave.enemies.length - c.waveSpawned) + c.enemies.length,
    charging: c.portalSpawnOpen !== false && c.intermission === 0 && c.waveSpawned < wave.enemies.length && c.enemies.length < wave.cap && c.spawnTimer <= COMBAT.warning,
  };
}

export function CombatCard({ onRetry, onHome }) {
  const c = useCombatReadout(cardReadout);
  const alive = useGameStore(s => s.wormAlive);
  if (!c) return <section className="worm-combat-card">Preparing Portal Combat…</section>;
  const element = ELEMENTS[c.element];
  const message = c.won ? c.endReason === 'waves' ? 'All three waves defeated. Arena cleared!' : 'Portal sealed. You escaped the remaining waves.'
    : !alive ? 'Run ended. Try jumping over dashers or freezing armored crawlers.'
    : !c.started ? 'Survive 3 waves, or seal the portal with your six healing charges. Steer to aim. Hold Fire; colored drops infuse shots.'
    : c.intermission > 0 ? `Wave clear! Next wave in ${c.intermission}s — ammo refill and +1 shield.`
    : c.held ? 'Combat held while you clear the tunnel or return to the surface.'
    : c.charging ? 'Portal charging — watch for the next enemy.'
    : element ? `${element.effect}. Collect colored drops to change your shots.` : 'Steer to line up the reticle. Hold Fire to shoot forward. Jump to dodge.';
  return <section className="worm-combat-card" aria-label="Portal Combat">
    <div className="worm-combat-heading"><strong>{c.won ? c.endReason === 'waves' ? 'Waves complete!' : 'Portal sealed!' : `Wave ${c.wave+1}/${WAVES.length}`}</strong><span>Shield {c.health}/{COMBAT.health} · {c.kills} defeated</span></div>
    {c.started && <div className="worm-combat-readout"><span>{c.score.toLocaleString()} pts {c.combo > 1 ? `· ×${c.combo}` : ''}</span>{alive && !c.won && <span style={{color:element?.color}}>{element ? `${element.label} · ${c.elementT}s` : `${c.remaining} remaining`}</span>}</div>}
    <p role="status">{message}</p>
    {!c.started && alive && <button onClick={() => callWormTurn('combat-start')}>Start combat</button>}
    {(c.won || !alive) && <div className="worm-combat-results"><span>{c.wavesCleared}/3 waves · {c.shotsHit}/{c.shotsFired} shots hit · best ×{c.bestCombo}</span><button onClick={onRetry}>Try again</button><button onClick={onHome}>Main menu</button></div>}
  </section>;
}
export function AmbientCombatActions() {
  const c = useCombatReadout(ambientReadout);
  const alive = useGameStore(s => s.wormAlive);
  const encounter = c?.ambient && c.encounter && alive;
  if (!encounter) return <div className="worm-ambient-controls"><SignatureButton />{alive && c?.notice && <div className="worm-ambient-notice" role="status">{c.notice}</div>}</div>;
  return <div className="worm-ambient-controls">
    <div className="worm-ambient-actions"><SignatureButton compact /><CombatFireButton /></div>
    <div className="worm-ambient-notice" role="status">{c.warning > 0 ? `Portal stirring · ${c.warning}s` : 'Steer to aim · hold Fire'} · {c.health}/3 shields</div>
  </div>;
}
export function CombatFireButton() {
  const c = useCombatReadout(fireReadout);
  const active = useGameStore(s => s.wormAlive && !s.wormPaused && s.wormPhase === 'crawling');
  const stop = () => callWormTurn('fire-stop');
  useEffect(() => { window.addEventListener('blur',stop); return () => { stop(); window.removeEventListener('blur',stop); }; }, []);
  const start = e => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); callWormTurn('fire-start'); };
  const element = ELEMENTS[c?.element];
  return <button className="worm-combat-fire worm-hud-key worm-control" aria-label={`Fire parity shot, ${c?.ammo ?? 0} of 3 ready`}
    style={{'--control-accent':element?.color}}
    disabled={!active || !c?.started || c.won || c.held || (c.ambient && !c.encounter)}
    onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
    onClick={e => { if (e.detail === 0) callWormTurn('fire'); }}>
    <span key={c?.shotsFired ?? 0} className={c?.shotsFired > 0 ? 'worm-shot-confirm' : ''}>✦ {c?.aimHeld ? 'Turning' : c?.ammo === 0 ? 'Charging' : 'Fire'} <small>Hold / F</small></span><span className="worm-combat-ammo" aria-hidden="true">{[0,1,2].map(i => <i key={i} className={i < (c?.ammo ?? 0) ? 'ready' : ''} />)}</span>
  </button>;
}
