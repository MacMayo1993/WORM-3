import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { makeCorePassage, updateCorePassage, coreGlassRoomGLSL, coreGlassMirrorGLSL,
  coreGlassSurfaceGLSL, corePassageGLSL, coreRoomCutoutGLSL } from '../3d/corePassage.js';
import { withPortalCutout } from '../3d/portalCutout.js';
import { createCoreMirrorRoom } from '../3d/coreMirrorRoom.js';
import { setTunnelRouteMode, tunnelRoute } from '../utils/trefoilRoute.js';

describe('core ride glass', () => {
  it.each([2, 3, 4, 5, 6, 7])('keeps geometry and shader identity at size %i', size => {
    const passage = makeCorePassage();
    const u = passage.uniforms;
    const room = createCoreMirrorRoom(size, u);
    const material = withPortalCutout(new THREE.MeshStandardMaterial(), u,
      coreGlassRoomGLSL, 'core-glass-room', false, coreGlassSurfaceGLSL);
    const key = material.customProgramCacheKey(), version = material.version;
    const count = room.tiles.count;
    const matrices = room.tiles.instanceMatrix.array.slice();
    const shader = { uniforms: {}, vertexShader: 'void main() {}',
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' };
    material.onBeforeCompile(shader, {});
    for (const amount of [0, .25, 1, .5, 0]) {
      u.uCoreXray.value = amount;
      expect(shader.uniforms.uCoreXray.value).toBe(amount);
      expect(room.material.uniforms.uCoreXray.value).toBe(amount);
      expect(material.customProgramCacheKey()).toBe(key);
      expect(material.version).toBe(version);
      expect(room.tiles.count).toBe(count);
      expect(room.tiles.instanceMatrix.array).toEqual(matrices);
    }
    room.dispose(); material.dispose();
  });
  it.each([2, 3, 4, 5, 6, 7])('preserves route apertures for moved corner mouths at size %i', size => {
    const previous = tunnelRoute.mode;
    const n = size - 1;
    const passage = makeCorePassage();
    try {
      for (const [entry, exit] of [
        [{ x: 0, y: n, z: n, dirKey: 'PZ' }, { x: n, y: 0, z: 0, dirKey: 'NZ' }],
        [{ x: 0, y: 0, z: n, dirKey: 'PZ' }, { x: n, y: n, z: 0, dirKey: 'PY' }],
      ]) {
        const tunnel = { entry, exit, entryGridId: 'M1-1', exitGridId: 'M4-1' };
        setTunnelRouteMode('core');
        updateCorePassage(passage, tunnel, size, 0);
        expect(passage.uniforms.uPassageOpen.value).toBe(1);
        const points = passage.uniforms.uPassagePoints.value.map(p => p.toArray());
        passage.uniforms.uCoreXray.value = 1;
        updateCorePassage(passage, tunnel, size, 0);
        expect(passage.uniforms.uPassagePoints.value.map(p => p.toArray())).toEqual(points);
        setTunnelRouteMode('trefoil');
        updateCorePassage(passage, tunnel, size, 0);
        expect(passage.path.route).toBe('trefoil');
        expect(passage.uniforms.uPassageOpen.value).toBe(0);
        updateCorePassage(passage, tunnel, size, 0);
        expect(passage.uniforms.uPassageOpen.value).toBe(0);
      }
    } finally { setTunnelRouteMode(previous); }
  });
  it('keeps physical passage and room cutouts separate from the glass', () => {
    for (const [glass, physical] of [[coreGlassRoomGLSL, coreRoomCutoutGLSL],
      [coreGlassMirrorGLSL, corePassageGLSL]]) {
      expect(glass).toContain(physical.replace('float portalDistance(', 'float corePhysicalDistance('));
      expect(glass).toContain('return corePhysicalDistance(point);');
      expect(glass).toContain('cameraPosition - uCoreRoomCenter');
      expect(glass).toContain('<= uCoreXrayHalf) return 0.0');
      expect(glass).toContain('if (coreXrayHides(point)) return -1.0;');
    }
  });
});
