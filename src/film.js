import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

// Pushed 16mm: crushed blacks, split tone, halation from the bulb and live grain.
const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uHit: { value: 0 },
    uDread: { value: 0 },
    uMute: { value: 0 },
    uAspect: { value: 1 },
    uGrain: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uHit, uDread, uMute, uAspect, uGrain;
    varying vec2 vUv;
    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    void main() {
      vec2 offset = vUv - 0.5;
      float radius = length(offset * vec2(mix(1.0, uAspect, 0.35), 1.0));
      vec2 split = offset * (0.0016 + uHit * 0.011) * (0.4 + radius * 1.6);
      vec3 color = vec3(texture2D(tDiffuse, vUv + split).r, texture2D(tDiffuse, vUv).g,
                        texture2D(tDiffuse, vUv - split).b);
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, 0.9 - uHit * 0.45 - uMute * 0.6 - uDread * 0.25);
      color = mix(color, color * color * (3.0 - 2.0 * color), 0.42);
      color += mix(vec3(-0.006, 0.006, 0.008), vec3(0.02, 0.006, -0.016), smoothstep(0.1, 0.7, luma));
      color *= 1.0 - smoothstep(0.34, 0.98, radius) * (0.72 + uDread * 0.25);
      color = mix(color, color * vec3(1.0, 0.55, 0.45), uDread * smoothstep(0.3, 0.85, radius));
      color *= 1.0 - uMute * 0.66;
      float frame = floor(uTime * 24.0);
      float grain = hash(floor(gl_FragCoord.xy / 1.4) + frame * 37.0) - 0.5;
      color += grain * uGrain * (0.075 - luma * 0.04);
      gl_FragColor = vec4(color, 1.0);
    }`,
};

export function createFilm(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.7, 0.82);
  const grade = new ShaderPass(GRADE);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);
  const { uniforms } = grade;
  return {
    enabled: true,
    resize(width, height) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
      uniforms.uAspect.value = width / height;
    },
    set({ time, hit, dread, mute, still }) {
      // A held frame of grain replaces the moving one for reduced motion.
      uniforms.uTime.value = still ? 0 : time % 60;
      uniforms.uHit.value = still ? 0 : hit;
      uniforms.uDread.value = dread;
      uniforms.uMute.value = mute;
    },
    draw() {
      if (this.enabled) composer.render();
      else renderer.render(scene, camera);
    },
  };
}
