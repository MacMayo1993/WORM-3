import * as THREE from 'three';
import { buildTunnelPathForTunnel } from '../worm/wormLogic.js';
import { makeTunnelPath, TUNNEL_MINI_FACE_R, tunnelDockWidth, tunnelRiderDockWidth } from '../utils/tunnelPath.js';
import { CORE_ZOOM_MAX } from './antipodalCore.js';
import { isTrefoilRoute } from '../utils/trefoilRoute.js';
import { RIDE_XRAY_EDGE, RIDE_XRAY_TINT } from './rideXray.js';

// Retain both docks and the centre even when the arms are very unequal.
// Extra shoulder samples keep the opening on the actual curved ride at 1–6x zoom.
const LEG_SAMPLES = [0, 24, 8, 8, 24];
export const CORE_PASSAGE_POINTS = 65;
// Bound the aperture diameter by the actual sticker width, including at zoom.
// Oblique exits stay centred on the route even when it crosses a tile seam.
export const coreOpeningRadius = (size, zoom = 1) => tunnelDockWidth(size) * zoom * .45;
// The ridden band plugs into that opening as the core swells: it widens with the
// hole (leaving a rim) instead of arriving as a sliver of the unzoomed tile, and
// stays within the aperture. Width only — the route never moves.
export const coreOpeningBandWidth = (size, zoom = 1) => coreOpeningRadius(size, zoom) * 2 * .85;
// Keep the exterior arms near the occupied route modestly wide as the core
// opens. Their sampled center section remains for rider alignment but is clipped
// from the mirror room, including reflections.
export const RIDDEN_TRACK_WIDTH = 0.18;
export const coreRiddenBandWidth = (size, zoom = 1) =>
  Math.min(Math.max(RIDDEN_TRACK_WIDTH, tunnelRiderDockWidth(size) * 1.5), coreOpeningBandWidth(size, zoom));
export const CORE_MIRROR_HALF = TUNNEL_MINI_FACE_R * 0.9;
// Maximum face extent after zooming about any dock. Outer throats are always
// beyond the core; omit them and crop long shoulders to this bounded region.
export const CORE_PASSAGE_EXTENT = TUNNEL_MINI_FACE_R * (2 * CORE_ZOOM_MAX - 1) + 0.02;
const sample = new THREE.Vector3();
const extent = point => Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z));
function cubicInto(out, path, leg, t) {
  const v = 1 - t;
  return out.copy(path.legA[leg]).multiplyScalar(v * v * v)
    .addScaledVector(path.legC1[leg], 3 * v * v * t)
    .addScaledVector(path.legC2[leg], 3 * v * t * t)
    .addScaledVector(path.legB[leg], t * t * t);
}
function shoulderLimit(path, leg) {
  const end = leg === 1 ? 0 : 1;
  const bound = CORE_PASSAGE_EXTENT + coreOpeningRadius(2, CORE_ZOOM_MAX);
  if (extent(cubicInto(sample, path, leg, end)) <= bound) return end;
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if ((extent(cubicInto(sample, path, leg, mid)) > bound) === (leg === 1)) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function makeCorePassage() {
  return {
    path: makeTunnelPath(), signature: '',
    uniforms: {
      uPassageOpen: { value: 0 },
      uSightRadius: { value: 0 },
      uSightStart: { value: new THREE.Vector3() },
      uSightEnd: { value: new THREE.Vector3() },
      uCoreRoomCenter: { value: new THREE.Vector3() },
      uCoreRoomHalf: { value: 0 },
      uCoreXray: { value: 0 },
      uCoreXrayHalf: { value: 0 },
      uPassageRadius: { value: coreOpeningRadius(3) },
      uPassagePoints: { value: Array.from({ length: CORE_PASSAGE_POINTS }, () => new THREE.Vector3()) }
    }
  };
}

export function updateCorePassage(passage, tunnel, size, expansion) {
  passage.uniforms.uPassageOpen.value = tunnel ? 1 : 0;
  passage.uniforms.uPassageRadius.value = coreOpeningRadius(size);
  if (!tunnel) return;
  const { entry: a, exit: b } = tunnel;
  const signature = `${isTrefoilRoute() ? 'trefoil' : 'core'}:${size}:${a.x},${a.y},${a.z},${a.dirKey}:${b.x},${b.y},${b.z},${b.dirKey}:${tunnel.padExpansion ?? expansion}:${tunnel.padHeight ?? 0}`;
  if (signature === passage.signature) {
    if (passage.path.route === 'trefoil') passage.uniforms.uPassageOpen.value = 0;
    return;
  }
  passage.signature = signature;
  const path = buildTunnelPathForTunnel(passage.path, tunnel, size, expansion);
  // A trefoil ride goes round the core: no opening, no mirror room. (Its legs
  // are not the cubics sampled below, either.)
  if (path.route === 'trefoil') { passage.uniforms.uPassageOpen.value = 0; return; }
  const points = passage.uniforms.uPassagePoints.value;
  const start = shoulderLimit(path, 1), end = shoulderLimit(path, 4);
  cubicInto(points[0], path, 1, start);
  let index = 1;
  for (let leg = 1; leg < LEG_SAMPLES.length; leg++) {
    const from = leg === 1 ? start : 0, to = leg === 4 ? end : 1;
    for (let i = 1; i <= LEG_SAMPLES[leg]; i++) {
      const t = i / LEG_SAMPLES[leg];
      // Concentrate crossing samples near the docks, where corner routes
      // glance past a side wall and a chord error magnifies in its plane.
      const fraction = leg === 2 || leg === 3 ? .5 - .5 * Math.cos(Math.PI * t) : t;
      cubicInto(points[index++], path, leg, from + (to - from) * fraction);
    }
  }
}

// Retain the live lens/head frame for passage inspection. Visibility is handled
// by the camera rails through the tile-sized opening, not a second sight bore.
export function updateCoreSightline(passage, camera, head, size) {
  const u = passage.uniforms;
  u.uSightRadius.value = head ? tunnelRiderDockWidth(size) * 0.55 : 0;
  if (head) {
    u.uSightStart.value.copy(camera);
    u.uSightEnd.value.copy(head);
  }
}

export const corePassageGLSL = `
uniform float uPassageOpen, uPassageRadius, uSightRadius;
uniform vec3 uSightStart, uSightEnd;
uniform vec3 uCoreRoomCenter;
uniform vec3 uPassagePoints[${CORE_PASSAGE_POINTS}];
float portalDistance(vec3 point) {
  if (uPassageOpen < 0.5) return 1000.0;
  // Slice the route in the wall's own plane. A distance-to-line bore would
  // make an oblique exit an ellipse wider than its tile.
  vec3 wall = abs(point - uCoreRoomCenter);
  vec3 axis = wall.x >= wall.y && wall.x >= wall.z ? vec3(1.0, 0.0, 0.0)
    : wall.y >= wall.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  float distanceSq = 1000000.0;
  for (int i = 0; i < ${CORE_PASSAGE_POINTS - 1}; i++) {
    vec3 edge = uPassagePoints[i + 1] - uPassagePoints[i];
    vec3 offset = point - uPassagePoints[i];
    float axial = dot(edge, axis);
    if (abs(axial) > 0.00000001) {
      float t = dot(offset, axis) / axial;
      if (t >= 0.0 && t <= 1.0) {
        vec3 radial = offset - t * edge;
        distanceSq = min(distanceSq, dot(radial, radial));
      }
    }
  }
  float bore = sqrt(distanceSq) - uPassageRadius;
  // A following lens must use the ridden aperture. The previous independent
  // sight cylinder punched a second opening and widened oblique holes across
  // neighboring tiles even after the route's radius had been reduced.
  return bore;
}
`;

// Hollow the plastic behind the mirrors, keeping the exterior shell intact.
// The mirrors use only corePassageGLSL so the room does not erase itself.
export const coreRoomCutoutGLSL = corePassageGLSL.replace('float portalDistance(', 'float boreDistance(') + `
uniform float uCoreRoomHalf;
float portalDistance(vec3 point) {
  float bore = boreDistance(point);
  if (uPassageOpen < 0.5 || uCoreRoomHalf <= 0.0) return bore;
  vec3 d = abs(point - uCoreRoomCenter) - vec3(uCoreRoomHalf);
  return min(bore, max(d.x, max(d.y, d.z)));
}
`;

 // Use the rendering camera so the internal mirror probe retains opaque walls.
export const coreXrayGLSL = `
uniform float uCoreXray, uCoreXrayHalf;
float coreXray(vec3 point) {
  if (uCoreXray <= 0.0 || uCoreXrayHalf <= 0.0) return 0.0;
  vec3 eye = cameraPosition - uCoreRoomCenter;
  vec3 a = abs(eye);
  if (max(a.x, max(a.y, a.z)) <= uCoreXrayHalf) return 0.0;
  vec3 radial = point - uCoreRoomCenter;
  float facing = abs(dot(radial, normalize(eye))) / max(length(radial), 0.00001);
  return uCoreXray * smoothstep(${RIDE_XRAY_EDGE[0]}, ${RIDE_XRAY_EDGE[1]}, facing);
}
bool coreXrayHides(vec3 point) {
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  vec2 lo = mod(cell, 2.0), hi = floor(cell * 0.5);
  float threshold = (4.0 * mod(2.0 * lo.x + 3.0 * lo.y, 4.0)
    + mod(2.0 * hi.x + 3.0 * hi.y, 4.0) + 0.5) / 16.0;
  return threshold < coreXray(point);
}
`;
const withCoreXray = source => source.replace('float portalDistance(', 'float corePhysicalDistance(')
  + coreXrayGLSL + `
float portalDistance(vec3 point) {
  if (coreXrayHides(point)) return -1.0;
  return corePhysicalDistance(point);
}
`;
export const coreGlassRoomGLSL = withCoreXray(coreRoomCutoutGLSL);
export const coreGlassMirrorGLSL = withCoreXray(corePassageGLSL);
export const coreGlassSurfaceGLSL = `gl_FragColor.rgb = mix(gl_FragColor.rgb,
  vec3(0.84, 0.95, 1.0), ${RIDE_XRAY_TINT} * coreXray(vPortalPosition));`;
