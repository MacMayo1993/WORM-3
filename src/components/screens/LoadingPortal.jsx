// src/components/screens/LoadingPortal.jsx
/**
 * LoadingPortal — the loading screen's paper, and the two portals the cube falls
 * through, endlessly, like a pair of linked portals.
 *
 * Three full-screen 2D canvases (NOT WebGL: the app's single R3F canvas owns the
 * only WebGL context):
 *  - the paper: the opening's six-color graph paper — the same squares
 *    and breathing waves MenuPaperBackdrop's shader bends (utils/paperGrid.js) —
 *    dragged down into the mouth on the floor;
 *  - the portals, behind the cube: the spinning funnel in the paper (grid
 *    swirling in, sticker confetti falling through, a worm riding the vortex
 *    out of the throat and back), the same tunnel through the portal hanging
 *    above, and the far halves of their lips. The ceiling tunnel recedes upward
 *    from its shallow exit; its rim stays behind the emerging cube, while the entrance
 *    rim covers it as it sinks into the floor;
 *  - the floor portal's near lip and both glowing cut lines, over the cube.
 *
 * The portals sit wherever LoadingScene's `.wl-well` elements are, so the cube's
 * CSS fall, shadow and ripple always line up with them. Time is read from the
 * fall's own CSS animation, so both portals kick as the cube passes through even
 * when the cover mounts in a busy frame or the main thread stalls. The canvases
 * fade in over CSS stand-ins on their first drawn frame (`wl-ready`). The
 * RAF loop is torn down on unmount; reduced motion draws a still frame on a
 * flat, unmoving sheet.
 *
 * `playRef` holds the cover's play controller (loadingPlay.js): each frame it is
 * stepped first, then its dive and kick shape the drawing — a kick rings both
 * portals and gives the vortex an extra turn, and a dive brightens the vortex arms and winds the paper tighter.
 */

import React, { useEffect, useRef } from 'react';
import { RUBIKS_FACE_COLORS } from '../../utils/constants.js';
import { prefersReducedMotion } from '../../utils/device.js';
import { PAPER_GRID as P, TINTED_INK, isMajorLine, paperShiftX, paperShiftY } from '../../utils/paperGrid.js';
import {
  MOTE_COUNT,
  THROAT,
  WORM_SEGMENTS,
  FALL,
  EXIT_RIM_DEPTH,
  LOADING_START_PHASE,
  crossing,
  funnelLean,
  funnelPoint,
  funnelRadius,
  funnelSink,
  lensPaperPoint,
  mote,
  passPulse,
  passes,
  spinAngle,
  wormPose
} from './loadingWormhole.js';
import { introPaperTintInto } from '../intro/introPaper.js';
import { KICK, TILT } from './loadingPlay.js';

const TAU = Math.PI * 2;
const INK = '#26372d';
const DEEP = '#101729'; // the dark inset of the opening's tunnel mouths
const RIM_ORDER = [1, 4, 6, 2, 5, 3]; // red, orange, yellow, green, blue, white
const ARMS = 12;
const SWIRL = 2.6; // how far an arm winds between rim and throat, radians
const RIM = 0.045; // half the lip's width, as a fraction of the mouth
const STILL_TIME = 2.8; // the reduced-motion frame: between passes, worm half out
// These are decorative screen-size layers; a DPR-3 phone would otherwise
// repeatedly raster all three at four times the CSS pixel budget even at DPR 2.
const PORTAL_MAX_DPR = 1.5;
const PAPER_MAX_DPR = 1;
// The canvases draw together, 30–40 times a second (every other 60 Hz frame,
// every third or fourth at 120 Hz), so each drawn frame is ONE commit of the
// cover's layers and the frames between ask the main thread for nothing. The
// cube falls on the compositor at the display's own rate between them. Drawing
// the lips every frame and the paper on a clock of its own committed the whole
// cover on nearly every frame.
const CANVAS_INTERVAL = 22;
// After a canvas frame, how long to wait before asking for the next frame: the
// first vsync after it is a canvas frame (33 ms at 60 Hz, 25 ms at 120 Hz).
const CANVAS_IDLE = 18;
// The paper's waves are slow: it redraws on every other canvas frame, except
// while a pass or a dive is winding its grid into the mouth.
const PAPER_INTERVAL = 60;
const PAPER_BUSY = 0.1;
// The paper canvas overhangs the screen by this much (LoadingScene.css), so a
// tilt can slide it without showing an edge.
const PAPER_PAD = 16;

const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const FACE_RGB = Object.fromEntries(Object.entries(RUBIKS_FACE_COLORS).map(([id, hex]) => [id, rgbOf(hex)]));
const LINE_RGB = P.line.map((v) => Math.round(v * 255)).join(',');
const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
const shade = (rgb, k) => rgb.map((v) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)));
const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Walk from `start` to `end`, stepping finely through [fineStart, fineEnd]
// where the wormhole bends the lines and coarsely everywhere else.
function eachSample(start, end, fineStart, fineEnd, visit) {
  const coarse = 32;
  const fine = 7;
  for (let v = start; ; ) {
    visit(v);
    if (v >= end) return;
    v = Math.min(end, v + (v >= fineStart - coarse && v <= fineEnd ? fine : coarse));
  }
}

// ── The paper ────────────────────────────────────────────────────────────────
const paperTint = { r: 0, g: 0, b: 0 };
function drawPaper(ctx, W, H, t, motion, well, pulse, opacity, dpr, pad = 0, colorTime = t) {
  ctx.save();
  ctx.globalAlpha = opacity;
  // The shader's highlight is measured in uv, so its falloff stretches with the screen.
  ctx.translate(W * 0.5, H * 0.45);
  ctx.scale(W, H);
  const paper = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 0.65);
  introPaperTintInto(paperTint, colorTime, !motion);
  const color = [paperTint.r * 255, paperTint.g * 255, paperTint.b * 255];
  // Same dominant hue and 20–40% white light pool as the opening shader.
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    paper.addColorStop(u, rgba(shade(color, 0.4 - 0.2 * u * u * (3 - 2 * u)), 1));
  }
  ctx.fillStyle = paper;
  ctx.fillRect(-0.5 - pad / W, -0.45 - pad / H, 1 + (2 * pad) / W, 1 + (2 * pad) / H);
  ctx.restore();
  if (!well) return;

  // The paper sags toward the mouth: a soft ink shade that deepens at the rim.
  ctx.save();
  ctx.translate(well.cx, well.cy);
  ctx.scale(well.a, well.b);
  const sag = ctx.createRadialGradient(0, 0, 0.95, 0, 0, 1.8);
  sag.addColorStop(0, 'rgba(38,55,45,0.16)');
  sag.addColorStop(1, 'rgba(38,55,45,0)');
  ctx.fillStyle = sag;
  ctx.fillRect(-2.3, -2.3, 4.6, 4.6);
  ctx.restore();

  // The grid, bent by the backdrop's waves and then dragged into the mouth.
  const cell = H / P.rows;
  const slack = P.bend + P.drift + 1;
  const fineX = 2 * well.a;
  const fineY = 2 * well.b;
  const at = { x: 0, y: 0 };
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.ellipse(well.cx, well.cy, well.a, well.b, 0, 0, TAU);
  ctx.clip('evenodd');
  // Each line is inked in a deeper shade of the sheet (TINTED_INK, as the
  // opening shader does): a fixed grey vanished on most of the six colours.
  // Every fifth line is ruled heavier, in a path of its own.
  const ink = shade(color, 0.3).map((v) => Math.round(v * TINTED_INK.shade));
  for (const major of [false, true]) {
    ctx.beginPath();
    for (let n = Math.floor(-slack); n <= Math.ceil(W / cell + slack); n++) {
      if (isMajorLine(n) !== major) continue;
      const near = Math.abs(n * cell - well.cx) < fineX + slack * cell;
      let first = true;
      eachSample(-cell, H + cell, near ? well.cy - fineY : Infinity, well.cy + fineY, (y) => {
        const x = (n - motion * paperShiftX((H - y) / cell, t)) * cell;
        lensPaperPoint(well, x, y, pulse, at);
        if (first) ctx.moveTo(at.x, at.y);
        else ctx.lineTo(at.x, at.y);
        first = false;
      });
    }
    for (let m = Math.floor(-slack); m <= Math.ceil(H / cell + slack); m++) {
      if (isMajorLine(m) !== major) continue;
      const near = Math.abs(H - m * cell - well.cy) < fineY + slack * cell;
      let first = true;
      eachSample(-cell, W + cell, near ? well.cx - fineX : Infinity, well.cx + fineX, (x) => {
        const y = H - (m - motion * paperShiftY(x / cell, t)) * cell;
        lensPaperPoint(well, x, y, pulse, at);
        if (first) ctx.moveTo(at.x, at.y);
        else ctx.lineTo(at.x, at.y);
        first = false;
      });
    }
    // The shader's antialiased line covers about one device pixel; a fifth line about two.
    ctx.lineWidth = (major ? TINTED_INK.majorWidth : 1) / dpr;
    ctx.strokeStyle = rgba(ink, major ? TINTED_INK.major : TINTED_INK.minor);
    ctx.stroke();
  }
  ctx.restore();
}

// ── Sticker confetti ─────────────────────────────────────────────────────────
function drawMote(ctx, x, y, size, spin, rgb, alpha) {
  if (alpha <= 0.01 || size <= 0.4) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(1, 0.72); // lying on the paper, seen at the same slant as the mouth
  ctx.rotate(spin);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-size / 2, -size / 2, size, size, size * 0.24);
  else ctx.rect(-size / 2, -size / 2, size, size);
  ctx.fillStyle = rgba(rgb, 1);
  ctx.fill();
  ctx.lineWidth = Math.max(0.8, size * 0.12);
  ctx.strokeStyle = 'rgba(16,23,41,0.7)';
  ctx.stroke();
  ctx.restore();
}

function drawMotes(ctx, well, t, outside) {
  const at = {};
  for (let i = 0; i < MOTE_COUNT; i++) {
    const m = mote(i, t);
    if (m.outside !== outside) continue;
    const base = well.a * (0.034 + 0.018 * ((i * 0.37) % 1));
    if (outside) {
      drawMote(
        ctx,
        well.cx + Math.cos(m.angle) * m.rho * well.a,
        well.cy + Math.sin(m.angle) * m.rho * well.b,
        base,
        m.spin,
        FACE_RGB[m.color],
        m.alpha
      );
    } else {
      funnelPoint(well, m.s, m.angle, at);
      const fade = m.alpha * (1 - clamp01((m.s - 0.8) / 0.2));
      drawMote(ctx, at.x, at.y, base * at.r, m.spin, shade(FACE_RGB[m.color], -0.45 * m.s), fade);
    }
  }
}

// ── The worm riding the vortex ───────────────────────────────────────────────
function drawWorm(ctx, well, t) {
  const { colors, segments } = wormPose(t);
  if (segments[0].s >= 0.99) return;
  const head = FACE_RGB[colors[0]];
  const tail = FACE_RGB[colors[1]];
  const points = segments.map((seg) => funnelPoint(well, seg.s, seg.angle, {}));
  const radius = (j) => {
    const emerge = clamp01((1 - segments[j].s) / 0.1);
    return well.a * 0.058 * points[j].r * (1 - (0.4 * j) / WORM_SEGMENTS) * emerge;
  };
  for (let j = WORM_SEGMENTS - 1; j >= 0; j--) {
    const R = radius(j);
    if (R < 0.5) continue;
    const { x, y } = points[j];
    // Deeper segments sink into the throat's shadow.
    const body = shade(mixRgb(head, tail, j / (WORM_SEGMENTS - 1)), -0.5 * clamp01((segments[j].s - 0.5) / 0.5));
    const gloss = ctx.createRadialGradient(x - R * 0.35, y - R * 0.42, R * 0.08, x, y, R);
    gloss.addColorStop(0, rgba(shade(body, 0.6), 1));
    gloss.addColorStop(0.55, rgba(body, 1));
    gloss.addColorStop(1, rgba(shade(body, -0.35), 1));
    ctx.beginPath();
    ctx.arc(x, y, R, 0, TAU);
    ctx.fillStyle = gloss;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(16,23,41,0.5)';
    ctx.stroke();
  }
  // Eyes look the way the head is going, as on the opening's worms.
  const R = radius(0);
  if (R < 2) return;
  let dx = points[0].x - points[1].x;
  let dy = points[0].y - points[1].y;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  for (const side of [-1, 1]) {
    const ex = points[0].x - dy * side * R * 0.42 + dx * R * 0.3;
    const ey = points[0].y + dx * side * R * 0.42 + dy * R * 0.3 - R * 0.28;
    ctx.beginPath();
    ctx.arc(ex, ey, R * 0.34, 0, TAU);
    ctx.fillStyle = '#fffdf2';
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = DEEP;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex + dx * R * 0.13, ey + dy * R * 0.13, R * 0.17, 0, TAU);
    ctx.fillStyle = DEEP;
    ctx.fill();
  }
}

// ── The funnel ───────────────────────────────────────────────────────────────
// Both portals open onto the same tunnel. `traffic` adds what lives in the one
// on the paper: sticker confetti falling through and the worm.
function drawFunnel(ctx, well, t, spin, pulse, traffic = true, boost = 0) {
  const { cx, cy, a, b } = well;
  const throatX = cx + (well.lx || 0) * a;
  const throatY = cy + funnelSink(1) * b + (well.ly || 0) * b;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, a, b, 0, 0, TAU);
  ctx.clip();

  // The wall darkens as it falls away from the light toward the throat.
  ctx.save();
  ctx.translate(throatX, throatY);
  ctx.scale(1, b / a);
  const wall = ctx.createRadialGradient(0, 0, 0, 0, 0, a * 1.3);
  wall.addColorStop(0, DEEP);
  wall.addColorStop(THROAT * 0.8, DEEP);
  wall.addColorStop(0.4, '#2f3a44');
  wall.addColorStop(0.72, '#8f9486');
  wall.addColorStop(1, '#d9d3bf');
  ctx.fillStyle = wall;
  ctx.fillRect(-a * 1.4, -a * 3, a * 2.8, a * 6);
  ctx.restore();

  // The paper's grid carries on down the wall as rings and spiral arms.
  const at = {};
  for (let k = 1; k <= 7; k++) {
    const s = k / 8;
    const r = funnelRadius(s);
    ctx.beginPath();
    const lean = funnelLean(s);
    ctx.ellipse(cx + (well.lx || 0) * lean * a, cy + funnelSink(s) * b + (well.ly || 0) * lean * b, r * a, r * b, 0, 0, TAU);
    ctx.lineWidth = 1;
    ctx.strokeStyle = s < 0.45 ? `rgba(${LINE_RGB},0.55)` : `rgba(236,232,214,${0.1 + 0.18 * (1 - s)})`;
    ctx.stroke();
  }
  for (let i = 0; i < ARMS; i++) {
    const coloured = i % 2 === 0;
    const rgb = coloured ? FACE_RGB[RIM_ORDER[(i / 2) % RIM_ORDER.length]] : [236, 232, 214];
    const base = spin + (i * TAU) / ARMS;
    for (const [from, to, width] of [
      [0, 0.5, coloured ? 2.4 : 1.2],
      [0.5, 1, coloured ? 1.5 : 0.8]
    ]) {
      ctx.beginPath();
      for (let step = 0; step <= 12; step++) {
        const s = from + ((to - from) * step) / 12;
        funnelPoint(well, s, base + SWIRL * Math.pow(s, 1.2), at);
        if (step === 0) ctx.moveTo(at.x, at.y);
        else ctx.lineTo(at.x, at.y);
      }
      ctx.lineWidth = width * (a / 200) * (1 + 0.7 * boost);
      ctx.strokeStyle = rgba(rgb, coloured ? 0.85 : 0.3 + 0.35 * boost);
      ctx.stroke();
    }
  }

  if (traffic) drawMotes(ctx, well, t, false);

  // The throat, ringed in a new colour each time the cube passes, with a glint
  // of the far side — where everything that falls in comes out antipodal.
  const glow = FACE_RGB[RIM_ORDER[passes(t) % RIM_ORDER.length]];
  ctx.beginPath();
  ctx.ellipse(throatX, throatY, THROAT * a, THROAT * b, 0, 0, TAU);
  ctx.fillStyle = DEEP;
  ctx.fill();
  ctx.lineWidth = 2 + 2 * pulse;
  ctx.strokeStyle = rgba(glow, 0.6 + 0.4 * pulse);
  ctx.stroke();
  ctx.save();
  ctx.translate(throatX, throatY);
  ctx.scale(1, b / a);
  const far = ctx.createRadialGradient(0, 0, 0, 0, 0, THROAT * a * 0.8);
  far.addColorStop(0, rgba(shade(glow, 0.7), 0.55 + 0.4 * pulse));
  far.addColorStop(1, rgba(glow, 0));
  ctx.fillStyle = far;
  ctx.fillRect(-THROAT * a, -THROAT * a, THROAT * a * 2, THROAT * a * 2);
  ctx.restore();

  if (traffic) drawWorm(ctx, well, t);

  // The lip shades the top of the wall.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, b / a);
  const lip = ctx.createRadialGradient(0, 0, a * 0.78, 0, 0, a);
  lip.addColorStop(0, 'rgba(16,23,41,0)');
  lip.addColorStop(1, 'rgba(16,23,41,0.38)');
  ctx.fillStyle = lip;
  ctx.fillRect(-a, -a, a * 2, a * 2);
  ctx.restore();
  ctx.restore();
}

// ── The lip: a toy-bright ring of the six sticker colours, turning with the vortex.
// 'back' and 'front' name the far (upper) and near (lower) screen-space arcs.
// The exit draws both arcs behind the cube; only the entrance's near arc covers it.
function drawRim(ctx, well, spin, pulse, half) {
  const { cx, cy, a, b } = well;
  const outer = [a * (1 + RIM), b * (1 + RIM)];
  const inner = [a * (1 - RIM), b * (1 - RIM)];
  const pad = a * 0.2;
  ctx.save();
  ctx.beginPath();
  if (half === 'back') ctx.rect(cx - a - pad, cy - b - pad, 2 * (a + pad), b + pad);
  else ctx.rect(cx - a - pad, cy, 2 * (a + pad), b + pad);
  ctx.clip();
  const turn = spin * 0.4;
  const segments = RIM_ORDER.length * 2;
  for (let k = 0; k < segments; k++) {
    const from = turn + (k * TAU) / segments;
    const to = from + TAU / segments + 0.004;
    ctx.beginPath();
    ctx.ellipse(cx, cy, outer[0], outer[1], 0, from, to);
    ctx.ellipse(cx, cy, inner[0], inner[1], 0, to, from, true);
    ctx.closePath();
    ctx.fillStyle = RUBIKS_FACE_COLORS[RIM_ORDER[k % RIM_ORDER.length]];
    ctx.fill();
  }
  // Gloss along the top of the lip, flaring as the cube passes through.
  ctx.beginPath();
  ctx.ellipse(cx, cy - RIM * b * 0.25, a, b, 0, 0, TAU);
  ctx.lineWidth = Math.max(1.5, RIM * b * 0.7);
  ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.45 * pulse})`;
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  for (const [rx, ry] of [outer, inner]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

// A kick's shockwave: a ring in the next rim colour racing out from the lip.
function drawKickRing(ctx, well, since, kicks) {
  const u = since / KICK.ring;
  if (u < 0 || u >= 1) return;
  const { cx, cy, a, b } = well;
  const grow = 1 + RIM + 0.85 * (1 - (1 - u) * (1 - u));
  ctx.beginPath();
  ctx.ellipse(cx, cy, a * grow, b * grow, 0, 0, TAU);
  ctx.lineWidth = Math.max(1, 5 * (1 - u));
  ctx.strokeStyle = rgba(FACE_RGB[RIM_ORDER[kicks % RIM_ORDER.length]], 0.9 * (1 - u));
  ctx.stroke();
}

// The portal's surface where the cube breaks it: the front half of the flat
// ellipse the shaft is clipped on (shaftClipPath), lit while the cube is half
// through, brightest at the middle and fading toward the rim. Drawn over the
// cube, so the cut edge reads as a glowing membrane, not a hard crop.
function drawMembrane(ctx, well, cutPx, strength) {
  if (strength <= 0.01 || cutPx <= 0) return;
  const { cx, cy, a } = well;
  const glow = ctx.createLinearGradient(cx - a, 0, cx + a, 0);
  glow.addColorStop(0, 'rgba(255,253,242,0)');
  glow.addColorStop(0.5, `rgba(255,253,242,${0.95 * strength})`);
  glow.addColorStop(1, 'rgba(255,253,242,0)');
  const halo = ctx.createLinearGradient(cx - a, 0, cx + a, 0);
  halo.addColorStop(0, 'rgba(120,214,255,0)');
  halo.addColorStop(0.5, `rgba(120,214,255,${0.58 * strength})`);
  halo.addColorStop(1, 'rgba(120,214,255,0)');
  for (const [style, width] of [
    [halo, 7],
    [glow, 2]
  ]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, a, cutPx, 0, 0, Math.PI);
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.stroke();
  }
}

// The fall's CSS animation, whose clock the portals keep. Null where the
// browser has no Web Animations API or the fall does not run (reduced motion).
function fallAnimation(el) {
  const list = el?.getAnimations?.();
  return list?.find((a) => a.animationName === 'wl-fall') ?? null;
}

// The portal above the cube hangs in the air: a soft light round it lifts it
// off the paper, brightening as the cube comes through.
function drawHalo(ctx, well, pulse) {
  const { cx, cy, a, b } = well;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(a, b);
  const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, 1.55);
  halo.addColorStop(0, `rgba(255,253,242,${0.75 + 0.25 * pulse})`);
  halo.addColorStop(1, 'rgba(255,253,242,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-1.6, -1.6, 3.2, 3.2);
  ctx.restore();
}

export default function LoadingPortal({ sceneRef, fallRef, wellRef, topRef, playRef, translucent = false, children = null }) {
  const paperRef = useRef(null);
  const vortexRef = useRef(null);
  const frontRef = useRef(null);

  useEffect(() => {
    const paperCanvas = paperRef.current;
    const canvas = vortexRef.current;
    const frontCanvas = frontRef.current;
    const paper = paperCanvas?.getContext('2d');
    const ctx = canvas?.getContext('2d');
    const front = frontCanvas?.getContext('2d');
    // On the first drawn frame the canvases fade in over the CSS stand-in
    // portals (LoadingScene.css). The cube never waits for this: it is already
    // falling on the compositor. Without a 2D context the stand-ins stay.
    let revealed = false;
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      for (const el of [sceneRef?.current, paperCanvas, canvas, frontCanvas]) el?.classList.add('wl-ready');
    };
    if (!paper || !ctx || !front) return undefined;
    const reduced = prefersReducedMotion();
    const mountedAt = performance.now();
    let fall = null;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let paperDpr = 1;
    let raf = 0;
    let paperAt = -Infinity;
    let drawnAt = -Infinity;
    let cubePx = 0; // the cube's size, for the depth of the portals' cut
    const paperWell = { cx: 0, cy: 0, a: 1, b: 1 };
    let paperKey = '';
    let top = null;
    let well = null;

    const measure = (ref, box) => {
      const rect = ref?.current?.getBoundingClientRect();
      if (!rect?.width) return null;
      return { cx: rect.left - box.left + rect.width / 2, cy: rect.top - box.top + rect.height / 2, a: rect.width / 2, b: rect.height / 2 };
    };

    const draw = (t, now) => {
      if (!W || !H) return false;
      const play = playRef?.current;
      play?.frame(t, now);
      // The tilt: the portals' canvases slide with the scene (so the mouths stay
      // on the shaft's cut lines), the paper slides less, and the throats lean
      // the other way inside their mouths. The canvas and scene move together,
      // so their cached relative bounds stay valid.
      const tx = play?.tiltX ?? 0;
      const ty = play?.tiltY ?? 0;
      if (play?.tiltMoved) {
        const near = tx || ty ? `translate3d(${(-tx * TILT.near).toFixed(2)}px, ${(-ty * TILT.near).toFixed(2)}px, 0)` : '';
        canvas.style.transform = near;
        frontCanvas.style.transform = near;
        paperCanvas.style.transform = tx || ty ? `translate3d(${(-tx * TILT.far).toFixed(2)}px, ${(-ty * TILT.far).toFixed(2)}px, 0)` : '';
      }
      // Keep the canvas mouths the same size as the CSS stand-ins and shaft
      // cuts from their first frame. Springing only the canvases open made the
      // first fall visibly pass through a moving, mismatched portal.
      const kick = play?.kick ?? 0;
      const boost = Math.max(play?.warp ?? 0, kick);
      const pulse = reduced ? 0 : Math.max(passPulse(t), kick);
      for (const mouth of [top, well]) {
        if (!mouth) continue;
        mouth.lx = tx * TILT.lean;
        mouth.ly = ty * TILT.lean;
      }
      // Everything below is drawn on the canvases' own cadence.
      if (!reduced && now - drawnAt < CANVAS_INTERVAL) return false;
      drawnAt = now;
      // Where the floor mouth sits on the paper, which slides less than the portals.
      // Only a resize redraws the paper out of turn: a lean is picked up on its
      // next frame, so a phone's tilt never redraws it every frame.
      let lens = null;
      if (well) {
        lens = paperWell;
        lens.cx = well.cx - tx * (TILT.near - TILT.far);
        lens.cy = well.cy - ty * (TILT.near - TILT.far);
        lens.a = well.a;
        lens.b = well.b;
      }
      const key = well ? `${Math.round(well.cx)},${Math.round(well.cy)},${Math.round(well.a)}` : '';
      const wind = Math.max(pulse, 0.8 * boost);
      if (key !== paperKey || wind > PAPER_BUSY || now - paperAt >= PAPER_INTERVAL) {
        paper.setTransform(paperDpr, 0, 0, paperDpr, PAPER_PAD * paperDpr, PAPER_PAD * paperDpr);
        paper.clearRect(-PAPER_PAD, -PAPER_PAD, W + 2 * PAPER_PAD, H + 2 * PAPER_PAD);
        drawPaper(paper, W, H, t, reduced ? 0 : 1, lens, wind, translucent ? 0.84 : 1, paperDpr, PAPER_PAD, (now - mountedAt) / 1000);
        paperAt = now;
        paperKey = key;
      }
      const spin = spinAngle(t) + (play?.spin ?? 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const kickSince = play?.kickSince ?? Infinity;
      // Behind the cube: both tunnels and their far lips. The cube is seen
      // from above, so it falls in front of each mouth's far side.
      if (top) {
        drawHalo(ctx, top, pulse);
        drawKickRing(ctx, top, kickSince, play?.kicks ?? 0);
        // The ceiling tunnel recedes UP from its exit, not down like the floor.
        ctx.save();
        ctx.translate(0, top.cy * 2);
        ctx.scale(1, -1);
        drawFunnel(ctx, top, t, spin, pulse, false, boost);
        ctx.restore();
        drawRim(ctx, top, spin, pulse, 'back');
        drawRim(ctx, top, spin, pulse, 'front');
      }
      if (well) {
        drawKickRing(ctx, well, kickSince, play?.kicks ?? 0);
        drawFunnel(ctx, well, t, spin, pulse, true, boost);
        drawRim(ctx, well, spin, pulse, 'back');
        drawMotes(ctx, well, t, true);
      }
      // The upper rim must stay BEHIND the exiting cube. Only the floor's
      // near lip covers it; both cut lines can glow over the breaking surface.
      front.setTransform(dpr, 0, 0, dpr, 0, 0);
      front.clearRect(0, 0, W, H);
      if (well) drawRim(front, well, spin, pulse, 'front');
      if (!reduced) {
        if (!cubePx) cubePx = fallRef?.current?.offsetHeight ?? 0;
        const through = crossing(t);
        if (top) drawMembrane(front, top, cubePx * FALL.cut, through);
        if (well && t >= FALL.period) drawMembrane(front, well, cubePx * FALL.cut, through);
      }
      reveal();
      return true;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      // Read layout on resize/font changes, never after writing tilt transforms
      // in every animation frame. Cube and canvases translate by the same amount.
      top = measure(topRef, rect);
      well = measure(wellRef, rect);
      drawnAt = -Infinity;
      cubePx = fallRef?.current?.offsetHeight ?? 0;
      // The upper lip is behind the cube and extends past the interior cut,
      // so the first exposed stickers overlap the opening instead of sliding
      // out below the silhouette of the portal.
      if (top && cubePx) top.b = Math.min(top.b, cubePx * EXIT_RIM_DEPTH);
      const deviceDpr = window.devicePixelRatio || 1;
      const nextDpr = Math.min(PORTAL_MAX_DPR, deviceDpr);
      const nextPaperDpr = Math.min(PAPER_MAX_DPR, deviceDpr);
      if (W === rect.width && H === rect.height && dpr === nextDpr && paperDpr === nextPaperDpr) {
        paperKey = null;
        if (reduced) draw(STILL_TIME, performance.now());
        return;
      }
      dpr = nextDpr;
      paperDpr = nextPaperDpr;
      W = rect.width;
      H = rect.height;
      for (const layer of [canvas, frontCanvas]) {
        layer.width = Math.max(1, Math.round(W * dpr));
        layer.height = Math.max(1, Math.round(H * dpr));
      }
      paperCanvas.width = Math.max(1, Math.round((W + 2 * PAPER_PAD) * paperDpr));
      paperCanvas.height = Math.max(1, Math.round((H + 2 * PAPER_PAD) * paperDpr));
      paperKey = null; // resizing blanked the paper
      if (reduced) draw(STILL_TIME, performance.now());
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(canvas);
    if (sceneRef?.current) observer?.observe(sceneRef.current);
    document.fonts?.addEventListener?.('loadingdone', resize);
    if (!observer) window.addEventListener('resize', resize);

    let still = 0;
    let timer = 0;
    if (reduced) {
      // One still frame, redrawn now and then in case late webfonts move the wells.
      still = window.setInterval(() => draw(STILL_TIME, performance.now()), 500);
    } else {
      // Ask the browser for a frame only when the canvases will draw in it, or
      // every frame while the view is leaning (the slide is written per frame).
      // Every frame a page asks for, the browser restyles each running CSS
      // animation on the main thread and commits the cover's layers, even ones
      // running on the compositor: asked for on every vsync, that was the whole
      // cover's worth of work 60 or 120 times a second, on frames that drew
      // nothing. Between canvas frames the cube still falls at the display's rate.
      const frame = (now) => {
        let drew = false;
        if (!document.hidden) {
          fall ??= fallAnimation(fallRef?.current);
          const ms = fall?.currentTime;
          // CSSAnimation.currentTime does not include its negative start delay.
          drew = draw((typeof ms === 'number' ? ms : now - mountedAt) / 1000 + LOADING_START_PHASE, now);
        }
        if (!drew || playRef?.current?.tiltMoved) raf = requestAnimationFrame(frame);
        else
          timer = window.setTimeout(() => {
            timer = 0;
            raf = requestAnimationFrame(frame);
          }, CANVAS_IDLE);
      };
      raf = requestAnimationFrame(frame);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.clearInterval(still);
      observer?.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', resize);
      if (!observer) window.removeEventListener('resize', resize);
    };
  }, [sceneRef, fallRef, wellRef, topRef, playRef, translucent]);

  return (
    <>
      <canvas ref={paperRef} className="wl-backdrop wl-live wl-paper" aria-hidden="true" />
      {/* Drawn on the paper, under the portals: the tunnel and the far stickers. */}
      {children}
      <canvas ref={vortexRef} className="wl-backdrop wl-live" aria-hidden="true" />
      <canvas ref={frontRef} className="wl-backdrop wl-live wl-portal-lips" aria-hidden="true" />
    </>
  );
}
