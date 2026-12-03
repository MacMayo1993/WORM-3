// Cut the material itself, including the plastic behind a sticker. No render
// targets, stencil passes, or opaque discs covering the opening.
const MAIN = /void\s+main\s*\(\s*(?:void)?\s*\)/;
const vertex = source => `varying vec3 vPortalPosition;
${source.replace(MAIN, 'void portalVertexMain()')}
void main() {
  portalVertexMain();
  vec4 portalPosition = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    portalPosition = instanceMatrix * portalPosition;
  #endif
  vPortalPosition = (modelMatrix * portalPosition).xyz;
}`;

// `surface` is GLSL run after the surface's own colour is written (it may read
// vPortalPosition and change gl_FragColor).
export function withPortalCutout(material, uniforms, distanceGLSL, key, rim = false, surface = '') {
  if (material.userData.portalCutout === uniforms) return material;
  const patch = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = vertex(shader.vertexShader);
    shader.fragmentShader = `varying vec3 vPortalPosition;
${distanceGLSL}
${shader.fragmentShader.replace(MAIN, 'void portalSurfaceMain()')}
void main() {
  float portalGap = portalDistance(vPortalPosition);
  if (portalGap < 0.0) discard;
  portalSurfaceMain();
  ${rim === 'pearl' ? `
  // Light the exposed tile/plastic edge itself. The bore still discards
  // above, so there is no opaque white disc to fly through.
  float pearl = 1.0 - smoothstep(0.0, 0.14, portalGap);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.93, 0.97, 1.0), pearl * 0.96);
  ` : rim ? 'gl_FragColor.rgb += vec3(0.28, 0.55, 0.65) * (1.0 - smoothstep(0.0, 0.012, portalGap));' : ''}
  ${surface}
}`;
  };
  if (material.isShaderMaterial) patch(material);
  else {
    const original = material.onBeforeCompile, cacheKey = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => { original.call(material, shader, renderer); patch(shader); };
    material.customProgramCacheKey = () => `${cacheKey}-portal-${key}-${rim}`;
  }
  material.userData.portalCutout = uniforms;
  return material;
}
