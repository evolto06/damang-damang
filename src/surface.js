// Procedural surfaces: every texture in the scene is noise evaluated on the GPU,
// added to Three.js standard materials so real lights and shadows still apply.
const NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x),
        mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x),
        mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float sum = 0.0, weight = 0.5;
  for (int i = 0; i < OCTAVES; i++) {
    sum += noise3(p) * weight;
    p = p * 2.03 + 17.1;
    weight *= 0.5;
  }
  return sum / (1.0 - pow(0.5, float(OCTAVES)));
}
vec3 bumped(vec3 n, float height) {
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  return normalize(abs(det) * n - slope);
}
`;
let octaves = 4;
// Software and weak GPUs keep the palette and lose the fine grain.
export function setSurfaceDetail(low) {
  octaves = low ? 1 : 4;
}

const REST = Object.freeze({
  local: 'vRest = position;',
  baked: 'vRest = rest;',
  world: 'vRest = (modelMatrix * vec4(position, 1.0)).xyz;',
});
// `code` may change diffuseColor, roughnessFactor, metalnessFactor and normal.
// `space` picks coordinates that stay glued to the surface while it moves.
export function weather(material, { key, space = 'local', uniforms = {}, header = '', code }) {
  const detail = octaves;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${space === 'baked' ? 'attribute vec3 rest;' : ''}\nvarying vec3 vRest;`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${REST[space]}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n#define OCTAVES ${detail}\nvarying vec3 vRest;`,
      )
      .replace('void main() {', `${NOISE}\n${header}\nvoid main() {`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${code}`);
  };
  material.customProgramCacheKey = () => `${key}:${space}:${detail}`;
  return material;
}
