import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { createAntipodalGhost, ghostEligible, ghostMaterials, ghostTwinOn, GHOST_NEAR_CULL, GHOST_NEAR_FADE } from '../worm/healerWorm/antipodalGhost.js';
import { DEFAULT_SETTINGS } from '../utils/colorSchemes.js';

const box = () => new THREE.BoxGeometry(0.2, 0.2, 0.2);
const solid = () => new THREE.MeshStandardMaterial();

// A worm-shaped group: an instanced body, a head mesh inside a face group, and
// the parts the ghost must leave alone.
function wormGroup() {
  const group = new THREE.Group();
  const body = new THREE.InstancedMesh(box(), solid(), 8);
  body.count = 5;
  const face = new THREE.Group();
  face.position.set(0, 0, 1.5);
  const head = new THREE.Mesh(box(), solid());
  head.position.set(0.25, 0.5, 0);
  face.add(head);
  const shadow = new THREE.InstancedMesh(box(), solid(), 4);
  shadow.name = 'worm-contact-shadow';
  const hull = new THREE.Mesh(box(), new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
  const halo = new THREE.InstancedMesh(box(), new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending }), 4);
  group.add(body, face, shadow, hull, halo);
  group.updateMatrixWorld(true);
  return { group, body, face, head, shadow, hull, halo };
}

const drawn = proxy => { proxy.onBeforeRender(); return proxy; };

describe('the antipodal ghost', () => {
  it('ghosts the worm itself and not its shadow, ink hulls or additive glows', () => {
    const { group, body, head, shadow, hull, halo } = wormGroup();
    expect([body, head].every(ghostEligible)).toBe(true);
    expect([shadow, hull, halo].some(ghostEligible)).toBe(false);
    const ghost = createAntipodalGhost();
    ghost.sync(group);
    expect([...ghost.proxies.keys()]).toEqual([body, head]);
    expect(ghost.root.children).toHaveLength(2);
  });

  it('draws each part at its antipode: reflected through the centre, so a mirror image', () => {
    const { group, head } = wormGroup();
    const ghost = createAntipodalGhost();
    ghost.sync(group);
    const proxy = drawn(ghost.proxies.get(head));
    const at = new THREE.Vector3().setFromMatrixPosition(proxy.matrixWorld);
    expect(at.toArray()).toEqual([-0.25, -0.5, -1.5]);
    // Handedness flips (det −1), which three.js reads to flip the winding.
    expect(proxy.matrixWorld.determinant()).toBeCloseTo(-1);
    // A later move of the worm is picked up when the proxy is next drawn.
    head.position.x = 1;
    group.updateMatrixWorld(true);
    expect(new THREE.Vector3().setFromMatrixPosition(drawn(proxy).matrixWorld).x).toBe(-1);
    // A cube centred elsewhere reflects through that centre.
    ghost.sync(group, { centre: new THREE.Vector3(1, 0, 0) });
    expect(new THREE.Vector3().setFromMatrixPosition(drawn(proxy).matrixWorld).toArray()).toEqual([1, -0.5, -1.5]);
  });

  it('shares the worm\'s geometry and instance buffer instead of copying them', () => {
    const { group, body, head } = wormGroup();
    const ghost = createAntipodalGhost();
    ghost.sync(group);
    const proxy = ghost.proxies.get(body);
    expect(proxy.isInstancedMesh).toBe(true);
    expect(proxy.geometry).toBe(body.geometry);
    expect(proxy.instanceMatrix).toBe(body.instanceMatrix);
    expect(proxy.count).toBe(5);
    body.count = 7;
    ghost.sync(group);
    expect(proxy.count).toBe(7);
    expect(ghost.proxies.get(head).geometry).toBe(head.geometry);
    // One material per kind of mesh, so no material switches program per draw.
    expect(proxy.material).toBe(ghostMaterials().instanced);
    expect(ghost.proxies.get(head).material).toBe(ghostMaterials().mesh);
  });

  it('applies the instance matrix in its own vertex shader', () => {
    const { instanced } = ghostMaterials();
    expect(instanced.vertexShader).toMatch(/instanceMatrix \* local/);
    expect(instanced.transparent).toBe(true);
    expect(instanced.depthWrite).toBe(false);
  });

  it('shows only what the worm shows, and only while it is wanted', () => {
    const { group, body, face, head } = wormGroup();
    const ghost = createAntipodalGhost();
    ghost.sync(group);
    expect(ghost.root.visible).toBe(true);
    face.visible = false;
    body.count = 0;
    ghost.sync(group);
    expect(ghost.proxies.get(head).visible).toBe(false);
    expect(ghost.proxies.get(body).visible).toBe(false);
    face.visible = true;
    head.material.visible = false;
    ghost.sync(group);
    expect(ghost.proxies.get(head).visible).toBe(false);
    // Hidden by the setting, faded with the fall, absent without a worm.
    ghost.sync(group, { show: false });
    expect(ghost.root.visible).toBe(false);
    ghost.sync(group, { opacity: 0 });
    expect(ghost.root.visible).toBe(false);
    ghost.sync(group, { opacity: 0.4 });
    expect(ghost.root.visible).toBe(true);
    expect(ghostMaterials().uniforms.uOpacity.value).toBe(0.4);
    ghost.sync(null);
    expect(ghost.root.visible).toBe(false);
  });

  it('keeps proxies for a hidden worm, so the run\'s warm-up compiles them before play', () => {
    const { group, body, head } = wormGroup();
    group.visible = false;
    const ghost = createAntipodalGhost();
    ghost.sync(group, { show: false });
    expect(ghost.proxies.size).toBe(2);
    expect(ghost.root.children.map(child => child.material)).toEqual([ghostMaterials().instanced, ghostMaterials().mesh]);
    expect([body, head].every(part => ghost.proxies.get(part).visible === false)).toBe(true);
  });

  it('drops a part the worm drops, and never disposes what it shares', () => {
    const { group, body, head } = wormGroup();
    const ghost = createAntipodalGhost();
    ghost.sync(group);
    const proxy = ghost.proxies.get(head);
    const geometryDispose = vi.spyOn(head.geometry, 'dispose');
    const proxyDispose = vi.spyOn(ghost.proxies.get(body), 'dispose');
    head.parent.remove(head);
    ghost.sync(group);
    expect(ghost.proxies.has(head)).toBe(false);
    expect(ghost.root.children).not.toContain(proxy);
    ghost.dispose();
    expect(ghost.root.children).toHaveLength(0);
    expect(geometryDispose).not.toHaveBeenCalled();
    expect(proxyDispose).not.toHaveBeenCalled();
  });

  it('is on by default and off when the player turns it off', () => {
    expect(ghostTwinOn(DEFAULT_SETTINGS)).toBe(true);
    expect(ghostTwinOn(undefined)).toBe(true);
    expect(ghostTwinOn({ wormGhostTwin: false })).toBe(false);
  });

  it('rides tunnels without filling the ride\'s lens', () => {
    // A solved cube's ride is a diameter, and the ghost rides it the other way:
    // a head diving down the z axis reflects to one coming up it from the far side.
    const { group, head } = wormGroup();
    head.position.set(0, 0, -0.75); // the face group is at z 1.5: the head is at z 0.75, inside the cube
    group.updateMatrixWorld(true);
    const ghost = createAntipodalGhost();
    ghost.sync(group);
    const at = new THREE.Vector3().setFromMatrixPosition(drawn(ghost.proxies.get(head)).matrixWorld);
    expect(at.distanceTo(new THREE.Vector3(0, 0, -0.75))).toBeCloseTo(0);
    // Nothing in the ghost asks which phase the worm is in.
    const component = fs.readFileSync('src/worm/healerWorm/AntipodalGhost.jsx', 'utf8');
    expect(component).not.toMatch(/phase/i);
    // Close to the camera a part is dropped whole and its fragments fade out;
    // the chase and twin cameras are several units away, past both.
    const { mesh, instanced, uniforms } = ghostMaterials();
    for (const material of [mesh, instanced]) {
      expect(material.vertexShader).toMatch(/centre = instanceMatrix \* centre/);
      expect(material.vertexShader).toMatch(/< uNearCull\) gl_Position = vec4\(2\.0, 2\.0, 2\.0, 1\.0\)/);
      expect(material.fragmentShader).toMatch(/smoothstep\(uNearFade\.x, uNearFade\.y, length\(vViewPos\)\)/);
    }
    expect(uniforms.uNearCull.value).toBe(GHOST_NEAR_CULL);
    expect(uniforms.uNearFade.value.toArray()).toEqual(GHOST_NEAR_FADE);
    // A ghost bead (radius under 0.15) is gone before its surface reaches the
    // lens, and fully faded in well inside a 3×3 cube's half-width.
    expect(GHOST_NEAR_CULL).toBeGreaterThan(0.15);
    expect(GHOST_NEAR_FADE[0]).toBeGreaterThanOrEqual(GHOST_NEAR_CULL);
    expect(GHOST_NEAR_FADE[1]).toBeLessThan(1.5);
  });
});
