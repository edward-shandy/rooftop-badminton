import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import * as THREE from 'three';

/**
 * Golden-hour grade, applied after tone mapping: cool mauve shadows against amber
 * highlights (the warm/cool split of a low sun), a little extra saturation and an S-curve.
 */
class WarmGradeEffect extends Effect {
  constructor() {
    super(
      'WarmGrade',
      /* glsl */ `
      uniform vec3 uShadow;
      uniform vec3 uHighlight;
      uniform float uSaturation;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, uSaturation);
        // Split toning: cool mauve in the darks, warm amber in the lights.
        float shadowW = 1.0 - smoothstep(0.05, 0.5, l);
        c = mix(c, c * uShadow * 1.6, shadowW * 0.35);
        c *= mix(vec3(1.0), uHighlight, smoothstep(0.3, 0.95, l));
        // Gentle S-curve for punchier contrast.
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
        outputColor = vec4(c, inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['uShadow', new THREE.Uniform(new THREE.Color(0.62, 0.52, 0.72))],
          ['uHighlight', new THREE.Uniform(new THREE.Color(1.08, 0.97, 0.84))],
          ['uSaturation', new THREE.Uniform(1.06)],
        ]),
      },
    );
  }
}

export interface Post {
  composer: EffectComposer;
  setSize(w: number, h: number): void;
  render(dt: number): void;
  dispose(): void;
}

/**
 * The frame goes: scene -> bloom on the bulbs and lit windows -> AgX tone mapping -> warm
 * grade -> vignette -> SMAA. Ambient occlusion is baked into the static scene (M3), so there
 * is no screen-space AO pass. `quality: 'low'` drops bloom and SMAA.
 */
export function createPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: 'high' | 'low' = 'high',
): Post {
  // Tone mapping happens in the effect chain, so the renderer itself must not do it.
  renderer.toneMapping = THREE.NoToneMapping;
  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: 0,
  });
  composer.addPass(new RenderPass(scene, camera));

  const effects: Effect[] = [];
  if (quality === 'high') {
    effects.push(new BloomEffect({ luminanceThreshold: 0.9, luminanceSmoothing: 0.25, intensity: 0.7, mipmapBlur: true, radius: 0.6 }));
  }
  effects.push(new ToneMappingEffect({ mode: ToneMappingMode.AGX }));
  effects.push(new WarmGradeEffect());
  effects.push(new VignetteEffect({ offset: 0.32, darkness: 0.42 }));
  composer.addPass(new EffectPass(camera, ...effects));
  if (quality === 'high') composer.addPass(new EffectPass(camera, new SMAAEffect()));

  return {
    composer,
    setSize(w, h) {
      composer.setSize(w, h);
    },
    render(dt) {
      composer.render(dt);
    },
    dispose() {
      composer.dispose();
    },
  };
}
