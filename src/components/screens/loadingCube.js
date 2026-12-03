// The loading cube's layout: the opening's black-plastic Rubik's cube (IntroScene)
// rebuilt from CSS 3D planes, so the loader never needs a WebGL context.
//
// The cube is three horizontal layers so the top one can twist on its own, as it
// clacks home when the opening cube lands. Each layer carries its four side
// strips (3 stickers each); the top layer adds its 3×3 cap, and the middle layer
// a black plastic cap that shows where the twisting top uncovers it. The bottom
// cap is left out: the cube is always seen from above, so it never faces the
// viewer.
//
// Every face is ONE painted image (plastic, glossy stickers and its shade, an SVG
// built here), not a grid of sticker elements: in a CSS 3D context each element is
// a composited layer, and a phone sorts and redraws every one of them each frame.
// The per-sticker build was ~220 layers a cube (plus a mask per face) and stuttered
// and flickered on Android; this is two layers a stickered face. A face's antipodal
// colours are its backing (`anti`), and its own colours (`own`) lie over them and
// squeeze shut to flip it, the way a flipped tile squeezes shut in the game.

import { ANTIPODAL_COLOR, RUBIKS_FACE_COLORS } from '../../utils/constants.js';
import { FALL } from './loadingWormhole.js';

// Face ids follow constants.js: front PZ red, left NX green, top PY white,
// back NZ orange, right PX blue, bottom NY yellow.
const SIDES = {
  front: { id: 1, normal: [0, 0, 1], across: [1, 0, 0], down: [0, 1, 0] },
  right: { id: 5, normal: [1, 0, 0], across: [0, 0, -1], down: [0, 1, 0] },
  back: { id: 4, normal: [0, 0, -1], across: [-1, 0, 0], down: [0, 1, 0] },
  left: { id: 2, normal: [-1, 0, 0], across: [0, 0, 1], down: [0, 1, 0] },
  top: { id: 3, normal: [0, -1, 0], across: [1, 0, 0], down: [0, 0, 1] },
  bottom: { id: 6, normal: [0, 1, 0], across: [1, 0, 0], down: [0, 0, -1] }
};

/**
 * How dark each face is under the light from the upper left (0 = fully lit).
 * Faces that never move are painted with their shade; the top layer's strips
 * carry theirs round with each half twist, so LoadingScene.css shades them live
 * (the same numbers, as `--wl-shade`).
 */
export const SHADE = { front: 0, right: 0.16, back: 0.34, left: 0.26, top: 0, bottom: 0.4 };

/** Side strips in the order the top layer carries them round: each twist moves a strip one place on. */
export const RING = ['front', 'right', 'back', 'left'];

// The cube sits at this yaw (CSS rotateY, degrees): front on the left, right on the right.
export const CUBE_YAW = -36;

/** How long the sticker flip wave takes to cross the cube, in seconds. */
export const WAVE_SPREAD = FALL.period / 3;

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * When the flip wave reaches a sticker: 0 at the top-left of the cube as seen,
 * 1 at the bottom-right — the order the opening's wave uses (introMotion.js).
 * `p` is the sticker centre in cubie units, CSS axes (y down, z to the viewer).
 */
export function waveOrder(p) {
  const yaw = (CUBE_YAW * Math.PI) / 180;
  const across = p[0] * Math.cos(yaw) + p[2] * Math.sin(yaw);
  const reach = 1.5 * (Math.abs(Math.cos(yaw)) + Math.abs(Math.sin(yaw)));
  return clamp01(((p[1] + 1.5) / 3) * 0.7 + ((across + reach) / (2 * reach)) * 0.3);
}

function stickersFor(side, row) {
  const { normal, across, down } = SIDES[side];
  const rows = row === null ? [0, 1, 2] : [1];
  const stickers = [];
  for (const j of rows) {
    for (let i = 0; i < 3; i++) {
      const p = [0, 1, 2].map((axis) => 1.5 * normal[axis] + (i - 1) * across[axis] + (j - 1) * down[axis]);
      // A strip takes its height from the layer it belongs to.
      if (row !== null) p[1] = row;
      stickers.push({ key: `${side}-${row ?? 'cap'}-${j}-${i}`, delay: +(waveOrder(p) * WAVE_SPREAD).toFixed(3) });
    }
  }
  return stickers;
}

// ── The painted faces ────────────────────────────────────────────────────────
// One cubie is a 40-unit cell: a rounded plastic square on a near-black seam,
// and on it a sticker inset to 84% with a round gloss spot and a soft sheen, as
// the opening's glossy classic stickers are lit.
const CELL = 40;
const STICKER = 33.6;
const INSET = (CELL - STICKER) / 2;
const DEFS =
  '<linearGradient id="p" x2="1" y2="1"><stop offset="0" stop-color="#2c2c31"/><stop offset="1" stop-color="#121214"/></linearGradient>' +
  '<radialGradient id="g" cx=".28" cy=".16" r=".72"><stop offset="0" stop-color="#fff" stop-opacity=".6"/>' +
  '<stop offset=".22" stop-color="#fff" stop-opacity=".6"/><stop offset=".64" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
  '<linearGradient id="s" x1=".37" x2=".63" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/>' +
  '<stop offset=".42" stop-color="#fff" stop-opacity="0"/><stop offset=".62" stop-color="#000" stop-opacity="0"/>' +
  '<stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient>';

/**
 * A face as a CSS `url()`: `cols` × `rows` cubies of black plastic, each with a
 * sticker of `color` (or bare plastic when it is null), darkened by `shade`.
 */
export function faceImage({ cols = 3, rows = 1, color = null, shade = 0 }) {
  const w = cols * CELL;
  const h = rows * CELL;
  const parts = [`<rect width="${w}" height="${h}" fill="#050506"/>`];
  const sticker = color
    ? `<g id="k"><rect width="${STICKER}" height="${STICKER}" rx="5.7" fill="${color}"/>` +
      `<rect width="${STICKER}" height="${STICKER}" rx="5.7" fill="url(#g)"/>` +
      `<rect width="${STICKER}" height="${STICKER}" rx="5.7" fill="url(#s)"/>` +
      `<rect x="2" y=".7" width="${STICKER - 4}" height="1.3" rx=".65" fill="#fff" fill-opacity=".5"/></g>`
    : '';
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      parts.push(`<rect x="${i * CELL + 1}" y="${j * CELL + 1}" width="38" height="38" rx="5" fill="url(#p)"/>`);
    }
  }
  let first = true;
  for (let j = 0; j < rows && color; j++) {
    for (let i = 0; i < cols; i++) {
      const at = `translate(${i * CELL + INSET} ${j * CELL + INSET})`;
      parts.push(first ? `<g transform="${at}">${sticker}</g>` : `<use href="#k" transform="${at}"/>`);
      first = false;
    }
  }
  if (shade > 0) parts.push(`<rect width="${w}" height="${h}" fill="#000" fill-opacity="${shade}"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs>${DEFS}</defs>${parts.join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

// `turns`: a strip of the twisting top layer, whose shade LoadingScene.css moves live.
function face(side, row, cap = false, turns = false) {
  const stickers = stickersFor(side, cap ? null : row);
  const color = SIDES[side].id;
  const antipode = ANTIPODAL_COLOR[color];
  const size = { cols: 3, rows: cap ? 3 : 1, shade: turns ? 0 : SHADE[side] };
  return {
    side,
    cap,
    color,
    antipode,
    stickers,
    // The whole face flips together, when the wave reaches its middle.
    delay: +mean(stickers.map((s) => s.delay)).toFixed(3),
    own: faceImage({ ...size, color: RUBIKS_FACE_COLORS[color] }),
    anti: faceImage({ ...size, color: RUBIKS_FACE_COLORS[antipode] })
  };
}

/** The black plastic cap the middle layer shows where the twisting top uncovers it. */
export const PLASTIC_CAP = faceImage({ rows: 3 });

/** The three layers, top to bottom, with every face and sticker they carry. */
export const LOADING_CUBE = [
  { key: 'top', row: -1, faces: [...RING.map((s) => face(s, -1, false, true)), face('top', -1, true)], plastic: [] },
  { key: 'mid', row: 0, faces: RING.map((s) => face(s, 0)), plastic: ['top'] },
  { key: 'bottom', row: 1, faces: RING.map((s) => face(s, 1)), plastic: [] }
];
