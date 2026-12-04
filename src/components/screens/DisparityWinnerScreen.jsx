import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore } from '../../hooks/useGameStore.js';
import { bettingPalette, getFaceFromGridId } from '../../utils/disparityBetting.js';
import { wormSkin } from '../../game/cascadeEconomy.js';
import { predictionLabel } from '../../game/chaosExperience.js';
import { XpRunSummary } from '../../progression/ProgressWidgets.jsx';
import { Z, UI_FONT, HEADING_FONT, MONO_FONT } from '../../utils/uiTheme.js';
import '../../chaos/chaos.css';
import { ChaosGlyph } from '../../chaos/ChaosArt.jsx';
import { arcadeModeVars } from '../../utils/arcadeTheme.js';
import DemoDialog from './DemoDialog.jsx';

const sourceName = source => source === 'conway' ? 'Surface surge' : source === 'chain' ? 'Chain spread' : 'Chaos';
export default function DisparityWinnerScreen({ onDismiss, primaryLabel = 'Play Again', onSecondary, secondaryLabel, onConfigure, demoNavigation = false }) {
  const { winner, deaths, result, run, record, settings, cascade, best, skin } = useGameStore(useShallow(s => ({
    winner: s.disparityWinner, cascade: s.cascadeRun, skin: s.cascadeRun ? wormSkin(s.cascadeBests).name : null, best: s.cascadeBests[s.cascadeRun?.setup], deaths: s.disparityDeaths, result: s.lastBetResult,
    run: s.chaosExperience, record: s.chaosRecord, settings: s.settings,
  })));
  const paletteSettings = run?.paletteSettings || settings;
  const { faces: faceInfo } = bettingPalette(paletteSettings);
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 500); return () => clearTimeout(t); }, []);
  const pair = winner?.pair || (winner?.gridId ? [winner.gridId] : []);
  const elapsed = run?.endedAt != null ? Math.max(0, Math.round((run.endedAt - run.startedAt) / 1000)) : null;
  const events = run?.events || [];
  const predictedFaces = run?.prediction?.type === 'PAIR'
    ? { RO: [1, 4], GB: [2, 5], WY: [3, 6] }[run.prediction.pick] || []
    : ['FIRST_OUT', 'SURVIVOR'].includes(run?.prediction?.type) ? [run.prediction.pick] : [];
  const lastBackedEvent = [...events].reverse().find(e => e.tiles.some(id => predictedFaces.includes(getFaceFromGridId(id))));
  const outcome = result?.push ? `${result.wager} PP returned`
    : result?.won ? `Prediction won · +${result.net ?? result.payout - result.wager} PP`
    : result ? `Prediction missed · −${result.wager} PP` : 'Round complete';
  return <DemoDialog onClose={demoNavigation ? onDismiss : ready ? onSecondary : undefined} className="chaos-ui chaos-results" data-demo={demoNavigation || undefined} style={{ zIndex: Z.FULLSCREEN, fontFamily: UI_FONT, ...arcadeModeVars('chaos'), '--chaos-accent': arcadeModeVars('chaos')['--arcade-accent'] }} aria-labelledby="chaos-result-title">
    <div className="chaos-result-sheet">
      {demoNavigation && <nav className="chaos-demo-next" aria-label="Demo navigation">
        <span>Chaos complete</span>
        <button type="button" className="chaos-button chaos-button-primary" onClick={onDismiss}>Next: Random →</button>
      </nav>}
      <header className="chaos-result-hero">
        <ChaosGlyph kind="trophy" />
        <div className="chaos-kicker">Chaos</div>
        <h1 id="chaos-result-title" style={{ fontFamily: HEADING_FONT }}>Last pair standing</h1>
        
        <div className="chaos-winners">
          {pair.map((id, i) => <React.Fragment key={id}>
            {i > 0 && <span className="chaos-winner-link" aria-hidden="true">↔</span>}
            <div className="chaos-winner-tile" style={{ background: faceInfo[getFaceFromGridId(id)]?.hex || '#ddd' }}>
              <small>{faceInfo[getFaceFromGridId(id)]?.name}</small>
              <strong style={{ fontFamily: MONO_FONT }}>{id}</strong>
            </div>
          </React.Fragment>)}
        </div>
      </header>
      <div className="chaos-result-body">
        {cascade && <section aria-label="Cascade results">
          <div className="chaos-result-grid">
            <div><strong>{cascade.score}</strong><small>Cascade score</small></div>
            <div><strong>{cascade.biggest}</strong><small>Largest manual wave · pairs</small></div>
            <div><strong>{best?.score ?? cascade.score}</strong><small>Best on this setup</small></div>
          </div>
          <p>Manual +{cascade.manualScore} · Pulse Worm +{cascade.helperScore} · Best wave on this setup {best?.biggest ?? cascade.biggest}</p>
          <p>Pulse Worm color · {skin}{skin === 'Leaf' ? ' · Restore six distinct stickers in a round to earn Amber.' : skin === 'Amber' ? ' · Restore twelve to earn Aurora.' : ' · Twelve-sticker feat earned.'}</p>
          <p>Purchased · Amplifier ×{cascade.amplifier} · Pulse Worm ×{Number(cascade.worm)} · Bridge Pulse ×{cascade.bridgesBought}</p>
        </section>}
        <div className="chaos-result-call" data-won={result?.won}>
          <ChaosGlyph kind={result?.won ? 'trophy' : 'storm'} />
          <div>
            <strong>{outcome}</strong>
            {run?.prediction && <p>Your call: {predictionLabel(run.prediction, paletteSettings)}.</p>}
            {!result && <p>{deaths.length} tiles eliminated.</p>}

          </div>
        </div>
        <div className="chaos-result-grid">
          <div><ChaosGlyph kind="SPEED" /><strong>{elapsed == null ? '—' : `${elapsed}s`}</strong><small>Time</small></div>
          <div><ChaosGlyph /><strong>{run?.peakBurst || 0}</strong><small>Biggest burst</small></div>
          <div><ChaosGlyph kind="heal" /><strong>+{run?.healPoints || 0}</strong><small>Healing PP</small></div>
        </div>
        {!!run?.medals?.length && <><div className="chaos-kicker">This round’s feats</div>
          <div className="chaos-medals">{run.medals.map(medal => <span key={medal}><ChaosGlyph kind="trophy" />{medal}</span>)}</div></>}
        <details className="chaos-timeline"><summary>Round details</summary>
          {result && <p>{result.description}</p>}
            {lastBackedEvent && <p>Latest elimination in your color group: {sourceName(lastBackedEvent.source).toLowerCase()} at {Math.max(0, Math.round((lastBackedEvent.at - run.startedAt) / 1000))}s, with {lastBackedEvent.alive} tiles left on the cube.</p>}
          <XpRunSummary mode="chaos" />
        </details>
        <details className="chaos-timeline">
          <summary tabIndex={0}>Timeline · {events.length} bursts</summary>
          <ol>{events.map((event, i) => <li key={`${event.at}-${i}`}>
            <time>{Math.max(0, Math.round((event.at - run.startedAt) / 1000))}s</time>
            <div>{sourceName(event.source)} · {event.tiles.length} eliminated · {event.alive} left
              <small>{event.tiles.join(' · ')}</small></div>
          </li>)}</ol>
        </details>
        <details className="chaos-timeline">
          <summary tabIndex={0}>Eliminated tiles · {deaths.length}</summary>
          <ol>{[...deaths].reverse().map(entry => <li key={entry.gridId}>
            <time>#{entry.rank}</time><div style={{ fontFamily: MONO_FONT }}>{entry.gridId}
              {entry.endGridId && entry.endGridId !== entry.gridId && <small>Final position: {entry.endGridId}</small>}</div>
          </li>)}</ol>
          <p className="chaos-note">Elimination order: earliest first.</p>
        </details>
        <p className="chaos-note">Your record: {record.rounds} rounds · {record.correct}/{record.predictions} correct predictions · best streak {record.bestStreak}.</p>
        {!demoNavigation && <div className="chaos-actions">
          <button disabled={!ready} onClick={onDismiss}>{primaryLabel}</button>
          {onConfigure && <button disabled={!ready} onClick={onConfigure}>Change setup</button>}
          {onSecondary && <button disabled={!ready} onClick={onSecondary}>{secondaryLabel || "Main menu"}</button>}
        </div>}
      </div>
    </div>
  </DemoDialog>;
}
