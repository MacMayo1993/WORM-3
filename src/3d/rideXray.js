// src/3d/rideXray.js
// Glass during a ride for cameras that stay outside the cube. The steady and
// stationary WORM cameras watch a tunnel ride from outside, and the worm's route
// runs through the core at the centre, so the outer cube hid the whole crossing.
// While such a ride is under way the outer shell turns to glass: its near half
// thins away with a fine ordered dither and takes a pale glass tint, strongest
// where it faces the camera and none at the silhouette, so the cube keeps its
// outline while the core and the worm show through it.
//
// It is a uniform on the exterior portal patch every outer surface already
// wears (exteriorPortals.js), not a swap to the Glass view: switching the view
// re-renders every cubie and links new programs, which is the stutter a ride
// must never cause. The ride camera keeps its own rules (it rides inside).
import { usesWormRideCamera } from '../worm/wormCameraMode.js';

export const RIDE_XRAY_FADE = 0.35; // seconds to turn to glass or back
export const RIDE_XRAY_MAX = 0.82; // the most of a facing surface thinned away
export const RIDE_XRAY_EDGE = [0.04, 0.42]; // facing range over which it ramps in (0 at the silhouette)
export const RIDE_XRAY_TINT = 0.32; // how far a kept fragment is tinted toward glass

export const rideXrayTarget = (state, tunnel) =>
  state.wormHealerMode && tunnel.active && !usesWormRideCamera(state.settings) ? 1 : 0;

/** Move the fade toward its target at a steady rate; returns the new level. */
export function stepRideXray(level, target, delta) {
  const step = Math.max(0, delta) / RIDE_XRAY_FADE;
  return target > level ? Math.min(target, level + step) : Math.max(target, level - step);
}

/** The level the shader sees: eased, so the glass neither pops in nor out. */
export const rideXrayAmount = (level) => level * level * (3 - 2 * level);
