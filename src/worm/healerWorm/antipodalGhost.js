// src/worm/healerWorm/antipodalGhost.js
//
// The antipodal ghost: the played worm reflected through the cube's centre,
// p → −p, the map that glues every tile to its twin. It is drawn on the far
// side of the cube, so it shows in the twin camera (AntipodalPiP), which looks
// through the same centre from the antipode of the main camera. The reflection
// reverses handedness (it is the RP² identification, not a rotation), so the
// ghost is a mirror image: seen from its own side it turns left when you turn
// right.
//
// Nothing is modelled twice. Every mesh under the worm's group (body, face,
// hat, accessories) gets a proxy that shares its geometry and, for an
// InstancedMesh, its instance buffer and count, and is drawn with one
// translucent rim shader. The proxy takes its source's world matrix, reflected,
// in onBeforeRender, which three.js calls before it builds the model-view
// matrix and picks the winding from the determinant, so the ghost is exact on
// the frame it is drawn and its mirrored faces still cull the right way.
//
// It rides tunnels too. A ride runs from a tile to its twin, so on a solved
// cube the route is a diameter and its reflection is the same band reversed:
// the ghost dives into the far mouth as you dive into yours and the two heads
// meet at the core's centre. That puts it in front of the ride's lens, so a
// part whose centre comes within GHOST_NEAR_CULL of the camera is dropped whole
// (never sliced open by the near plane) and every fragment fades out inside
// GHOST_NEAR_FADE; from anywhere else (the chase camera, the twin camera) the
// ghost is far beyond both. On a scrambled cube or a trefoil ride the reflected
// route is the mirror of yours, not a band, and the ghost goes through walls.
// The mirror room's capture sees MIRROR_LAYER only, so the ghost is not in it.
//
// Render-only: nothing here reads or writes the sim. Proxies are never
// disposed: their geometry and instance buffers belong to the worm, and
// disposing an InstancedMesh frees its instance buffer on the GPU.

import * as THREE from 'three';

/** Whether the player wants the ghost (Pause → Settings → Ghost twin; on by default). */
export const ghostTwinOn = settings => settings?.wormGhostTwin !== false;

/** A ghost part whose centre is this close to the camera is not drawn at all. */
export const GHOST_NEAR_CULL = 0.2;
/** Ghost fragments fade in from the first distance to the second from the camera. */
export const GHOST_NEAR_FADE = [0.25, 0.7];

/** Meshes under the worm that are not the worm: the contact pool it casts on the tiles. */
export const GHOST_SKIP_NAMES = new Set(['worm-contact-shadow']);

// Pale spectral core with a near-white rim: the core reads on light faces, the
// rim on dark and saturated ones.
export const GHOST_CORE = '#4f9dff';
export const GHOST_RIM = '#f2fbff';

const VERTEX = /* glsl */ `
uniform float uNearCull;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vec4 local = vec4(position, 1.0);
  vec4 centre = vec4(0.0, 0.0, 0.0, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    centre = instanceMatrix * centre;
    n = mat3(instanceMatrix) * n;
  #endif
  vec4 mv = modelViewMatrix * local;
  vNormalV = normalMatrix * n;
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
  // A part on top of the lens (a tunnel ride's camera, with the ghost riding
  // the band towards it) is dropped whole: every vertex leaves the clip volume.
  if (length((modelViewMatrix * centre).xyz) < uNearCull) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uOpacity;
uniform vec2 uNearFade;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vec3 view = normalize(-vViewPos);
  // A part without normals reads as facing the lens: core only, no rim.
  vec3 n = dot(vNormalV, vNormalV) > 1e-8 ? normalize(vNormalV) : view;
  float rim = pow(1.0 - abs(dot(n, view)), 2.0);
  float nearFade = smoothstep(uNearFade.x, uNearFade.y, length(vViewPos));
  gl_FragColor = vec4(mix(uCore, uRim, rim), uOpacity * nearFade * mix(0.34, 0.92, rim));
  #include <colorspace_fragment>
}
`;

let materials = null;

/**
 * The ghost's two materials, made once and shared by every ghost for the app's
 * life (like the worm's other shared materials): one for plain meshes and one
 * for instanced ones, so a frame never switches one material's program between
 * the two. They share one uniforms object.
 */
export function ghostMaterials() {
  if (materials) return materials;
  const uniforms = {
    uCore: { value: new THREE.Color(GHOST_CORE) },
    uRim: { value: new THREE.Color(GHOST_RIM) },
    uOpacity: { value: 1 },
    uNearCull: { value: GHOST_NEAR_CULL },
    uNearFade: { value: new THREE.Vector2(...GHOST_NEAR_FADE) },
  };
  const make = name => new THREE.ShaderMaterial({
    name, uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, toneMapped: false, side: THREE.FrontSide,
  });
  materials = { mesh: make('worm-ghost'), instanced: make('worm-ghost-instanced'), uniforms };
  return materials;
}

/** Whether a mesh under the worm's group gets a ghost at all. */
export function ghostEligible(object) {
  if (!object.isMesh || object.isSkinnedMesh || object.userData?.noGhost || GHOST_SKIP_NAMES.has(object.name)) return false;
  const material = Array.isArray(object.material) ? object.material[0] : object.material;
  if (!material) return false;
  // Back-face ink hulls would draw a second, fatter ghost round their part, and
  // additive glows (the Glow Worm's halo) would draw as solid blobs.
  return material.side !== THREE.BackSide && material.blending !== THREE.AdditiveBlending;
}

const noRaycast = () => {};

// p → 2c − p: the point reflection through the cube's centre c.
function reflectionInto(out, centre) {
  return out.set(
    -1, 0, 0, 2 * centre.x,
    0, -1, 0, 2 * centre.y,
    0, 0, -1, 2 * centre.z,
    0, 0, 0, 1,
  );
}

/**
 * A ghost for one worm. `root` goes in the scene; call `sync(source, options)`
 * every frame before the render to follow the worm's group.
 */
export function createAntipodalGhost() {
  const { mesh: meshMaterial, instanced: instancedMaterial, uniforms } = ghostMaterials();
  const root = new THREE.Group();
  root.name = 'worm-antipodal-ghost';
  root.visible = false;
  // Keep three.js's per-frame matrix pass out of the ghost: it would reset each
  // proxy to the group's identity before the render list sorts by depth, and
  // the proxies' matrices are written at draw time anyway.
  root.matrixAutoUpdate = false;
  root.matrixWorldAutoUpdate = false;
  const reflect = reflectionInto(new THREE.Matrix4(), new THREE.Vector3());
  const proxies = new Map();
  let stamp = 0;

  function proxyFor(source) {
    let proxy = proxies.get(source);
    if (proxy) return proxy;
    if (source.isInstancedMesh) {
      proxy = new THREE.InstancedMesh(source.geometry, instancedMaterial, 0);
      proxy.instanceMatrix = source.instanceMatrix;
    } else {
      proxy = new THREE.Mesh(source.geometry, meshMaterial);
    }
    proxy.name = 'worm-ghost-part';
    proxy.matrixAutoUpdate = false;
    proxy.matrixWorldAutoUpdate = false;
    // Its world matrix is written at draw time, so there is nothing to cull against.
    proxy.frustumCulled = false;
    proxy.castShadow = false;
    proxy.receiveShadow = false;
    proxy.raycast = noRaycast;
    proxy.onBeforeRender = () => { proxy.matrixWorld.multiplyMatrices(reflect, source.matrixWorld); };
    proxies.set(source, proxy);
    root.add(proxy);
    return proxy;
  }

  // Walks the worm's group: every eligible mesh keeps a proxy, hidden or not,
  // so the run's warm-up (which compiles hidden objects while the board
  // scrambles) links the ghost's programs before play.
  function visit(object, shown) {
    const visible = shown && object.visible;
    if (ghostEligible(object)) {
      const proxy = proxyFor(object);
      proxy.userData.seen = stamp;
      proxy.renderOrder = object.renderOrder;
      const material = Array.isArray(object.material) ? object.material[0] : object.material;
      let on = visible && material.visible !== false && object.layers.isEnabled(0);
      if (object.isInstancedMesh) {
        proxy.count = object.count;
        if (proxy.instanceMatrix !== object.instanceMatrix) proxy.instanceMatrix = object.instanceMatrix;
        on = on && object.count > 0;
      } else if (proxy.geometry !== object.geometry) {
        proxy.geometry = object.geometry;
      }
      proxy.visible = on;
    }
    const children = object.children;
    for (let i = 0; i < children.length; i++) visit(children[i], visible);
  }

  function prune(proxy, source) {
    if (proxy.userData.seen === stamp) return;
    root.remove(proxy);
    proxies.delete(source);
  }

  return {
    root,
    proxies,
    /**
     * @param {THREE.Object3D|null} source the worm's group
     * @param {{ show?: boolean, opacity?: number, centre?: THREE.Vector3 }} options
     */
    sync(source, { show = true, opacity = 1, centre } = {}) {
      stamp++;
      if (source) visit(source, true);
      proxies.forEach(prune);
      if (centre) reflectionInto(reflect, centre);
      uniforms.uOpacity.value = opacity;
      root.visible = !!source && show && opacity > 0.01;
    },
    /** Drops every proxy. Shared geometry, buffers and materials stay alive. */
    dispose() {
      proxies.forEach(proxy => root.remove(proxy));
      proxies.clear();
    },
  };
}
