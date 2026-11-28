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
 * Golden-hour grade, applied after tone mapping: shadows lifted towards warm brown,
 * highlights pushed to peach, a touch less saturation so the palette reads dusty like the
 * references.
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
        // Split toning: tint the darks and the lights separately.
        c += uShadow * (1.0 - smoothstep(0.0, 0.55, l)) * 0.12;
        c *= mix(vec3(1.0), uHighlight, smoothstep(0.35, 1.0, l));
        outputColor = vec4(c, inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ['uShadow', new THREE.Uniform(new THREE.Color('#7a4a2e'))],
          ['uHighlight', new THREE.Uniform(new THREE.Color(1.04, 0.99, 0.92))],
          ['uSaturation', new THREE.Uniform(0.92)],
        ]),
      },
    );
  }
}

export interface Post {
  composer: EffectComposer;
  setSize(w: number, h: number): void;
  render(dt: number): void;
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
  };
}
