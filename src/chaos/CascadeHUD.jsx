import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useGameStore } from '../hooks/useGameStore.js';
import { buyCascadeTool, TOOL_NAMES, toolPrice, wormSkin } from '../game/cascadeEconomy.js';
import { feel } from '../utils/feel.js';
import './cascade.css';

function WormIcon({ color }) {
  return <svg viewBox="0 0 32 24" width="25" height="19" aria-hidden="true">
    <path d="M3 18c6 0 3-11 9-11s2 11 9 11c4 0 6-5 7-10" fill="none" stroke="#343324" strokeWidth="7" strokeLinecap="round" />
    <path d="M3 18c6 0 3-11 9-11s2 11 9 11c4 0 6-5 7-10" fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" />
    <circle cx="28" cy="7" r="3.5" fill={color}/><circle cx="29" cy="6" r="1" />
  </svg>;
}

const descriptions = {
  amplifier: 'Earn 1 more Charge per pair you heal by hand.',
  worm: 'Repairs one pair every 8 active seconds for 3 Charge. Favors your highlighted colors.',
  bridge: 'Your next wave can cross a healthy tile into a second cluster.',
};

export default function CascadeHUD({ run, ended, finalSix }) {
  const [open, setOpen] = useState(false);
  const skinColor = useGameStore(s => wormSkin(s.cascadeBests).color);
  const reduced = useGameStore(s => s.settings?.reducedMotion);
  const afford = Object.keys(TOOL_NAMES).find(tool => {
    if (tool === 'worm' && finalSix) return false;
    const price = toolPrice(run, tool);
    return price != null && run.charge >= price;
  });
  const buy = (tool, price) => {
    const s = useGameStore.getState();
    if (!s.chaosLevel || s.disparityWinner || s.cascadeRun?.roundId !== run.roundId) return;
    const next = buyCascadeTool(s.cascadeRun, tool, price);
    if (next === s.cascadeRun) return;
    useGameStore.setState({ cascadeRun: next }); feel('parityLock');
  };
  return <div className="cascade-console">
    <div className="cascade-strip">
      <span>Score <b>{run.score}</b></span><span>Charge <b>{run.charge}</b></span>
      {afford && !ended && !open && <button className="cascade-buy" onClick={() => buy(afford, toolPrice(run, afford))}>+ {TOOL_NAMES[afford]} · {toolPrice(run, afford)}</button>}
      <button aria-expanded={open} disabled={ended} onClick={() => setOpen(!open)}>Tools {open ? '▾' : '▴'}</button>
    </div>
    {!ended && (!run.score || run.worm || run.bridge) && <div className="cascade-status">
      {!run.score && 'Tap a flipped tile to earn Charge.'}
      {run.worm && <span><WormIcon color={skinColor} /> {finalSix ? 'Resting · final six' : 'Next pulse ' + run.pulseSeconds + 's'}</span>}
      {run.bridge && <span>Bridge armed</span>}
    </div>}
    {open && !ended && <div className="cascade-tools" role="group" aria-label="Cascade tools">
      {Object.entries(TOOL_NAMES).map(([tool, name]) => {
        const price = toolPrice(run, tool);
        const held = tool === 'amplifier' ? 'Max rank' : tool === 'worm' ? 'Active' : 'Armed';
        const offer = tool === 'worm' && finalSix ? 'Resting' : price == null ? held : price + ' ⚡';
        return <button key={tool} disabled={price == null || run.charge < price || (tool === 'worm' && finalSix)}
          onClick={() => buy(tool, price)} aria-label={name + ' · ' + (price ?? held)}>
          <span><b>{name}{tool === 'amplifier' && run.amplifier > 0 ? ' ' + run.amplifier + '/2' : ''}</b>
            <small>{descriptions[tool]}</small></span><strong>{offer}</strong>
        </button>;
      })}
      <small className="cascade-keys">J selects a visible tile · Enter heals</small>
    </div>}
    <span className="cascade-reader" role="status">{run.announcement}</span>
    {!ended && createPortal(run.labels.map(label => <div className="cascade-float" aria-hidden="true" key={label.id}
      style={{ left: label.point ? 'clamp(60px, '+label.point.x+'px, calc(100% - 60px))' : '50%',
        top: label.point ? 'clamp(65px, '+label.point.y+'px, calc(100% - 90px))' : '33%' }}>
      <div key={label.at} className="cascade-value" data-reduced={reduced || undefined} data-helper={label.helper || undefined} data-record={label.record || undefined}>
        <b>{label.helper && <WormIcon color={skinColor} />}+{label.gain}</b><small>{label.helper ? 'Worm repair' : label.stickers + ' restored'}</small>
      </div>
    </div>), document.body)}
  </div>;
}
