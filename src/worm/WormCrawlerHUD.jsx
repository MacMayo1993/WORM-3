import ActionLegend from '../components/ui/ActionCue.jsx';
import { TILE_GROWTH_HELP } from './healerWorm/tileUnits.js';
import { ORB_SHOWER_DURATION } from './healerWorm/orbSpawning.js';
import { getViewPowerDef, VIEW_POWER_DURATION } from './healerWorm/viewPowerups.js';
import { EXPLODE_DURATION } from './wormExpansion.js';
import { ScreenHeading } from '../components/ui/ModeArtwork.jsx';
import { storyLevel, storyChapterId, storyChapterIndex, STORY_CHAPTER_SIZE } from './story/levels.js';
import VictoryCubeStage from './story/VictoryCubeStage.jsx';
import { StoryObjectiveCard, StoryStartButton, StoryResult } from './story/StoryCards.jsx';
import { AmbientCombatActions, CombatCard, CombatFireButton } from './combat/CombatControls.jsx';
import { combatBridge } from './combat/portalCombat.js';
import WormDemoLessonCard from '../components/screens/WormDemoLessonCard.jsx';
import { wormDemoLesson } from '../game/wormDemoLessons.js';
import './wormHudLayout.css';
import RotationCountdownHUD from './RotationCountdownHUD.jsx';
import CaptureVisual from '../components/capture/CaptureVisual.jsx';
import WormCountdownOverlay from './WormCountdownOverlay.jsx';
import TunnelNeedsCard from './TunnelNeedsCard.jsx';
import { traversalCue } from './healerWorm/tunnelReadout.js';
import SignatureButton from './SignatureButton.jsx';
import { SIGNATURES } from './healerWorm/signatures.js';
import JumpRescueCue from './JumpRescueCue.jsx';
import { XpRunSummary } from '../progression/ProgressWidgets.jsx';
import WormMissionCard, { WormReplayLabel } from './WormMissionCard.jsx';
import { elementalFeedback, fusionFeedback } from './healerWorm/elementalFeedback.js';
import { guideMode } from './healerWorm/guideTargets.js';
import { ghostTwinOn } from './healerWorm/antipodalGhost.js';
// src/worm/WormCrawlerHUD.jsx
// Mobile-first "Antipodal HUD" for WORM Chase-Cam Mode.
// Three-zone layout: Glance Strip (top, info-only) · Game Scene · Thumb Tray (bottom, all controls).
// Neutral instruments keep face colours on the cube and inventory samples.

import React, { useMemo, useState, useLayoutEffect, useEffect, useCallback, useRef } from 'react';
import { useGameStore } from '../hooks/useGameStore.js';
import { inspectionSuspended } from '../3d/inspectionBridge.js';
import { useShallow } from 'zustand/react/shallow';
import { resolveColors } from '../utils/colorSchemes.js';
import { FACE_COLORS } from '../utils/constants.js';
import OrbInventoryHUD from './OrbInventoryHUD.jsx';
import ParityWallet from '../components/overlays/ParityWallet.jsx';
import { callWormTurn } from './wormTurnBridge.js';
import { wormBuffs } from './wormBuffs.js';
import { comboMilestone, ORB_COMBO_WINDOW } from './healerWorm/orbCombo.js';
import { getSpecialDef } from './healerWorm/specialDefs.js';
import { getElementalDef } from './healerWorm/elementalDefs.js';
import { getFusion, fusionRecipeLabel, ORDERED_FUSIONS } from './healerWorm/elementalFusion.js';
import { IGNITIONS } from './healerWorm/fusionIgnition.js';
import FusionSigilIcon from './FusionSigilIcon.jsx';
import { wormClock } from './wormClock.js';
import { COACH_STEPS, coachStepFor, coachText } from './controlsCoach.js';
import { feel, resumeFeel } from '../utils/feel.js';
import { BOOST_COOLDOWN, WORM_SPEED_OPTIONS } from './healerWorm/constants.js';
import { isMobile, prefersReducedMotion } from '../utils/device.js';
import DeathScreen from './DeathScreens.jsx';
import NewBestTag from './NewBestTag.jsx';
import FreePlayProgress from './FreePlayProgress.jsx';
import SkillCallout from './SkillCallout.jsx';
import ChallengeToast from './ChallengeToast.jsx';
import { useCountUp } from './useCountUp.js';
import { useRunBestsBeaten, useNewBestChime } from './runBests.js';
import WormCameraZoomControl from './WormCameraZoomControl.jsx';
import WormCameraModeControl from './WormCameraModeControl.jsx';
import { hasStationaryWormCamera, hasSteadyWormCamera } from './wormCameraMode.js';
import {
    overlayScrimStyle, overlayCardStyle, OVERLAY_CARD_CLASS, StatTiles,
    SETTING_ROW_STYLE, SETTING_LABEL_STYLE, togglePillStyle, segmentStyle,
    primaryBtnStyle, SECONDARY_BTN_STYLE, LIST_BTN_STYLE, ACTION_ROW_STYLE,
} from './wormOverlayUI.jsx';
import ModeArtwork from '../components/ui/ModeArtwork.jsx';
import { arcadeModeVars } from '../utils/arcadeTheme.js';
import { normalizeTunnelRoute } from '../utils/trefoilRoute.js';
import { useDialogBehavior } from '../components/ui/Panel.jsx';
import { UI_FONT, DISPLAY_FONT, HEADING_FONT, UI_MOSS_LIGHT, UI_GOLD, NIGHT_SHEET, NIGHT_TEXT_MUTED, GAME_HUD, GAME_HUD_VARS, Z,
    ARCADE_INK, ARCADE_INK_STRONG, ARCADE_MUTED, ARCADE_LINE_SOFT } from '../utils/uiTheme.js';

// The standard scheme, straight from constants.js — this was a verbatim
// copy of FACE_COLORS and would have silently disagreed if that ever moved.
const FACE_FALLBACKS = FACE_COLORS;

// ─── Style constants ─────────────────────────────────────────────────────────
//
// The HUD sits on top of a live 3D scene that can be any colour — grass, lava,
// a white cube face — so it takes the shared NIGHT family (warm dark glass,
// cream type) rather than the light paper sheets used by modals. White panels
// were readable over the cube but disappeared over bright biomes and read as
// stickers pasted on the game rather than part of it.

const FONT = UI_FONT;
const SHADOW = `0 4px 0 ${GAME_HUD.border}, 0 8px 18px rgba(38,55,45,0.14)`;
const BORDER = GAME_HUD.border;
const HUD_SURFACE = GAME_HUD.surface;
const HUD_SURFACE_SOFT = GAME_HUD.raised;
const HUD_BLUR = 'blur(14px) saturate(1.05)';
const TEXT = GAME_HUD.text;
const TEXT_MUTED = GAME_HUD.muted;
const HUD_ACCENT = GAME_HUD.accent;

// Paper token, still used by the pause card / overlays that own the screen.
const PANEL_BORDER = 'rgba(15, 23, 42, 0.12)';

const ROOT_STYLE = {
    ...GAME_HUD_VARS,
    position: 'fixed', inset: 0,
    pointerEvents: 'none', zIndex: Z.PANEL,
    fontFamily: FONT,
    color: TEXT,
};

// ─── Injected stylesheet ─────────────────────────────────────────────────────
// Press feedback has to come from CSS `:active`: the controls fire on
// pointerdown, so a React state round-trip would light up a frame after the
// worm has already turned. Colours come in as custom properties so the same
// rules serve whatever face palette is active.

const WORM_HUD_STYLE_ID = 'worm3-hud-style';

const ensureHudStyle = () => {
    if (typeof document === 'undefined' || document.getElementById(WORM_HUD_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = WORM_HUD_STYLE_ID;
    style.textContent = `
        /* Sizes live here rather than inline so the short-viewport rules below can
           actually win — a landscape phone has ~390px of height to spend and the
           portrait ramp eats half of it. */
        /* Compact corner keys leave the lower scene visible while keeping
           comfortable touch targets. */
        .worm-steer {
            --steer: clamp(56px, 17vw, 76px);
            width: var(--steer);
            height: clamp(76px, 12vh, 100px);
        }
        .worm-action { --action: clamp(50px, 13.5vw, 60px); height: var(--action); }
        .worm-jump { min-width: clamp(96px, 26vw, 132px); font-size: clamp(15px, 4vw, 18px); }
        .worm-boost { width: var(--action); }
        /* Landscape: height is the scarce axis, so the keys size off it instead —
           and the steering keys shrink hardest, since a landscape grip has the
           whole side of the screen to reach into. */
        @media (max-height: 520px) {
            /* Landscape keys retain a 56px minimum width. */
            .worm-steer { --steer: clamp(56px, 17vh, 76px); height: clamp(64px, 19vh, 80px); }
            .worm-action { --action: clamp(44px, 13vh, 54px); }
            .worm-jump { min-width: clamp(88px, 20vw, 124px); font-size: 15px; }
        }
        .worm-hud-key {
            -webkit-tap-highlight-color: transparent;
            touch-action: manipulation;
            cursor: pointer;
            user-select: none;
            font-family: ${UI_FONT};
            /* Release eases back over 130ms; the press itself is cut to 40ms below.
               A key that takes as long to go down as it does to come up feels like
               a slider, not a switch. */
            transition: transform 130ms cubic-bezier(0.2, 0.8, 0.3, 1),
                        background 140ms ease, box-shadow 130ms ease, border-color 140ms ease;
        }
        .worm-hud-key:active { transform: scale(0.93); transition-duration: 40ms; }

        /* ── Tray keys travel instead of shrinking ─────────────────────────────
           A scale reads as the key getting smaller; a real key goes DOWN onto its
           base. Each tray key sits on a hard offset shadow — its side wall — and
           on press it drops onto it, the wall collapsing to almost nothing while
           the inner shading flips from a lit top edge to a shadowed one. That is
           the whole trick: the light says raised, then it says sunk. */
        .worm-steer-key, .worm-action {
            box-shadow: 0 4px 0 ${GAME_HUD.ink}, 0 8px 18px rgba(38,55,45,0.16), inset 0 2px 0 #fff;
        }
        .worm-steer-key:active, .worm-action:active {
            transform: translateY(3px);
            box-shadow: 0 1px 0 ${GAME_HUD.ink}, inset 0 2px 4px rgba(38,55,45,0.18);
        }
        /* The key's own surface has to live here, not inline: an inline background
           outranks any :active rule, which is exactly how the press state silently
           did nothing the first time round. */
        /* The key's surface lives here for the same reason: an inline background
           outranks :active, which is how the press state silently did nothing the
           first time round. */
        /* No width/height here: .worm-steer (same element) owns the size, and a
           100% would resolve against the shrink-to-fit wrapper and collapse it. */
        .worm-steer-key {
            border-radius: 16px;
            flex-direction: column;
            gap: 10px;
            /* A quiet neutral face matches the action pair. */
            background: ${GAME_HUD.surface};
            backdrop-filter: ${HUD_BLUR};
            -webkit-backdrop-filter: ${HUD_BLUR};
            border: 2px solid ${GAME_HUD.ink};
            color: ${GAME_HUD.text};
            display: flex; align-items: center; justify-content: center;
            padding: 0;
        }
        /* Sunk: the lighting inverts. The top edge falls into shadow instead of
           catching the light, which is what a key face looks like below its own
           bezel — without it the pressed key is a flat coloured slab. */
        .worm-steer-key:active {
            background:
                linear-gradient(180deg,
                    rgba(38, 55, 45, 0.16) 0%,
                    rgba(38, 55, 45, 0.04) 35%,
                    rgba(255, 253, 242, 0.05) 100%),
                var(--key-press, #efe9d6);
            border-color: var(--key-edge, ${GAME_HUD.ink});
        }
        /* The glyph rides the cap down with it and dims a touch, the way ink on a
           key face falls into its own shadow when the key bottoms out. */
        .worm-steer-key:active .worm-key-face { opacity: 0.82; }
        .worm-jump-ready {
            outline: 1px solid ${HUD_ACCENT}; outline-offset: 3px;
        }
        @keyframes wormJumpReady {
            0%, 100% { box-shadow: 0 6px 22px rgba(10,14,8,0.45), 0 0 0 0 var(--jump-glow, rgba(255,255,255,0.4)); }
            50%      { box-shadow: 0 6px 22px rgba(10,14,8,0.45), 0 0 24px 5px var(--jump-glow, rgba(255,255,255,0.4)); }
        }
        @media (prefers-reduced-motion: reduce) {
            .worm-hud-key { transition: none; }
            .worm-hud-key:active { transform: none; }
            .worm-jump-ready { animation: none; }
        }
    `;
    document.head.appendChild(style);
};

// ─── Icons ───────────────────────────────────────────────────────────────────
// Drawn, not typed. Arrow glyphs and ⚡/⏸ emoji pick up a different weight,
// colour and baseline on every platform — the same reason the special orbs
// already ship as paths.

// size may be any CSS length (the d-pad passes a clamp()), so it goes through
// style rather than the width/height attributes.
const Chevron = ({ dir = 'up', size = 22 }) => {
    const rotation = { up: 0, right: 90, down: 180, left: 270 }[dir] ?? 0;
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"
            style={{ display: 'block', width: size, height: size, transform: `rotate(${rotation}deg)` }}>
            <polygon points="12,6.5 19,17 5,17" fill="currentColor" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        </svg>
    );
};

const BoltIcon = ({ size = 24 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ display: 'block' }}>
        <path d="M13.2 2 4.6 13.4a.7.7 0 0 0 .56 1.12H9.4l-1 7.02a.5.5 0 0 0 .9.36l8.5-11.4a.7.7 0 0 0-.56-1.12h-4.3l1-6.98A.5.5 0 0 0 13.2 2Z" fill="currentColor" />
    </svg>
);

const PauseIcon = ({ size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ display: 'block' }}>
        <rect x="6" y="4" width="4.4" height="16" rx="1.6" fill="currentColor" />
        <rect x="13.6" y="4" width="4.4" height="16" rx="1.6" fill="currentColor" />
    </svg>
);

const JumpIcon = ({ size = 20 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ display: 'block' }}>
        <path d="M12 2.4 4.9 10.6a1 1 0 0 0 .76 1.65H9.1v3.9a1 1 0 0 0 1 1h3.8a1 1 0 0 0 1-1v-3.9h3.44a1 1 0 0 0 .76-1.65Z" fill="currentColor" />
        <rect x="4.6" y="19.2" width="14.8" height="2.6" rx="1.3" fill="currentColor" opacity="0.6" />
    </svg>
);

// ─── Zone 1: Status bar ──────────────────────────────────────────────────────
// Pickups, the rotation countdown and pause share one compact row.
// NOTE: placement, padding and gap come from the .worm-hud-bar rule, not from
// here, so the short- and wide-viewport media queries can compact/centre them.
const HUD_BAR_STYLE = {
    borderRadius: 16,
    background: HUD_SURFACE,
    backdropFilter: HUD_BLUR,
    WebkitBackdropFilter: HUD_BLUR,
    border: `1px solid ${BORDER}`,
    boxShadow: SHADOW,
    display: 'flex',
    overflow: 'hidden',
    pointerEvents: 'none',
};

const HUD_ROW_STYLE = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
};

// ─── Zone 3: Thumb Tray ──────────────────────────────────────────────────────

// Thumb tray: steering in the two bottom corners, actions in the middle between
// them. A phone is held at its corners, so that is where the key you press every
// few seconds belongs — the old four-key d-pad sat entirely under the right thumb
// and spent half its area on up and down, which relative steering never needed
// (up is a no-op and down is a 180 into your own neck).
//
// Bottom offset clears the Pixel's gesture bar: the safe-area inset plus a margin,
// so the keys sit above the swipe strip rather than fighting it for the same pixels.
const THUMB_TRAY_STYLE = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 10,
    pointerEvents: 'none',
};

// The action pair rides a little above the steering keys' bottom edge: dropping
// Jump to the same line put it where the hand rests, and it was getting palmed.
const ACTION_CLUSTER_STYLE = {
    position: 'relative',
    // Takes the space between the two steering keys and centres inside it, so the
    // pair stays on the screen's midline whatever the steering keys measure.
    flex: '1 1 auto',
    display: 'flex',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: 6,
    pointerEvents: 'auto',
    minWidth: 0,
};

const STEER_CLUSTER_STYLE = {
    pointerEvents: 'auto',
    flexShrink: 0,
};

const BOOST_FILL_STYLE = {
    position: 'absolute',
    left: 0, bottom: 0, width: '100%',
    pointerEvents: 'none',
};

// Steering keys. `turnLeft`/`turnRight` rather than `left`/`right`: the tray has
// two buttons and no way to name a compass point, so it asks the sim for a quarter
// turn from the current heading — which is what relative steering already did, and
// what keeps oriented mode steerable from a two-key tray (see wormSim's
// relativeTurn). The worm's own colour rides the glyph, tying the key to the thing
// it drives, the way the old pad's centre hub did.
const STEER_KEYS = [
    ['left', 'turnLeft', 'Turn left'],
    ['right', 'turnRight', 'Turn right'],
];

/** One steering key. Both corners are the same key mirrored. */
function SteerKey({ side, wormAlive, wormColor: _wormColor, vars, rescue = false }) {
    const [dir, intent, label] = STEER_KEYS.find(([d]) => d === side);
    return (
        <div style={STEER_CLUSTER_STYLE}>
            <button
                onPointerDown={() => {
                    if (!wormAlive) return;
                    // The click and the tick are the other half of the key: the turn
                    // itself lands on the next tile commit, so without them the press
                    // has no acknowledgement at the moment the thumb makes it. Routed
                    // through feel() so both the SFX and haptics settings gate it.
                    feel('uiKey');
                    callWormTurn(intent);
                }}
                onClick={e => { if (e.detail === 0 && wormAlive) { feel('uiKey'); callWormTurn(intent); } }}
                disabled={!wormAlive}
                className={`worm-hud-key worm-control worm-steer worm-steer-key${rescue ? ' worm-jump-rescue' : ''}`}
                style={vars}
                aria-label={label}
            >
                <span className="worm-key-face" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                <Chevron dir={dir} size={'clamp(30px, 8vw, 38px)'} />
                {/* The worm's own colour on the key, the way the old pad's dead
                    centre hub carried it — it ties the control to the thing it drives.
                    Directly under the glyph, not pinned to the foot of the bar: the
                    bar is a third of the screen tall and the two would read as
                    unrelated marks at opposite ends of it. */}
                <span style={{
                    width: 18, height: 3, borderRadius: 2,
                    background: HUD_ACCENT,
                    opacity: wormAlive ? 0.85 : 0.3,
                    boxShadow: 'none',
                    pointerEvents: 'none',
                }} />
                </span>
            </button>
        </div>
    );
}

// ─── Pause Menu ──────────────────────────────────────────────────────────────

// Pause lives in the status bar, not the thumb tray: it is a rare, deliberate
// action and it was the odd third button sitting between the movement keys.
const PAUSE_BTN_STYLE = {
    width: 48,
    height: 48,
    // Keep the full touch target inside its row.
    marginBlock: 0,
    borderRadius: 14,
    background: HUD_SURFACE_SOFT,
    border: `2px solid ${GAME_HUD.border}`,
    boxShadow: `0 3px 0 ${GAME_HUD.border}`,
    color: TEXT,
    padding: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    pointerEvents: 'auto',
};


// ─── Portal hint, Examine, Countdown ─────────────────────────────────────────

// ─── Active buff strip (rocket / magnet) ─────────────────────────────────────
// The context stack owns placement for active buffs and brief pickup notices.

// Elemental chip: the active wash reads as a mini enamel medal (the same badge the
// pickup wears) with a radial countdown ring, rather than a flat pill — it is a
// scene-wide transformation, so it gets the richer treatment. Ring geometry: r=9
// in a 22×22 box, so the circumference the rAF loop animates is 2π·9.
const ELEM_RING_R = 9;
const ELEM_RING_CIRC = 2 * Math.PI * ELEM_RING_R;

// Spawn/expiry notice — sits just under the buff strip, above the play area and
// clear of the thumb tray and the mobile safe-area insets.
const SPECIAL_NOTICE_STYLE = {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '5px 12px',
    borderRadius: 12,
    background: HUD_SURFACE,
    border: `2px solid ${GAME_HUD.border}`,
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 1.0,
    boxShadow: SHADOW,
    pointerEvents: 'none',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
};

const EXAMINE_MINIMIZED_OUTER_STYLE = {
    position: 'absolute', inset: 0,
    pointerEvents: 'none',
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingTop: 60,
    zIndex: 10,
};

const EXAMINE_BAR_STYLE = {
    pointerEvents: 'auto',
    display: 'flex', alignItems: 'center', gap: 10,
    background: 'rgba(255,255,255,0.92)',
    border: '1px solid rgba(220,38,38,0.35)',
    borderRadius: 999,
    padding: '8px 16px',
    boxShadow: '0 4px 18px rgba(0,0,0,0.18)',
};

const EXAMINE_DOT_STYLE = {
    width: 10, height: 10, borderRadius: '50%',
    background: '#ef4444',
    boxShadow: '0 0 6px 2px rgba(239,68,68,0.6)',
    flexShrink: 0,
};

const EXAMINE_LABEL_STYLE = { fontSize: 12, fontWeight: 800, letterSpacing: 0.7, color: '#991b1b' };

const EXAMINE_RESTORE_BTN_STYLE = {
    fontSize: 11, fontWeight: 700, color: '#1e293b',
    background: 'rgba(255,255,255,0.85)',
    border: `1px solid ${PANEL_BORDER}`,
    borderRadius: 8,
    padding: '4px 10px',
    cursor: 'pointer',
    touchAction: 'manipulation',
    WebkitTapHighlightColor: 'transparent',
};

// ─── Winner screen styles ────────────────────────────────────────────────────

// A full-screen celebration beat that must clear the HUD and mobile controls
// beneath it — the CELEBRATION band, not the HUD-notification band it used to sit in.
const WINNER_SCREEN_STYLE = { zIndex: Z.CELEBRATION, pointerEvents: 'auto', fontFamily: FONT };
const WINNER_CARD_STYLE = { alignItems: 'center', textAlign: 'center' };

const WINNER_TITLE_STYLE = {
    fontFamily: DISPLAY_FONT,
    fontSize: 'clamp(30px, 8vw, 54px)', fontWeight: 400, letterSpacing: '0.01em', textTransform: 'uppercase',
    color: ARCADE_INK,
    userSelect: 'none', marginBottom: 6, lineHeight: 1.02, textAlign: 'center',
};

const WINNER_SUB_STYLE = {
    color: ARCADE_MUTED, font: `800 11px/1.3 ${HEADING_FONT}`, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 22, textAlign: 'center',
};

const WINNER_STATS_STYLE = {
    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(70px, 1fr))', gap: 8, width: '100%', marginBottom: 18,
};

const WINNER_STAT_BOX_STYLE = {
    borderRadius: 14, border: `2px solid ${ARCADE_LINE_SOFT}`,
    background: '#f7f2e3',
    padding: '10px 12px', textAlign: 'center',
};

const WINNER_STAT_LABEL_STYLE = {
    font: `800 10px/1.3 ${HEADING_FONT}`, letterSpacing: '0.07em', textTransform: 'uppercase', color: ARCADE_MUTED, marginBottom: 3,
};

const WINNER_STAT_VALUE_STYLE = { font: `800 20px/1.1 ${HEADING_FONT}`, color: ARCADE_INK, fontVariantNumeric: 'tabular-nums' };

const WINNER_PP_STYLE = {
    fontFamily: DISPLAY_FONT,
    fontSize: 'clamp(24px, 6vw, 36px)', color: ARCADE_INK_STRONG, textTransform: 'uppercase',
    marginBottom: 4, textAlign: 'center',
};

const WINNER_PP_NOTE_STYLE = {
    fontSize: 12, color: ARCADE_MUTED, marginBottom: 20, textAlign: 'center',
};

const WINNER_BTN_ROW_STYLE = { display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'safe center', width: '100%', marginTop: 8 };

const WINNER_PLAY_AGAIN_STYLE = { ...primaryBtnStyle(), minWidth: 140 };
const WINNER_NEW_GAME_STYLE = { ...SECONDARY_BTN_STYLE, minWidth: 120 };

const PODIUM_WRAP_STYLE = {
    display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 22, position: 'relative', maxWidth: '100%',
};

const PODIUM_WORM_ROW_STYLE = {
    display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 4,
    marginBottom: 6, flexWrap: 'nowrap', maxWidth: '100%', overflow: 'hidden',
};

const PODIUM_BASE_STYLE = {
    width: 'min(90vw, 320px)', maxWidth: '100%', height: 44, borderRadius: '0 0 12px 12px',
    background: 'linear-gradient(180deg, #ffd700 0%, #b8860b 60%, #8B6914 100%)',
    boxShadow: '0 8px 32px rgba(255,215,0,0.35), inset 0 1px 0 rgba(255,255,255,0.4)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
};

const PODIUM_LABEL_STYLE = {
    fontFamily: DISPLAY_FONT,
    fontSize: 18, fontWeight: 900, color: '#3d2000', letterSpacing: 2,
    textShadow: '0 1px 0 rgba(255,255,255,0.3)',
};

// ─── WinnerScreen ────────────────────────────────────────────────────────────

const MAX_WORM_DISPLAY = 28;

function WinnerScreen({ wormLengthTiles, wormBodyTiles, wormSessionOrbs, parityPoints, wormTimeAlive, wormHealedCount, wormColor, formatTime, onRetry, onNewGame }) {
    const bestCombo = useGameStore(s => s.wormRunBestCombo ?? 0);
    const beaten = useRunBestsBeaten();
    useNewBestChime(beaten, 900);
    const ppEarned = wormBodyTiles * 10;
    // The whole board healed is the run's finale: a fanfare and a payout that climbs.
    const [still] = useState(() => !!useGameStore.getState().settings?.reducedMotion || prefersReducedMotion());
    const shownPP = useCountUp(ppEarned, still);
    useEffect(() => {
        const timer = setTimeout(() => feel('storyComplete'), 150);
        return () => clearTimeout(timer);
    }, []);
    const displayCount = Math.min(wormBodyTiles, MAX_WORM_DISPLAY);
    const overflow = wormBodyTiles > MAX_WORM_DISPLAY ? wormBodyTiles - MAX_WORM_DISPLAY : 0;

    const segments = useMemo(() => {
        if (displayCount === 0) return [];
        return Array.from({ length: displayCount }, (_, i) => {
            const t = i / Math.max(1, displayCount - 1);
            const alpha = 0.35 + 0.65 * (1 - t * 0.5);
            return { size: i === 0 ? 28 : 20 - t * 6, alpha };
        });
    }, [displayCount]);

    return (
        <div style={WINNER_SCREEN_STYLE} className="worm-story-result story-completion worm-freeplay-completion">
          <VictoryCubeStage />
          <div className={`run-result ${OVERLAY_CARD_CLASS} worm-story-result-sheet story-completion-card`} style={WINNER_CARD_STYLE}>
            <ModeArtwork mode="success" className="screen-results-art" />
            <div style={WINNER_TITLE_STYLE}>Cube healed!</div>
            <div style={WINNER_SUB_STYLE}>All tunnels healed</div>
            <div style={PODIUM_WRAP_STYLE}>
                <div style={PODIUM_WORM_ROW_STYLE}>
                    {segments.map((seg, i) => (
                        <div key={i} style={{
                            width: seg.size, height: seg.size, borderRadius: '50%',
                            background: wormColor, opacity: seg.alpha, flexShrink: 0,
                            boxShadow: i === 0 ? `0 0 10px 2px ${wormColor}88` : 'none',
                            border: i === 0 ? `2px solid ${ARCADE_INK_STRONG}` : `1px solid ${ARCADE_INK_STRONG}55`,
                        }} />
                    ))}
                    {overflow > 0 && (
                        <div style={{ fontSize: 13, fontWeight: 800, color: ARCADE_MUTED, flexShrink: 0, marginLeft: 4 }}>+{overflow}</div>
                    )}
                    {wormBodyTiles === 0 && (
                        <div style={{ fontSize: 13, color: ARCADE_MUTED }}>No orbs yet</div>
                    )}
                </div>
                <div style={PODIUM_BASE_STYLE}>
                    <span style={PODIUM_LABEL_STYLE}>Final length: {wormLengthTiles} tiles</span>
                </div>
            </div>
            <div style={WINNER_PP_STYLE} aria-label={`${ppEarned} Parity Points earned`}>+{shownPP} Parity Points</div>
            <div style={WINNER_PP_NOTE_STYLE}>{wormBodyTiles} {wormBodyTiles === 1 ? 'orb' : 'orbs'} × 5 PP × 2 win bonus</div>
            <div style={WINNER_STATS_STYLE}>
                {[
                    ['Time', formatTime(wormTimeAlive), 'time'],
                    ['Collected', wormSessionOrbs, 'orbs'],
                    ['Healed', wormHealedCount, 'heals'],
                    ...(bestCombo >= 2 ? [['Best orb chain', `×${bestCombo}`, 'chain']] : []),
                    ['Total PP', parityPoints, null],
                ].map(([label, value, metric]) => (
                    <div key={label} style={{ ...WINNER_STAT_BOX_STYLE, position: 'relative' }}>
                        {metric && beaten.includes(metric) && <NewBestTag />}
                        <div style={WINNER_STAT_LABEL_STYLE}>{label}</div>
                        <div style={WINNER_STAT_VALUE_STYLE}>{value}</div>
                    </div>
                ))}
            </div>
            <WormMissionCard summary />
            <XpRunSummary mode="worm" />
            <div style={WINNER_BTN_ROW_STYLE}>
                <button onClick={onRetry} style={WINNER_PLAY_AGAIN_STYLE}><WormReplayLabel /></button>
                <button onClick={onNewGame} style={WINNER_NEW_GAME_STYLE}>New game</button>
            </div>
          </div>
        </div>
    );
}

// ─── Orb pickup flash ────────────────────────────────────────────────────────
// Collecting an orb had no on-screen confirmation for any character except the Glow
// Worm (which gets a 3D bloom at the orb) — the feedback was audio, haptics, a small
// camera nudge and the body growing. This adds a brief tint of the orb's colour at
// the screen edges.
//
// Deliberately a vignette rather than a full wash: it never sits over the cube, and
// Its stronger color stays at the edges so the route remains readable, even
// during magnet pickups. prefers-reduced-motion softens it further.

const ORB_FLASH_MS = 480;

function OrbPickupFlash() {
    const flash = useGameStore(s => s.wormOrbFlash);
    const [shown, setShown] = useState(null);
    const timer = useRef(null);

    useEffect(() => {
        if (!flash?.color) return;
        setShown(flash);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setShown(null), Math.max(ORB_FLASH_MS, 520) + 60);
        return () => clearTimeout(timer.current);
    }, [flash]);

    if (!shown) return null;

    // Escalates with the pickup combo, mirroring the rising pitch of the pickup sound.
    const peak = Math.min(0.28 + Math.min(shown.combo ?? 0, 6) * 0.03, 0.46);

    return (
        <>
            <style>{`
                @keyframes wormOrbFlash {
                    0%   { opacity: 0; }
                    14%  { opacity: calc(var(--orb-flash-peak) * var(--orb-flash-scale, 1)); }
                    100% { opacity: 0; }
                }
                .worm-orb-flash {
                    animation: wormOrbFlash var(--orb-flash-dur, ${ORB_FLASH_MS}ms) ease-out forwards;
                }
                @media (prefers-reduced-motion: reduce) {
                    .worm-orb-flash { --orb-flash-scale: 0.45; --orb-flash-dur: 520ms; }
                }
            `}</style>
            <div
                key={shown.seq}
                className="worm-orb-flash"
                style={{
                    position: 'fixed', inset: 0,
                    pointerEvents: 'none',
                    opacity: 0,
                    background: `radial-gradient(ellipse at center, transparent 38%, ${shown.color} 100%)`,
                    '--orb-flash-peak': peak,
                }}
            />
        </>
    );
}

// ─── Orb chain ───────────────────────────────────────────────────────────────
// Quick pickups chain (orbCombo.js). From the second orb the chain shows as ×N with
// a ring that drains as its window closes, and ×3, ×5 and ×8 call out. The chip
// pops on the pickup's own store write (wormOrbFlash); the drain and the hide are
// one rAF loop writing the DOM from the wormBuffs bridge, so it freezes with the
// sim and costs no React render per frame.
const COMBO_RING_R = 19;
const COMBO_RING_CIRC = 2 * Math.PI * COMBO_RING_R;

export function ComboMeter() {
    const flash = useGameStore(s => s.wormOrbFlash);
    const rootRef = useRef(null);
    const countRef = useRef(null);
    const ringRef = useRef(null);
    const labelRef = useRef(null);
    useEffect(() => {
        const el = rootRef.current;
        if (!el) return undefined;
        const chain = (flash?.combo ?? 0) + 1;
        if (!flash?.color || chain < 2 || wormBuffs.orbComboLeft <= 0) { el.hidden = true; return undefined; }
        const milestone = comboMilestone(chain);
        countRef.current.textContent = `×${chain}`;
        labelRef.current.textContent = milestone ?? '';
        el.dataset.milestone = milestone ? 'true' : 'false';
        el.style.setProperty('--combo-color', flash.color);
        el.hidden = false;
        // Restart the pop: drop the class, force a style flush, put it back.
        el.classList.remove('is-popping');
        void el.offsetWidth;
        el.classList.add('is-popping');
        let raf = 0;
        const paint = () => {
            const left = wormBuffs.orbComboLeft;
            ringRef.current.style.strokeDashoffset = `${COMBO_RING_CIRC * (1 - Math.max(0, Math.min(1, left / ORB_COMBO_WINDOW)))}`;
            if (left <= 0) { el.hidden = true; return; }
            raf = requestAnimationFrame(paint);
        };
        paint();
        return () => cancelAnimationFrame(raf);
    }, [flash]);
    return (
        <div ref={rootRef} className="worm-combo" hidden aria-hidden="true">
            <svg className="worm-combo-ring" viewBox="0 0 44 44" width="44" height="44">
                <circle cx="22" cy="22" r={COMBO_RING_R} fill="none" strokeWidth="4" className="worm-combo-track" />
                <circle ref={ringRef} cx="22" cy="22" r={COMBO_RING_R} fill="none" strokeWidth="4" strokeLinecap="round"
                    className="worm-combo-fill" strokeDasharray={COMBO_RING_CIRC} transform="rotate(-90 22 22)" />
            </svg>
            <strong ref={countRef} className="worm-combo-count" />
            <span ref={labelRef} className="worm-combo-label" />
        </div>
    );
}

// ─── Special icons ───────────────────────────────────────────────────────────
// The same silhouettes the 3D orbs use, drawn from the shared definitions. Emoji
// were the first cut and are wrong for a HUD: they render differently on every
// platform, can't take the item's colour, and carry no accessible name.

function SpecialIcon({ type, size = 14 }) {
    const def = getSpecialDef(type);
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ display: 'block', flexShrink: 0 }}>
            <path d={def.iconPath} fill="currentColor" />
            {def.iconAccent && <path d={def.iconAccent} fill={def.accent} />}
        </svg>
    );
}

// ─── Active buff strip ───────────────────────────────────────────────────────
// Mount/unmount is driven by store transitions; the countdown itself is read from
// the wormBuffs bridge, which the crawler tick mirrors from the authoritative sim
// clocks. One rAF loop writes the fill width and seconds text straight to the DOM,
// so an active buff costs zero React renders per frame — and because the bridge only
// advances when the sim does, the readout freezes during a pause or a tunnel transit
// instead of draining against a wall clock.

function BuffStrip({ detailed = false, onInspect }) {
    const showerActive = useGameStore(s => s.wormOrbShowerActive ?? false);
    const showerSeconds = useRef(null);
    const showerFill = useRef(null);
    useEffect(() => {
        if (!showerActive) return;
        let raf;
        const paint = () => {
            if (showerSeconds.current) showerSeconds.current.textContent = `${Math.max(0, wormBuffs.orbShowerT).toFixed(1)}s`;
            if (showerFill.current) showerFill.current.style.width = `${100 * wormBuffs.orbShowerT / ORB_SHOWER_DURATION}%`;
            raf = requestAnimationFrame(paint);
        };
        paint();
        return () => cancelAnimationFrame(raf);
    }, [showerActive, detailed]);
    const explodeActive = useGameStore(s => s.wormExplodeActive ?? false);
    const viewPower = useGameStore(s => s.wormViewPower);
    const viewDef = getViewPowerDef(viewPower);
    const viewSeconds = useRef(null);
    const viewFill = useRef(null);
    useEffect(() => {
        if (!viewPower) return;
        let raf;
        const paint = () => {
            if (viewSeconds.current) viewSeconds.current.textContent = `${Math.ceil(wormBuffs.viewPowerT)}s`;
            if (viewFill.current) viewFill.current.style.width = `${100 * wormBuffs.viewPowerT / VIEW_POWER_DURATION}%`;
            raf = requestAnimationFrame(paint);
        };
        paint();
        return () => cancelAnimationFrame(raf);
    }, [viewPower, detailed]);
    const explodeSeconds = useRef(null);
    const explodeFill = useRef(null);
    const rocketActive = useGameStore(s => s.wormRocketActive ?? false);
    const magnetActive = useGameStore(s => s.wormMagnetActive ?? false);
    const magnetSeq = useGameStore(s => s.wormMagnetSeq ?? 0);
    const elementalTheme = useGameStore(s => s.wormElementalTheme ?? null);
    const elementalPartner = useGameStore(s => s.wormElementalPartner ?? null);
    const fusion = elementalTheme ? getFusion(elementalPartner, elementalTheme) : null;
    const specials = useGameStore(s => s.wormSpecials);
    const preview = (specials ?? []).map(orb => getFusion(elementalTheme, orb.type)).find(Boolean);
    const fillRef = useRef(null);
    const secondsRef = useRef(null);
    const elemFillRef = useRef(null);
    const elemSecondsRef = useRef(null);
    const feedbackRef = useRef(null);
    const momentumRef = useRef(null);

    useEffect(() => {
        if (!magnetActive) return;
        let raf = 0;
        const paint = () => {
            const { magnetT, magnetMaxT } = wormBuffs;
            const pct = magnetMaxT > 0 ? Math.max(0, Math.min(1, magnetT / magnetMaxT)) * 100 : 0;
            if (fillRef.current) fillRef.current.style.width = `${pct}%`;
            if (secondsRef.current) secondsRef.current.textContent = `${Math.max(0, magnetT).toFixed(1)}s`;
            raf = requestAnimationFrame(paint);
        };
        paint();
        return () => cancelAnimationFrame(raf);
        // magnetSeq re-runs the loop on a refresh so the fill rescales to the new max.
    }, [magnetActive, magnetSeq]);

    // Same rAF-to-DOM pattern as the magnet fill, reading the elemental clock the
    // sim mirrors onto the wormBuffs bridge so it freezes with the simulation. The
    // elemental readout is a radial countdown ring (see the medal below): drive its
    // stroke-dashoffset from full circumference (empty) down to 0 (full) so it
    // drains as the wash expires.
    useEffect(() => {
        if (!elementalTheme) return;
        let raf = 0;
        const paint = () => {
            const { elementalT, elementalMaxT } = wormBuffs;
            const frac = elementalMaxT > 0 ? Math.max(0, Math.min(1, elementalT / elementalMaxT)) : 0;
            if (elemFillRef.current) elemFillRef.current.style.strokeDashoffset = `${ELEM_RING_CIRC * (1 - frac)}`;
            if (elemSecondsRef.current) elemSecondsRef.current.textContent = `${Math.max(0, elementalT).toFixed(0)}s`;
            // A pair with no rule of its own reads as its water half, if it has one, so
            // the momentum readout survives a fusion.
            const lead = elementalPartner === 'water' ? 'water' : elementalTheme;
            const feedback = fusion ? fusionFeedback(fusion, wormBuffs) : elementalFeedback(lead, wormBuffs);
            if (feedbackRef.current && feedbackRef.current.textContent !== feedback.text) feedbackRef.current.textContent = feedback.text;
            if (momentumRef.current) momentumRef.current.style.transform = `scaleX(${feedback.fraction})`;
            raf = requestAnimationFrame(paint);
        };
        paint();
        return () => cancelAnimationFrame(raf);
    }, [elementalTheme, elementalPartner, fusion, detailed]);

    useEffect(() => {
        if (!explodeActive) return;
        let raf;
        const paint = () => {
            if (explodeSeconds.current) explodeSeconds.current.textContent = `${Math.max(0, wormBuffs.explodeT).toFixed(1)}s`;
            if (explodeFill.current) explodeFill.current.style.width = `${100 * Math.max(0, wormBuffs.explodeT) / EXPLODE_DURATION}%`;
            raf = requestAnimationFrame(paint);
        };
        paint();
        return () => cancelAnimationFrame(raf);
    }, [explodeActive]);
    if (!showerActive && !viewDef && !rocketActive && !magnetActive && !elementalTheme && !explodeActive) return null;

    const rocketDef = getSpecialDef('rocket');
    const magnetDef = getSpecialDef('magnet');
    const elemDef = elementalTheme ? getElementalDef(elementalTheme) : null;
    const partnerDef = fusion ? getElementalDef(elementalPartner) : null;
    // A fused pair shows its fusion's name and both elements' icons.
    const elemLabel = fusion ? fusion.label : elemDef?.label;
    const elemDescription = fusion ? fusion.description : elemDef?.description;
    const hasWater = elementalTheme === 'water' || (fusion && elementalPartner === 'water');

    return <div className={`worm-buffs${detailed ? ' worm-buffs-detailed' : ''}`} aria-label="Active powers">
        {viewDef && <div className="worm-buff-item">
            <button type="button" className="worm-hud-chip worm-buff-chip" onClick={onInspect} disabled={detailed}
                style={{ '--power-color': viewDef.color }} aria-label={`${viewDef.label} active`} aria-haspopup={detailed ? undefined : 'dialog'}>
                <span ref={viewFill} className="worm-buff-meter" aria-hidden="true" style={{ width: '100%' }} />
                <SpecialIcon type={viewPower} /><span className="worm-buff-name">{viewDef.label}</span>
                <span ref={viewSeconds} aria-hidden="true" />
            </button>
            {detailed && <p>{viewDef.description}</p>}
        </div>}
        {showerActive && <div className="worm-buff-item">
            <button type="button" className="worm-hud-chip worm-buff-chip" onClick={onInspect} disabled={detailed}
                style={{ '--power-color': getSpecialDef('orb-shower').color }} aria-label="Orb Shower active" aria-haspopup={detailed ? undefined : 'dialog'}>
                <span ref={showerFill} className="worm-buff-meter" aria-hidden="true" style={{ width: '100%' }} />
                <SpecialIcon type="orb-shower" /><span className="worm-buff-name">Orb Shower</span>
                <span ref={showerSeconds} aria-hidden="true" />
            </button>
            {detailed && <p>{getSpecialDef('orb-shower').description}</p>}
        </div>}
        {explodeActive && <div className="worm-buff-item">
            <button type="button" className="worm-hud-chip worm-buff-chip" onClick={onInspect} disabled={detailed}
                style={{ '--power-color': getSpecialDef('explode').color }} aria-label="Explode active" aria-haspopup={detailed ? undefined : 'dialog'}>
                <span ref={explodeFill} className="worm-buff-meter" aria-hidden="true" style={{ width: '100%' }} />
                <SpecialIcon type="explode" /><span>Explode</span><span ref={explodeSeconds} aria-hidden="true" />
            </button>
            {detailed && <p>{getSpecialDef('explode').description}</p>}
        </div>}
        {rocketActive && <div className="worm-buff-item">
            <button type="button" className="worm-hud-chip worm-buff-chip" onClick={onInspect} disabled={detailed}
                style={{ '--power-color': rocketDef.color }} aria-label="Rocket active" aria-haspopup={detailed ? undefined : 'dialog'}>
                <SpecialIcon type="rocket" /><span>Rocket</span>
            </button>
            {detailed && <p>{rocketDef.description}</p>}
        </div>}
        {magnetActive && <div className="worm-buff-item">
            <button type="button" className="worm-hud-chip worm-buff-chip" onClick={onInspect} disabled={detailed}
                style={{ '--power-color': magnetDef.color }} aria-label="Magnet active" aria-haspopup={detailed ? undefined : 'dialog'}>
                <span ref={fillRef} className="worm-buff-meter" aria-hidden="true" style={{ width: '100%' }} />
                <SpecialIcon type="magnet" /><span className="worm-buff-name">Magnet</span>
                <span ref={secondsRef} aria-hidden="true" />
            </button>
            {detailed && <p>{magnetDef.description}</p>}
        </div>}
        {elemDef && <div className={`worm-buff-item${fusion ? ' is-fusion' : ''}`}
            style={fusion ? { '--fusion-base': partnerDef.color, '--fusion-catalyst': elemDef.color } : undefined}>
            <button type="button" className="worm-hud-chip worm-buff-chip" onClick={onInspect} disabled={detailed}
                style={{ '--power-color': elemDef.color }}
                title={fusion ? fusionRecipeLabel(fusion) : elemDef.label}
                aria-label={fusion ? `${fusionRecipeLabel(fusion)} active` : `${elemDef.label} element active`}
                aria-haspopup={detailed ? undefined : 'dialog'}>
                {partnerDef && <span className="worm-element-medal worm-element-partner" aria-hidden="true" style={{ '--power-color': partnerDef.color }}>
                    <SpecialIcon type={elementalPartner} size={12} />
                </span>}
                {partnerDef && <span aria-hidden="true">+</span>}
                <span className="worm-element-medal" aria-hidden="true">
                    <svg width="24" height="24" viewBox="0 0 22 22">
                        <circle cx="11" cy="11" r={ELEM_RING_R} fill="none" stroke="#26372d22" strokeWidth="2" />
                        <circle ref={elemFillRef} cx="11" cy="11" r={ELEM_RING_R} fill="none" stroke={elemDef.color} strokeWidth="2.4"
                            strokeLinecap="round" strokeDasharray={ELEM_RING_CIRC} strokeDashoffset={0} transform="rotate(-90 11 11)" />
                    </svg>
                    <SpecialIcon type={elementalTheme} size={12} />
                </span>
                <span className="worm-buff-name">{fusion && <small className="worm-fusion-label">Fusion active</small>}{elemLabel}</span>
                <span ref={elemSecondsRef} aria-hidden="true" />
                {hasWater && <span className="worm-buff-meter worm-momentum-meter" ref={momentumRef} aria-hidden="true" />}
            </button>
            {detailed && <div className="worm-power-detail">{fusion && <strong>{fusionRecipeLabel(fusion)} · Both elements active</strong>}<p>{elemDescription}</p>{fusion && IGNITIONS[fusion.id] && <p>{IGNITIONS[fusion.id].text}</p>}<p ref={feedbackRef} /></div>}
            {preview && detailed && <p className="worm-fusion-preview">Next pickup — {fusionRecipeLabel(preview)}. {preview.description}</p>}
        </div>}
    </div>;
}

// Kept in Pause so recipe discovery does not expand the live checklist.
const RECIPES = Object.values(ORDERED_FUSIONS);
const foundRecipe = (milestones, id) => !!milestones?.[`first:fusion:${id}`];

export function FusionGuide() {
    // Every recipe stays readable (the guide teaches the rules); the ones this
    // player has made carry a mark, and the summary counts them.
    const milestones = useGameStore(s => s.playerProgress.milestones);
    const found = RECIPES.filter(recipe => foundRecipe(milestones, recipe.id)).length;
    return <details className="worm-fusion-guide">
        <summary>Elemental recipes · {found}/{RECIPES.length} found · pickup order matters</summary>
        <p>Collect a second element before the timer ends. Both last 10 seconds from that pickup. Collecting the older element reverses the recipe; repeating the newest only refreshes it.</p>
        <ul>{RECIPES.map(recipe => <li key={recipe.id} data-found={foundRecipe(milestones, recipe.id) || undefined}>
            <strong><FusionSigilIcon recipe={recipe.id} size={18} className="worm-fusion-guide-sigil" /> {fusionRecipeLabel(recipe)}
                {foundRecipe(milestones, recipe.id) && <em className="worm-fusion-found"> ✓ found</em>}</strong>
            <span>{recipe.description}</span>
        </li>)}</ul>
    </details>;
}

// ─── New recipe ──────────────────────────────────────────────────────────────
// The first time a player makes a recipe (discoverWormFusion): its sigil, name and
// rule, and how many of the set they have found. The notice is taken out of the
// store as it shows, so a tunnel ride or a remount never replays it.
const DISCOVERY_MS = 3600;

export function FusionDiscoveryNotice() {
    const discovery = useGameStore(s => s.wormFusionDiscovery);
    const milestones = useGameStore(s => s.playerProgress.milestones);
    const [shown, setShown] = useState(null);
    useEffect(() => {
        if (!discovery) return undefined;
        setShown(discovery);
        useGameStore.setState({ wormFusionDiscovery: null });
        return undefined;
    }, [discovery]);
    useEffect(() => {
        if (!shown) return undefined;
        const timer = setTimeout(() => setShown(null), DISCOVERY_MS);
        return () => clearTimeout(timer);
    }, [shown]);
    const recipe = shown && RECIPES.find(item => item.id === shown.id);
    if (!recipe) return null;
    const found = RECIPES.filter(item => foundRecipe(milestones, item.id)).length;
    return (
        <div key={shown.seq} className="worm-fusion-discovery" role="status" aria-live="polite">
            <FusionSigilIcon recipe={recipe.id} size={30} className="worm-fusion-discovery-sigil" />
            <div>
                <small>New recipe · {found}/{RECIPES.length}</small>
                <strong>{fusionRecipeLabel(recipe)}</strong>
                <span>{recipe.rule ?? recipe.description}</span>
            </div>
        </div>
    );
}

// ─── Special spawn / expiry notice ───────────────────────────────────────────
// A special can appear on a face the camera is not pointed at. This is the cue that
// something is out there worth turning for — and, when it lapses, that it is gone.

const NOTICE_MS = 2200;

function SpecialNotice({ suppressed = false }) {
    const notice = useGameStore(s => s.wormSpecialNotice);
    const [shown, setShown] = useState(null);
    const timer = useRef(null);

    useEffect(() => {
        if (!notice) { setShown(null); return; }
        setShown(notice);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setShown(null), NOTICE_MS);
        return () => clearTimeout(timer.current);
    }, [notice]);

    if (!shown || suppressed) return null;
    const def = getSpecialDef(shown.type);
    const expired = shown.kind === 'expire';

    return (
        <div
            key={shown.seq}
            className="worm-special-notice"
            style={{
                ...SPECIAL_NOTICE_STYLE,
                color: expired ? GAME_HUD.muted : def.color,
                border: `2px solid ${expired ? GAME_HUD.border : def.color}`,
                opacity: expired ? 0.75 : 1,
            }}
            role="status"
            aria-live="polite"
        >
            <SpecialIcon type={shown.type} size={13} />
            <span>{expired ? `${def.label} GONE` : `${def.label} NEARBY`}</span>
        </div>
    );
}

// The speaker's name never breaks: the notice style lets long words wrap
// anywhere, which split MOBI into MO/BI on a phone.
const MOBI_TAG_STYLE = { whiteSpace: 'nowrap', flexShrink: 0 };

// Mobi speaks up the first time something new happens in play (the Rumbler's
// first crest, Rumbler.jsx): one short line, then gone. It never blocks the run.
const MOBI_LINE_MS = 4200;

function MobiLineNotice() {
    const line = useGameStore(s => s.wormMobiLine);
    const [shown, setShown] = useState(null);
    useEffect(() => {
        if (!line) { setShown(null); return undefined; }
        setShown(line);
        const timer = setTimeout(() => setShown(null), MOBI_LINE_MS);
        return () => clearTimeout(timer);
    }, [line]);
    if (!shown) return null;
    return (
        <div key={shown.seq} className="worm-mobi-line" role="status" aria-live="polite"
            style={{ ...SPECIAL_NOTICE_STYLE, color: GAME_HUD.text, letterSpacing: 0.2 }}>
            <strong style={MOBI_TAG_STYLE}>MOBI</strong>
            <span style={{ fontWeight: 700 }}>{shown.text}</span>
        </div>
    );
}

// The first-run controls coach (controlsCoach.js): Mobi says how to turn, then
// how to jump, one step at a time, each until its key is pressed. It waits a
// beat after GO and hides while paused, so it never sits over the arrival.
const COACH_DELAY_MS = 1500;
const COACH_STYLE = { ...SPECIAL_NOTICE_STYLE, color: GAME_HUD.text, letterSpacing: 0.2, fontSize: 13, padding: '8px 14px', maxWidth: 420 };

function ControlsCoach() {
    const stepId = useGameStore(s => coachStepFor(s)?.id ?? null);
    const live = useGameStore(s => s.wormAlive && !s.wormPaused && !s.wormPauseMenuOpen && s.wormPhase === 'crawling'
        && (s.wormGamePhase === 'active' || s.wormGamePhase === 'finalHealing') && (!s.wormStoryLevel || s.wormStoryStarted));
    const fixed = useGameStore(s => s.wormControlMode === 'oriented');
    const [shown, setShown] = useState(null);
    useEffect(() => {
        // A step leaves the moment its key is pressed; the next follows a beat later.
        setShown(null);
        if (!stepId || !live) return undefined;
        const timer = setTimeout(() => setShown(stepId), COACH_DELAY_MS);
        return () => clearTimeout(timer);
    }, [stepId, live]);
    // The keys a player has are the screen's: a coarse pointer gets the on-screen keys' words.
    const touch = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, []);
    const step = COACH_STEPS.find(candidate => candidate.id === shown);
    if (!step) return null;
    return (
        <div key={step.id} className="worm-mobi-line worm-coach" data-step={step.id} role="status" aria-live="polite" style={COACH_STYLE}>
            <strong style={MOBI_TAG_STYLE}>MOBI</strong>
            <span style={{ fontWeight: 700 }}>{coachText(step, { touch, fixed })}</span>
        </div>
    );
}

// Mobi's first-pad line (mobiFirsts.js), once a pair of flip pads is open while
// the worm is crawling in active play, never during the scramble or the arrival.
export function MobiFirstPad() {
    const ready = useGameStore(s => s.wormOpenPairs > 0 && s.wormAlive && !s.wormPaused && s.wormPhase === 'crawling'
        && (s.wormGamePhase === 'active' || s.wormGamePhase === 'finalHealing'));
    useEffect(() => { if (ready) useGameStore.getState().sayMobiFirst('pad'); }, [ready]);
    return null;
}

// ─── Boost button ────────────────────────────────────────────────────────────

function BoostButton({ wormAlive }) {
    const boostState = useGameStore(s => s.wormBoostState ?? 'ready');
    const wormControlMode = useGameStore(s => s.wormControlMode);
    const [fillPct, setFillPct] = useState(100);
    const [fireReady, setFireReady] = useState(false);
    useEffect(() => {
        const id = setInterval(() => setFireReady(!!wormBuffs.elementalAbilities?.fireReady), 100);
        return () => clearInterval(id);
    }, []);

    useEffect(() => {
        if (boostState !== 'cooldown') {
            setFillPct(boostState === 'ready' ? 100 : 0);
            return;
        }
        setFillPct(0);
        const start = Date.now();
        const id = setInterval(() => {
            const p = Math.min(1, (Date.now() - start) / (BOOST_COOLDOWN * 1000));
            setFillPct(p * 100);
            if (p >= 1) clearInterval(id);
        }, 60);
        return () => clearInterval(id);
    }, [boostState]);

    const handleBoost = () => {
        if (!wormAlive || (boostState !== 'ready' && !fireReady)) return;
        callWormTurn('boost');
    };

    return (
        <button
            onPointerDown={handleBoost}
            onClick={e => { if (e.detail === 0) handleBoost(); }}
            className="worm-hud-key worm-control worm-action worm-boost"
            data-state={fireReady ? 'fire' : boostState}
            aria-label="Boost"
            aria-disabled={!wormAlive || (boostState !== 'ready' && !fireReady)}
            title={fireReady ? 'Flame dash ready · Keyboard: Shift' : boostState === 'cooldown' ? 'Boost recharging' : 'Boost · Keyboard: Shift'}
            aria-keyshortcuts={wormControlMode === 'oriented' ? 'Shift' : 'Shift ArrowUp'}
        >
            {boostState === 'cooldown' && (
                <div style={{ ...BOOST_FILL_STYLE, height: `${fillPct}%`, background: 'rgba(255,252,241,0.12)' }} />
            )}
            <span style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}><BoltIcon size={20} /><span className="worm-control-caption">{fireReady ? 'Flame dash' : 'Boost'}</span></span>
            {/* The Boost key is too narrow for the word beside its bolt: the Shift glyph. */}
            <kbd className="worm-keyboard-hint worm-keycap worm-keycap--glyph" aria-hidden="true">⇧</kbd>
        </button>
    );
}

// ─── Pause Menu Overlay ──────────────────────────────────────────────────────

// Power details are deliberately opt-in. A pickup or tunnel phase change can
// update the compact chip, but never opens a dialog or pauses the simulation.
function PowerInfo({ onResume }) {
    const dialogRef = useRef(null);
    const onDialogKeyDown = useDialogBehavior(dialogRef, onResume);
    return <div style={overlayScrimStyle({ tint: UI_MOSS_LIGHT, fixed: false, zIndex: 10 })} onClick={onResume}>
        <div ref={dialogRef} tabIndex={-1} onKeyDown={onDialogKeyDown} role="dialog" aria-modal="true"
            aria-label="Active power information" className={`worm-power-info ${OVERLAY_CARD_CLASS}`}
            style={{ ...overlayCardStyle(UI_MOSS_LIGHT, { width: 420 }), ...arcadeModeVars('worm') }}
            onClick={e => e.stopPropagation()}>
            <ScreenHeading mode="pause" title="Active powers" />
            <p>Game paused</p>
            <BuffStrip detailed />
            <FusionGuide />
            <button type="button" className="worm-pause-resume arcade-primary" onClick={onResume}>Resume <span aria-hidden="true">→</span></button>
        </div>
    </div>;
}

function SignatureGuide() {
    const character = useGameStore(s => s.wormCharacter);
    const def = SIGNATURES[character];
    return def && !def.passive ? <section className="worm-signature-guide"><strong>{def.name}</strong><p>{def.hint}</p></section> : null;
}

// The pause card is three pages in one sheet, so nothing about the run is ever
// a full-screen detour away. The main page is what a paused player reaches for:
// Resume, the four round keys (Restart, Home, Settings, Cube), the run in one
// row of numbers and the objective. Settings holds how the game plays (sound,
// buzz, quests, speed, turns, horizon, camera distance, the inspection tools);
// Cube holds how the cube looks (the Settings sheet's own Colors, Tiles and Scene
// panels, CubeLookSettings.jsx). Escape steps back a page, then resumes.
// 'auto' is the default: from GUIDE.autoFromSize, where the camera frames the head.
const GUIDE_BEAM_OPTIONS = [
    { value: 'off', label: 'Off' },
    { value: 'auto', label: 'Big boards' },
    { value: 'always', label: 'Always' },
];
// Settings → Tunnel route (trefoilRoute.js): through the antipodal core, or
// round it on a branch of the pierced trefoil.
const TUNNEL_ROUTE_OPTIONS = [
    { value: 'core', label: 'Core' },
    { value: 'trefoil', label: 'Trefoil' },
];
const STORY_GUIDE_OPTIONS = [
    { value: 'off', label: 'Off' },
    { value: 'auto', label: 'On' },
];

const CubeLookSettings = React.lazy(() => import('../components/menus/settings/CubeLookSettings.jsx'));

const PAUSE_ICONS = {
    restart: <path d="M5 12a7 7 0 1 0 2-5M5 4v4h4" />,
    home: <path d="M4 11 12 4l8 7M6 10v9h12v-9" />,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" /></>,
    cube: <><path d="M12 3 4 7.5v9L12 21l8-4.5v-9Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></>,
    back: <path d="M15 5 8 12l7 7" />,
};

function PausePageHeader({ title, onBack }) {
    return <div className="worm-pause-page-head">
        <button type="button" className="worm-pause-back" onClick={onBack} aria-label="Back to pause menu">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PAUSE_ICONS.back}</svg>
        </button>
        <h2>{title}</h2>
    </div>;
}

function PauseMenu({ page = 'main', setPage, onResume, onHome, onRetry, onSettings, onToggleAntipodal, antipodalActive, wormControlMode, toggleWormControlMode, wormSpeed, setWormSpeed, wormAlive, wormHealedCount, wormSessionOrbs, wormTimeAlive, wormGamePhase, formatTime, fc: _fc }) {
    const storyId = useGameStore(s => s.wormStoryLevel);
    const inTunnel = useGameStore(s => ['entering', 'tunnel', 'exiting'].includes(s.wormPhase));
    const green = UI_MOSS_LIGHT;
    const blue = UI_MOSS_LIGHT;
    const dialogRef = useRef(null);
    const back = useCallback(() => setPage('main'), [setPage]);
    const onDialogKeyDown = useDialogBehavior(dialogRef, page === 'main' ? onResume : back);
    // A new page starts at its top, with focus on the card so Tab begins there.
    useEffect(() => {
        const card = dialogRef.current;
        if (!card) return;
        card.scrollTop = 0;
        card.focus?.({ preventScroll: true });
    }, [page]);
    const stationaryCamera = useGameStore(s => hasStationaryWormCamera(s.settings));
    const steadyCamera = useGameStore(s => hasSteadyWormCamera(s.settings));
    const cameraHorizon = useGameStore(s => s.wormCameraHorizon ?? 'face');
    const toggleCameraHorizon = useGameStore(s => s.toggleWormCameraHorizon);
    const questsMinimized = useGameStore(s => s.settings?.wormQuestsMinimized ?? false);
    const sfxOn = useGameStore(s => s.settings?.sfx ?? true);
    const hapticsOn = useGameStore(s => s.settings?.haptics ?? true);
    const setSettings = useGameStore(s => s.setSettings);
    const guideBeams = useGameStore(s => guideMode(s.settings));
    const tunnelRoute = useGameStore(s => normalizeTunnelRoute(s.settings?.wormTunnelRoute));
    const ghostTwin = useGameStore(s => ghostTwinOn(s.settings));
    // Read from the wormClock bridge (not the store) on purpose: the countdown changes
    // every frame while crawling but the crawler tick is frozen while paused, so a
    // mount-time snapshot is exact for as long as this menu is visible. Keeping it out
    // of the store removes a 10 Hz set() whose only effect was selector churn app-wide.
    const wormholeCountdown = wormClock.countdown;
    // The run's clock, from the same bridge: the store only records it at the end.
    const timeAlive = Math.max(wormTimeAlive || 0, Math.floor(wormClock.timeAlive || 0));

    return (
        // Not fixed: the pause menu lives inside the HUD's stacking context and must
        // not escape it, so the scrim is absolute against that instead of the viewport.
        <div style={overlayScrimStyle({ tint: green, fixed: false, zIndex: 10 })} onClick={onResume}>
            <div ref={dialogRef} onKeyDown={onDialogKeyDown} tabIndex={-1} className={`worm-pause-card is-${page} ${OVERLAY_CARD_CLASS}`} role="dialog" aria-modal="true" aria-label="Game paused" style={{ ...overlayCardStyle(green, { width: page === 'cube' ? 460 : 400 }), padding: '14px 16px 14px', ...arcadeModeVars('worm') }} onClick={e => e.stopPropagation()}>
                {page === 'main' && <>
                    <ScreenHeading mode="pause" title="Paused" />
                    <button type="button" className="worm-pause-resume arcade-primary" onClick={onResume}>Resume <span aria-hidden="true">→</span></button>
                    {/* The four round keys a paused player reaches for. */}
                    <div className="worm-pause-quick">
                        {onRetry && <PauseKey label="Restart" onClick={onRetry} icon={PAUSE_ICONS.restart} />}
                        {onHome && <PauseKey label="Home" onClick={onHome} icon={PAUSE_ICONS.home} />}
                        <PauseKey label="Settings" onClick={() => setPage('settings')} icon={PAUSE_ICONS.settings} />
                        <PauseKey label="Cube" onClick={() => setPage('cube')} icon={PAUSE_ICONS.cube} />
                    </div>

                    <StatTiles columns={4} stats={[
                        ['Time', formatTime(timeAlive)],
                        ['Healed', wormHealedCount],
                        ['Orbs', wormSessionOrbs],
                        storyId ? [`Ch ${storyChapterId(storyId)}`, `${storyChapterIndex(storyId)}/${STORY_CHAPTER_SIZE}`] : ['Burrow', wormGamePhase === 'finalHealing' ? 'Final' : `${wormholeCountdown.toFixed(1)}s`],
                    ]} />

                    {storyId && <StoryObjectiveCard />}
                    <WormMissionCard summary />
                    <ActionLegend />
                    <details className="screen-disclosure"><summary>Abilities & rewards</summary>
                      <small>{TILE_GROWTH_HELP}</small>
                      <BuffStrip detailed /><FusionGuide /><TunnelNeedsCard /><SignatureGuide />
                      <ParityWallet /><XpRunSummary mode="worm" />
                    </details>
                </>}

                {page === 'settings' && <>
                    <PausePageHeader title="Settings" onBack={back} />
                    <div className="worm-pause-quick">
                        <PauseKey label={sfxOn ? 'Sound' : 'Muted'} pressed={sfxOn} onClick={() => setSettings?.(s => ({ ...s, sfx: !(s.sfx ?? true) }))}
                            icon={sfxOn ? <path d="M4 9h4l5-4v14l-5-4H4ZM16 9a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12" /> : <path d="M4 9h4l5-4v14l-5-4H4ZM16 9l5 6m0-6-5 6" />} />
                        <PauseKey label={hapticsOn ? 'Vibrate' : 'No buzz'} pressed={hapticsOn} onClick={() => setSettings?.(s => ({ ...s, haptics: !(s.haptics ?? true) }))}
                            icon={<><rect x="8" y="4" width="8" height="16" rx="2" />{hapticsOn ? <path d="M4 9v6M20 9v6" /> : <path d="M4 4l16 16" />}</>} />
                    </div>
                    <button type="button" className="worm-quest-setting" aria-pressed={questsMinimized}
                        onClick={() => setSettings(s => ({ ...s, wormQuestsMinimized: !s.wormQuestsMinimized }))}>
                        {questsMinimized ? 'Show quests during play' : 'Minimize quests during play'}
                    </button>

                    {/* Named speed presets — keep the underlying multipliers out of the UI. */}
                    <div style={SETTING_ROW_STYLE}>
                        <span style={SETTING_LABEL_STYLE}>{storyId ? 'Level speed' : 'Speed'}</span>
                        <div style={{ display: 'flex', gap: 5, flex: 1 }}>
                            {storyId ? <span style={{ ...SETTING_LABEL_STYLE, padding: '10px 0' }}>Story pace · fixed for this level</span> : WORM_SPEED_OPTIONS.map(option => (
                                <button
                                    key={option.label}
                                    type="button"
                                    disabled={!wormAlive || !!storyId}
                                    onClick={() => wormAlive && setWormSpeed(option.value)}
                                    style={segmentStyle(wormSpeed === option.value, blue, wormAlive && !storyId)}
                                >
                                    {option.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Control mode toggle */}
                    <div style={SETTING_ROW_STYLE}>
                        <span style={SETTING_LABEL_STYLE}>Controls</span>
                        <button onClick={() => toggleWormControlMode()} style={togglePillStyle(wormControlMode === 'oriented', blue)}>
                            {wormControlMode === 'oriented' ? 'Relative turns' : 'Fixed turns'}
                        </button>
                    </div>

                    <WormCameraModeControl labelStyle={SETTING_LABEL_STYLE} style={SETTING_ROW_STYLE} />
                    {!stationaryCamera && <>
                        {/* Which way is up while crawling: FACE rolls the horizon with the
                            cube face you are on, Keep level keeps it world-up. */}
                        {!steadyCamera && <div style={SETTING_ROW_STYLE}>
                            <span style={SETTING_LABEL_STYLE}>Horizon</span>
                            <button onClick={() => toggleCameraHorizon?.()} style={togglePillStyle(cameraHorizon === 'face', blue)}>
                                {cameraHorizon === 'face' ? 'Follow the face' : 'Keep level'}
                            </button>
                        </div>}

                        {/* How far back the chase camera stands. Judged against the run
                            behind the menu; the mouse wheel sets it too while crawling. */}
                        <WormCameraZoomControl labelStyle={SETTING_LABEL_STYLE} style={SETTING_ROW_STYLE} />
                    </>}

                    {/* The guide (guideTargets.js): beams of light out of the cube from the
                        items worth crawling to next, or in Story from the level's own target.
                        Story has no board-size choice, so it offers Off / On; On keeps the
                        free-play choice, or Big boards if it was off. */}
                    <div style={SETTING_ROW_STYLE}>
                        <span style={SETTING_LABEL_STYLE}>Guide beams</span>
                        <div style={{ display: 'flex', gap: 5, flex: 1 }} role="group" aria-label="Guide beams">
                            {(storyId ? STORY_GUIDE_OPTIONS : GUIDE_BEAM_OPTIONS).map(option => {
                                const pressed = storyId ? (guideBeams === 'off') === (option.value === 'off') : guideBeams === option.value;
                                const value = storyId && option.value !== 'off' && guideBeams !== 'off' ? guideBeams : option.value;
                                return (
                                    <button key={option.value} type="button" aria-pressed={pressed}
                                        onClick={() => setSettings?.(s => ({ ...s, wormGuideBeams: value }))}
                                        style={segmentStyle(pressed, blue, true)}>
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Which way a tunnel goes (trefoilRoute.js): straight through the
                        antipodal core, or round it on a branch of the pierced trefoil.
                        Held during a ride so the route never changes under the worm. */}
                    <div style={SETTING_ROW_STYLE}>
                        <span style={SETTING_LABEL_STYLE}>Tunnel route</span>
                        <div style={{ display: 'flex', gap: 5, flex: 1 }} role="group" aria-label="Tunnel route">
                            {TUNNEL_ROUTE_OPTIONS.map(option => (
                                <button key={option.value} type="button" aria-pressed={tunnelRoute === option.value} disabled={inTunnel}
                                    onClick={() => setSettings?.(s => ({ ...s, wormTunnelRoute: option.value }))}
                                    style={segmentStyle(tunnelRoute === option.value, blue, !inTunnel)}>
                                    {option.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Your worm reflected through the cube's centre onto the twin tiles
                        (antipodalGhost.js); the twin camera below is where you see it. */}
                    <div style={SETTING_ROW_STYLE}>
                        <span style={SETTING_LABEL_STYLE}>Ghost twin</span>
                        <button type="button" aria-pressed={ghostTwin}
                            onClick={() => setSettings?.(s => ({ ...s, wormGhostTwin: !ghostTwinOn(s) }))}
                            style={togglePillStyle(ghostTwin, blue)}>
                            {ghostTwin ? 'Mirrors you opposite' : 'Off'}
                        </button>
                    </div>

                    <div className="worm-pause-actions">
                        <button disabled={inTunnel} onClick={() => useGameStore.getState().setShowCutawayLens(true)} style={{ ...LIST_BTN_STYLE, opacity: inTunnel ? 0.5 : 1 }}>
                            <span aria-hidden="true">⌕</span><span>{inTunnel ? 'Cutaway available on the surface' : 'Inspect inside the cube'}</span>
                        </button>
                        {onToggleAntipodal && (
                            <button
                                onClick={onToggleAntipodal}
                                aria-pressed={antipodalActive}
                                style={{
                                    ...LIST_BTN_STYLE,
                                    ...(antipodalActive ? { background: `${blue}33`, borderColor: ARCADE_INK_STRONG, color: ARCADE_INK } : {}),
                                }}
                            >
                                <span aria-hidden="true">⊕</span>
                                <span>Twin camera {antipodalActive ? '(On)' : '(Off)'}</span>
                            </button>
                        )}
                        {/* The rest of the Settings sheet (capture, modes, about). */}
                        {onSettings && <button onClick={onSettings} style={LIST_BTN_STYLE}>
                            <span aria-hidden="true">…</span><span>All settings</span>
                        </button>}
                    </div>
                </>}

                {page === 'cube' && <>
                    <PausePageHeader title="Cube" onBack={back} />
                    <React.Suspense fallback={<p className="worm-pause-loading">Loading…</p>}>
                        <CubeLookSettings idPrefix="worm-pause" />
                    </React.Suspense>
                </>}
            </div>
        </div>
    );
}

function PauseKey({ label, icon, onClick, pressed }) {
    return <button type="button" className="worm-pause-key" onClick={onClick} aria-pressed={pressed}>
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg>
        <span>{label}</span>
    </button>;
}

function readTraversalCue() {
    return traversalCue(wormBuffs.tunnelNeeds, wormBuffs.tunnelTail, wormBuffs.tunnelTailClear, wormBuffs.tunnelCrossing);
}

const TRAVERSAL_ICONS = {
    heal: 'M8 2v8m-4-4h8',
    ride: 'M2 8h11m-4-4 4 4-4 4',
    stop: 'M8 2v6m0 4v.2',
    clear: 'm2 8 4 4 8-8',
};

function TraversalBar({ children, demo = false }) {
    const [cue, setCue] = useState(readTraversalCue);
    const active = useGameStore(s => s.wormAlive && ['active', 'finalHealing'].includes(s.wormGamePhase));
    const runId = useGameStore(s => s.wormRunId);
    useLayoutEffect(() => {
        const read = () => {
            const next = active ? readTraversalCue() : null;
            setCue(current => current?.icon === next?.icon && current?.text === next?.text &&
                current?.detail === next?.detail && current?.status === next?.status ? current : next);
        };
        read();
        const id = setInterval(read, 100);
        return () => clearInterval(id);
    }, [active, runId]);
    const visible = active ? cue : null;
    const summary = visible && [visible.text, visible.detail].filter(Boolean).join('. ');
    const chip = <>
        <span className="worm-hud-sr-only" role="status">{summary}</span>
        {visible && <span className="worm-traversal-cue" data-cue={visible.icon} title={summary} aria-hidden="true">
            <svg viewBox="0 0 16 16" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d={TRAVERSAL_ICONS[visible.icon]} />
            </svg>
            <span className="worm-traversal-long">{visible.text}</span>
            <span className="worm-traversal-short">{visible.short}</span>
        </span>}
    </>;
    if (demo) return <div className="worm-traversal-demo" data-traversal={visible?.status}>{chip}{children}</div>;
    return <div className="worm-hud-bar" data-traversal={visible?.status} style={HUD_BAR_STYLE} title={summary || undefined}>
        {children(chip)}
    </div>;
}

function HudContext({ surface, demo, onInspect, onPowerInspect }) {
    const hasBuff = useGameStore(s => s.wormOrbShowerActive || s.wormExplodeActive || s.wormRocketActive || s.wormMagnetActive || !!s.wormElementalTheme || !!s.wormViewPower);
    const [hasTunnel, setHasTunnel] = useState(!!wormBuffs.tunnelNeeds);
    useEffect(() => {
        const id = setInterval(() => setHasTunnel(!!wormBuffs.tunnelNeeds), 100);
        return () => clearInterval(id);
    }, []);
    return <div className="worm-hud-context">
        {demo && hasTunnel ? <TunnelNeedsCard compact onInspect={onInspect} /> : null}
        {!hasTunnel && surface && hasBuff ? <BuffStrip onInspect={onPowerInspect} /> : null}
        {/* Keep the notice clock mounted while hidden so old spawns cannot replay. */}
        <SpecialNotice suppressed={hasTunnel || hasBuff || !surface} />
        <MobiLineNotice />
        {!demo && <ControlsCoach />}
        {!demo && <MobiFirstPad />}
        <FusionDiscoveryNotice />
        {!demo && <ChallengeToast />}
    </div>;
}

// ─── Main Component ──────────────────────────────────────────────────────────

export default function WormCrawlerHUD({ phase, onFlippedTile, cubeSize: _cubeSize = 3, onHome, onSettings, onToggleAntipodal, antipodalActive = false, wormAlive = true, showDeathMenu = false, deathDetails = null, onRetry, onNewGame, onStoryNext, onDemoSkipStep, onDemoExit }) {
    const showCutawayLens = useGameStore(s => s.showCutawayLens && !inspectionSuspended(s));
    const [isMinimized, setIsMinimized] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    // The pause card's page lives here, not in PauseMenu: the cutaway lens
    // unmounts the card while it is open, and closing the lens should land the
    // player back on the page they opened it from. Resuming starts it over.
    const [pausePage, setPausePage] = useState('main');
    useEffect(() => { if (!isPaused) setPausePage('main'); }, [isPaused]);
    const [showPowerInfo, setShowPowerInfo] = useState(false);
    const captureMode = useGameStore(s => s.captureMode);

    ensureHudStyle();
    const combatMode = useGameStore(s => s.wormCombatMode);
    const jumpRescue = useGameStore(s => s.wormJumpRescueActive && !s.wormPaused && s.wormAlive);
    const rescueKind = useGameStore(s => s.wormRescueKind);
    // A collapsed tunnel's pit stops the worm at its rim like the tape does: steer
    // away or jump clear (tunnelPits.js).
    const pitRescue = jumpRescue && rescueKind === 'pit';
    const cautionRescue = jumpRescue && (rescueKind === 'caution' || pitRescue);
    const enemiesEnabled = useGameStore(s => s.wormEnemiesEnabled);
    const airActive = useGameStore(s => !s.wormRocketActive && (s.wormElementalTheme === 'air' || s.wormElementalPartner === 'air'));
    const runId = useGameStore(s => s.wormRunId);
    const demoLesson = useGameStore(s => s.demoMode && s.demoStep === 'worm-traversal');
    const lessonIndex = useGameStore(s => s.demoWormLessonIndex);
    const lessonCourse = useGameStore(s => s.demoWormCourse);
    const practiceRunning = useGameStore(s => s.demoWormStarted && !s.demoWormFinished);
    const storyId = useGameStore(s => s.wormStoryLevel);
    const storyStarted = useGameStore(s => s.wormStoryStarted);
    const lesson = wormDemoLesson({ demoWormLessonIndex: lessonIndex, demoWormCourse: lessonCourse });
    const lessonId = lesson.practiceId ?? lesson.id;
    const demoRotation = lessonId === 'rotation' || (lessonId === 'signature-showcase' && lesson.character === 'book');
    const previewLesson = demoLesson && lesson.preview;
    const controlsEnabled = wormAlive && (!demoLesson || (practiceRunning && !previewLesson)) && (!storyId || storyStarted);
    const trayRef = useRef(null);
    useLayoutEffect(() => {
        useGameStore.setState({ wormPauseMenuOpen: isPaused });
        return () => useGameStore.setState({ wormPauseMenuOpen: false });
    }, [isPaused]);
    useEffect(() => { setIsPaused(false); setShowPowerInfo(false); }, [runId]);
    useLayoutEffect(() => {
        const tray = trayRef.current;
        if (!tray || captureMode) return;
        const measure = () => {
            const clearance = `${Math.max(0, window.innerHeight - tray.getBoundingClientRect().top) + 10}px`;
            document.documentElement.style.setProperty('--worm-tray-clearance', clearance);
            if (demoLesson) document.documentElement.style.setProperty('--demo-tray-clearance', clearance);
        };
        measure();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(tray); window.addEventListener('resize', measure);
        return () => { observer?.disconnect(); window.removeEventListener('resize', measure); document.documentElement.style.removeProperty('--demo-tray-clearance'); document.documentElement.style.removeProperty('--worm-tray-clearance'); };
    }, [demoLesson, phase, captureMode]);

    useEffect(() => {
        if (showDeathMenu) setIsMinimized(false);
    }, [showDeathMenu]);

    const { wormSpeed, wormHealedCount, wormBodyTiles, wormLengthTiles, wormControlMode, wormTimeAlive, wormTunnelCount, wormColor, wormOrbPickups, settings, setWormSpeed, toggleWormControlMode, setWormPaused, wormGamePhase, wormCountdownStep, wormSessionOrbs, parityPoints } = useGameStore(
        useShallow(s => ({
            wormSpeed: s.wormSpeed ?? WORM_SPEED_OPTIONS[0].value,
            wormHealedCount: s.wormHealedCount ?? 0,
            wormBodyTiles: s.wormBodyTiles ?? 0,
            wormLengthTiles: s.wormLengthTiles ?? 0,
            // NOTE: the wormhole countdown lives in the wormClock bridge (not the store) —
            // it changes every frame and is only shown inside PauseMenu, which snapshots it.
            wormControlMode: s.wormControlMode ?? 'non-oriented',
            wormTimeAlive: s.wormTimeAlive ?? 0,
            wormTunnelCount: s.wormTunnelCount ?? 0,
            wormColor: s.wormColor ?? '#33ff66',
            wormOrbPickups: s.wormOrbPickups ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
            settings: s.settings,
            setWormSpeed: s.setWormSpeed,
            toggleWormControlMode: s.toggleWormControlMode,
            setWormPaused: s.setWormPaused,
            wormGamePhase: s.wormGamePhase ?? 'active',
            wormCountdownStep: s.wormCountdownStep ?? null,
            wormSessionOrbs: s.wormSessionOrbs ?? 0,
            parityPoints: s.parityPoints ?? 0,
        }))
    );

    const fc = useMemo(() => {
        const safeSettings = settings && typeof settings === 'object'
            ? settings
            : { colorScheme: 'standard', customColors: {} };
        return resolveColors(safeSettings, safeSettings?.biomeMode?.faceAssignment) || FACE_FALLBACKS;
    }, [settings]);

    const formatTime = useCallback((secs) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}:${String(s).padStart(2, '0')}`;
    }, []);

    const handleJumpAction = useCallback(() => {
        if (!wormAlive) return;
        callWormTurn('jump');
    }, [wormAlive]);

    // The pause menu must freeze the live simulation, not just overlay it. wormPaused is the
    // flag the crawler tick and rotation hazard check, but it's also owned by the game-phase
    // machine during entrance/countdown/solved. Resuming an entrance keeps that
    // phase pause intact; only the arrival handoff can release the crawler.
    const canPause = wormAlive && (wormGamePhase === 'spawning' || wormGamePhase === 'active' || wormGamePhase === 'finalHealing');
    const handlePause = useCallback(() => {
        if (!canPause) return;
        resumeFeel(); feel('uiKey');
        setShowPowerInfo(false);
        setIsPaused(true);
        setWormPaused(true);
    }, [canPause, setWormPaused]);
    const handlePowerInspect = useCallback(() => {
        if (!canPause) return;
        resumeFeel(); feel('uiKey');
        setShowPowerInfo(true);
        setIsPaused(true);
        setWormPaused(true);
    }, [canPause, setWormPaused]);
    const handleResume = useCallback(() => {
        resumeFeel(); feel('uiKey');
        setIsPaused(false);
        setShowPowerInfo(false);
        const live = useGameStore.getState();
        const demoHold = demoLesson && (!live.demoWormStarted || live.demoWormFinished || (lessonCourse === 'challenges' && (live.demoWormComplete || live.demoChallengeHelpOpen)));
        setWormPaused(['spawning', 'countdown'].includes(live.wormGamePhase) || (storyId && !live.wormStoryStarted) || demoHold || (combatMode && (!combatBridge.current?.started || combatBridge.current.won)));
    }, [setWormPaused, demoLesson, lessonCourse, combatMode, storyId]);

    useEffect(() => {
        // Settings can be opened from Pause. Start Capture must resume that
        // user pause, while retaining story/demo/combat readiness gates.
        if (captureMode && isPaused) handleResume();
    }, [captureMode, isPaused, handleResume]);

    const questsMinimized = settings?.wormQuestsMinimized ?? false;
    const toggleQuests = () => useGameStore.getState().setSettings(s => ({ ...s, wormQuestsMinimized: !s.wormQuestsMinimized }));
    const showQuestToggle = !combatMode && !demoLesson && (!storyId || storyStarted);
    const showRotationCountdown = !combatMode && (!storyId || storyLevel(storyId)?.rotateEvery) && (!demoLesson || demoRotation);

    const stationaryView = hasStationaryWormCamera(settings);
    const alternateView = stationaryView && <button type="button"
        className="worm-hud-key worm-far-side-key" style={PAUSE_BTN_STYLE} data-game-input="ui" aria-label="Far side: switch to the opposite cube view"
        title="Far side" onClick={() => useGameStore.getState().flipWormStationaryView()}>
        <span>Far side</span>
    </button>;

    const viewControls = (stationaryView || hasSteadyWormCamera(settings)) && canPause && <div className="worm-steady-view-controls" role="group" data-game-input="ui" aria-label="Rotate cube view">
        {['left', 'right'].map(direction => <button key={direction} type="button"
            className="worm-hud-key worm-far-side-key" style={PAUSE_BTN_STYLE}
            aria-label={`Rotate view ${direction}`} title={`Rotate view ${direction}`}
            onClick={() => {
                const view = useGameStore.getState();
                if (stationaryView) view.turnWormStationaryView(direction);
                else view.turnWormSteadyView(direction);
            }}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                style={direction === 'right' ? { transform: 'scaleX(-1)' } : undefined} aria-hidden="true">
                <path d="M3 8h5M3 8V3m0 5 3-3a8 8 0 1 1-2 10" />
            </svg>
        </button>)}
        {alternateView}
    </div>;

    const isPortalReady = wormAlive && onFlippedTile && phase === 'crawling';

    const steerVars = { position: 'relative' };

    // Completion owns the screen, including the short beat over the live cube.
    // Remove gameplay controls immediately while the simulation is paused.
    if (wormGamePhase === 'solved' && storyId) return <div className="worm-instrument" style={ROOT_STYLE}>
        <StoryResult onNext={onStoryNext} onRetry={onRetry} onLevels={onNewGame} />
    </div>;

    return (
        <div className="worm-instrument" data-arriving={wormGamePhase === 'spawning' || undefined} data-combat={combatMode || undefined} data-lesson={demoLesson ? lessonId : undefined} data-course={demoLesson ? lessonCourse : undefined} style={ROOT_STYLE}>

            {/* ── Orb pickup confirmation (behind every panel — first child) ── */}
            {wormAlive && <CaptureVisual behindHud><OrbPickupFlash /></CaptureVisual>}
            {wormAlive && <SkillCallout />}

            {/* ── Zone 1: Status bar — glance info + pause, one object ── */}
            <div className="worm-hud-top" aria-hidden={isPaused || undefined} inert={isPaused ? '' : undefined}>
                {/* Hangs just under the dock (absolute), so showing it never moves the bar. */}
                {wormAlive && phase === 'crawling' && <ComboMeter />}
                {phase === 'crawling' && <FreePlayProgress />}
                {!demoLesson && <TraversalBar>{chip =>
                    <div className="worm-hud-row" style={HUD_ROW_STYLE}>
                        {wormAlive && phase === 'crawling' && (!demoLesson || demoRotation || ['orbs', 'heal', 'collect-heal'].includes(lessonId)) && (
                            <div className="worm-hud-reserve">
                                <OrbInventoryHUD orbPickups={wormOrbPickups} faceColors={fc} tileStyles={settings?.manifoldStyles} mobile={isMobile} />
                            </div>
                        )}

                        {showRotationCountdown && <RotationCountdownHUD />}
                        {/* Pause stays visible throughout transit. */}
                        <div className="worm-hud-stats" style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                            {showQuestToggle && <button type="button" className="worm-quest-toggle worm-hud-key"
                                aria-label={questsMinimized ? 'Show quests' : 'Minimize quests'} aria-expanded={!questsMinimized}
                                onClick={toggleQuests} title={questsMinimized ? 'Show quests' : 'Minimize quests'}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m3 6 2 2 3-4M11 6h10M3 13h4m4 0h10M3 20h4m4 0h10" /></svg>
                            </button>}
                            {chip}
                            <button
                                onPointerDown={handlePause}
                                onClick={e => { if (e.detail === 0) handlePause(); }}
                                disabled={!canPause}
                                className="worm-hud-key"
                                style={PAUSE_BTN_STYLE}
                                aria-label="Pause"
                            >
                                <PauseIcon />
                            </button>
                        </div>
                    </div>

                }</TraversalBar>}
                {demoLesson && <WormDemoLessonCard
                    onSkipStep={onDemoSkipStep} onExit={onDemoExit}
                    pauseControl={<TraversalBar demo><button onPointerDown={handlePause}
                        onClick={e => { if (e.detail === 0) handlePause(); }}
                        disabled={!canPause} className="worm-hud-key" style={PAUSE_BTN_STYLE} aria-label="Pause"><PauseIcon /></button></TraversalBar>}
                    length={wormLengthTiles}
                    telemetry={wormAlive && phase === 'crawling' && (demoRotation || ['orbs', 'heal', 'collect-heal'].includes(lessonId)) && <div className="worm-hud-reserve">
                            {showRotationCountdown && <RotationCountdownHUD />}
                            <OrbInventoryHUD orbPickups={wormOrbPickups} faceColors={fc} tileStyles={settings?.manifoldStyles} mobile={isMobile} />
                        </div>}
                />}
                <div className="worm-hud-status-row worm-hud-telemetry">
                    {wormAlive && (!demoLesson || ['tunnel', 'heal', 'collect-heal'].includes(lessonId)) && <HudContext surface={phase === 'crawling'} demo={demoLesson} onInspect={handlePause} onPowerInspect={handlePowerInspect} />}
                    {viewControls}
                </div>
                {!questsMinimized && !combatMode && !demoLesson && storyId && storyStarted && <StoryObjectiveCard compact />}
                {!questsMinimized && !combatMode && !demoLesson && !storyId && phase === 'crawling' && <WormMissionCard onInspect={handlePause} />}
            </div>

            {/* ── Zone 3: Thumb Tray — steer in the corners, act in the middle ── */}
            {(phase === 'crawling' || demoLesson || combatMode) && <div className="worm-hud-bottom" ref={trayRef} aria-hidden={isPaused || undefined} inert={isPaused ? '' : undefined}>
                {!combatMode && !demoLesson && storyId && !storyStarted && <div className="worm-story-briefing">
                    <StoryObjectiveCard /><StoryStartButton />
                </div>}
                {combatMode && <CombatCard onRetry={onRetry} onHome={onHome} />}
                {phase === 'crawling' && (!storyId || storyStarted) && <div style={THUMB_TRAY_STYLE}>
                    <SteerKey side="left" wormAlive={controlsEnabled && (!jumpRescue || cautionRescue)} wormColor={wormColor} vars={steerVars} rescue={cautionRescue} />

                    {/* Middle: signature and primary actions share the measured dock */}
                    <div className="worm-action-center" style={ACTION_CLUSTER_STYLE}>
                        {/* Portal Combat keeps the character's ability beside Fire: Spring's slam
                            stuns and Glow's trail burns, so touch players need it as much as Q. */}
                        {combatMode ? <div className="worm-ambient-actions"><SignatureButton compact /><CombatFireButton /></div>
                            : demoLesson ? ['combat', 'combat-elements'].includes(lessonId) ? <div className="worm-ambient-actions"><SignatureButton compact /><CombatFireButton /></div> : ['signature', 'signature-showcase'].includes(lessonId) && <SignatureButton /> : enemiesEnabled ? <AmbientCombatActions /> : <SignatureButton />}
                        <div className="worm-primary-actions">
                            <div className="worm-jump-slot">
                                {jumpRescue && <JumpRescueCue caution={cautionRescue} pit={pitRescue} watching={previewLesson} />}
                                <button
                                    onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); callWormTurn('jump-hold'); handleJumpAction(); }}
                                    onPointerUp={() => callWormTurn('jump-release')}
                                    onPointerCancel={() => callWormTurn('jump-release')}
                                    onLostPointerCapture={() => callWormTurn('jump-release')}
                                    onClick={e => { if (e.detail === 0) handleJumpAction(); }}

                                    className={`worm-hud-key worm-control worm-action worm-jump${jumpRescue ? ' worm-jump-rescue' : isPortalReady ? ' worm-jump-ready' : ''}`}
                                    data-state={jumpRescue ? 'rescue' : isPortalReady ? 'portal' : airActive ? 'air' : undefined}
                                    aria-label={pitRescue ? 'Jump now to clear the pit' : cautionRescue ? 'Jump now to clear the caution tape' : jumpRescue ? 'Jump now to clear your body' : isPortalReady ? "Jump onto the raised tunnel" : airActive ? 'Hold Jump to fly; release to land' : "Jump over body or vault an edge"}
                                    title={jumpRescue ? undefined : isPortalReady ? 'Jump into the raised portal to ride the tunnel. Keyboard: Space' : airActive ? 'Hold Jump or Space to fly. Release to land.' : 'Jump · Keyboard: Space'}
                                    aria-keyshortcuts="Space"
                                    disabled={!controlsEnabled}
                                >
                                    <JumpIcon size={19} />
                                    <span className="worm-control-label">{jumpRescue ? 'Jump now' : isPortalReady ? <>Jump <small>to ride</small></> : airActive ? <>Hold <small>to fly</small></> : 'Jump'}</span>
                                    <kbd className="worm-keyboard-hint worm-keycap" aria-hidden="true">Space</kbd>
                                </button>
                            </div>
                            <BoostButton wormAlive={controlsEnabled && !jumpRescue} />
                        </div>
                    </div>

                    <SteerKey side="right" wormAlive={controlsEnabled && (!jumpRescue || cautionRescue)} wormColor={wormColor} vars={steerVars} rescue={cautionRescue} />
                </div>}

            </div>}

            {/* ── Pause Menu Overlay ── */}
            {isPaused && !showCutawayLens && showPowerInfo && <PowerInfo onResume={handleResume} />}
            {isPaused && !showCutawayLens && !showPowerInfo && (
                <PauseMenu
                    page={pausePage}
                    setPage={setPausePage}
                    onResume={handleResume}
                    onHome={onHome}
                    onRetry={onRetry}
                    onSettings={onSettings}
                    onToggleAntipodal={onToggleAntipodal}
                    antipodalActive={antipodalActive}
                    wormControlMode={wormControlMode}
                    toggleWormControlMode={toggleWormControlMode}
                    wormSpeed={wormSpeed}
                    setWormSpeed={setWormSpeed}
                    wormAlive={wormAlive}
                    wormHealedCount={wormHealedCount}
                    wormSessionOrbs={wormSessionOrbs}
                    wormTimeAlive={wormTimeAlive}
                    wormGamePhase={wormGamePhase}
                    formatTime={formatTime}
                    fc={fc}
                />
            )}

            {/* ── Examine mode minimized bar ── */}
            {!combatMode && showDeathMenu && isMinimized && (
                <div style={EXAMINE_MINIMIZED_OUTER_STYLE}>
                    <div style={EXAMINE_BAR_STYLE}>
                        <div style={EXAMINE_DOT_STYLE} />
                        <span style={EXAMINE_LABEL_STYLE}>Look around</span>
                        <button onPointerDown={() => setIsMinimized(false)} style={EXAMINE_RESTORE_BTN_STYLE}>
                            View Card
                        </button>
                    </div>
                </div>
            )}

            {/* ── Countdown overlay ── */}
            {!isPaused && (wormGamePhase === 'countdown' || wormGamePhase === 'spawning') && wormCountdownStep !== null && (
                <CaptureVisual><WormCountdownOverlay step={wormCountdownStep} arrival={wormGamePhase === 'spawning'} /></CaptureVisual>
            )}

            {/* ── Winner screen ── */}
            {wormGamePhase === 'solved' && !storyId && (
                <WinnerScreen
                    wormBodyTiles={wormBodyTiles}
                    wormLengthTiles={wormLengthTiles}
                    wormSessionOrbs={wormSessionOrbs}
                    parityPoints={parityPoints}
                    wormTimeAlive={wormTimeAlive}
                    wormHealedCount={wormHealedCount}
                    wormColor={wormColor}
                    formatTime={formatTime}
                    onRetry={onRetry}
                    onNewGame={onNewGame}
                />
            )}

            {/* ── Death screen ── */}
            {!combatMode && showDeathMenu && !isMinimized && (
                <DeathScreen
                    deathDetails={deathDetails}
                    wormTimeAlive={wormTimeAlive}
                    wormHealedCount={wormHealedCount}
                    wormTunnelCount={wormTunnelCount}
                    wormSessionOrbs={wormSessionOrbs}
                    formatTime={formatTime}
                    onRetry={onRetry}
                    onNewGame={onNewGame}
                    onExamine={() => setIsMinimized(true)}
                />
            )}
        </div>
    );
}
