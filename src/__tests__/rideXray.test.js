import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RIDE_XRAY_FADE, rideXrayAmount, rideXrayTarget, stepRideXray } from '../3d/rideXray.js';
import { createExteriorPortals, exteriorPortalGLSL, exteriorPortalWarmupMaterial } from '../3d/exteriorPortals.js';

// A ride watched from outside the cube (steady or stationary camera) must show
// the crossing through the core: the outer shell turns to glass for the ride.

const ride = { active: true };
const idle = { active: false };
const worm = (wormCameraMode) => ({ wormHealerMode: true, settings: { wormCameraMode } });

describe('when the shell turns to glass', () => {
  it('only during a ride, and only for cameras that stay outside the cube', () => {
    expect(rideXrayTarget(worm('steady'), ride)).toBe(1);
    expect(rideXrayTarget(worm('stationary'), ride)).toBe(1);
    expect(rideXrayTarget(worm('steady'), idle)).toBe(0);
    // The ride camera goes inside the tunnel and keeps its own rules.
    expect(rideXrayTarget(worm('follow'), ride)).toBe(0);
    expect(rideXrayTarget(worm(undefined), ride)).toBe(0);
    expect(rideXrayTarget({ wormHealerMode: false, settings: { wormCameraMode: 'steady' } }, ride)).toBe(0);
  });

  it('fades in and out over RIDE_XRAY_FADE at any frame rate, without popping', () => {
    for (const fps of [30, 60, 120]) {
      let level = 0, frames = 0;
      while (level < 1) { level = stepRideXray(level, 1, 1 / fps); frames++; }
      expect(frames / fps).toBeCloseTo(RIDE_XRAY_FADE, 1);
      while (level > 0) level = stepRideXray(level, 0, 1 / fps);
      expect(level).toBe(0);
    }
    // A long frame (a tab switch) lands on the target rather than past it.
    expect(stepRideXray(0.2, 1, 5)).toBe(1);
    expect(stepRideXray(0.8, 0, 5)).toBe(0);
    expect(rideXrayAmount(0)).toBe(0);
    expect(rideXrayAmount(1)).toBe(1);
    expect(rideXrayAmount(0.1)).toBeLessThan(0.1); // eases in
  });
});

describe('the glass is part of the exterior patch, not a new look', () => {
  it('thins the shell through the bore discard and tints what it keeps', () => {
    expect(exteriorPortalGLSL).toMatch(/uniform float uExteriorXray;/);
    expect(exteriorPortalGLSL).toMatch(/if \(exteriorXrayHides\(point\)\) return -1\.0;/);
    // The dither runs before the bore's early-out, so it works with no tunnel open.
    expect(exteriorPortalGLSL.indexOf('exteriorXrayHides(point)')).toBeLessThan(exteriorPortalGLSL.indexOf('uExteriorOpen < 0.5'));
  });

  it('patches live and warm-up materials with the same source', () => {
    const shaderOf = (material) => {
      const shader = { uniforms: {}, vertexShader: 'void main() {}', fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' };
      material.onBeforeCompile(shader, {});
      return shader;
    };
    const portals = createExteriorPortals();
    const live = portals.materialFor(new THREE.MeshStandardMaterial());
    const warm = exteriorPortalWarmupMaterial(new THREE.MeshStandardMaterial());
    const a = shaderOf(live), b = shaderOf(warm);
    expect(a.fragmentShader).toBe(b.fragmentShader);
    expect(live.customProgramCacheKey()).toBe(warm.customProgramCacheKey());
    expect(a.fragmentShader).toMatch(/mix\(gl_FragColor\.rgb, vec3\(0\.84, 0\.95, 1\.0\)/);
    expect(Object.keys(b.uniforms)).toEqual(expect.arrayContaining(['uExteriorXray', 'uExteriorEye']));
    portals.dispose();
  });

  it('is driven by uniforms only: turning it on never changes a program', () => {
    const portals = createExteriorPortals();
    const material = portals.materialFor(new THREE.MeshStandardMaterial());
    const key = material.customProgramCacheKey();
    const version = material.version;
    portals.xray(0.7, new THREE.Vector3(3, 4, 5));
    expect(portals.uniforms.uExteriorXray.value).toBe(0.7);
    expect(portals.uniforms.uExteriorEye.value.toArray()).toEqual([3, 4, 5]);
    portals.xray(0, new THREE.Vector3(9, 9, 9));
    expect(portals.uniforms.uExteriorXray.value).toBe(0);
    expect(material.customProgramCacheKey()).toBe(key);
    expect(material.version).toBe(version);
    portals.dispose();
  });
});

// The shader's 4×4 threshold, written out: every level from 0 to 1 thins away
// exactly that share of a 4×4 block, so the glass fades evenly.
describe('the dither', () => {
  const bayer2 = (x, y) => (2 * x + 3 * y) % 4;
  const threshold = (x, y) => (4 * bayer2(x % 2, y % 2) + bayer2(Math.floor(x / 2), Math.floor(y / 2)) + 0.5) / 16;
  it('is a full 4×4 ordered dither', () => {
    const cells = [];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) cells.push(threshold(x, y));
    expect(new Set(cells.map((t) => Math.round(t * 16 - 0.5))).size).toBe(16);
    for (let k = 0; k <= 16; k++) expect(cells.filter((t) => t < k / 16).length).toBe(k);
  });
});
