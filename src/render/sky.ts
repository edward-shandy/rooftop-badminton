import * as THREE from 'three';

/**
 * Sunset sky dome: an amber horizon rising through peach to a dusty violet top, a big soft
 * glow around the low sun, and slow drifting streaks of cloud lit pink-orange from below
 * (brighter on the sun's side). Drawn behind everything and never fogged.
 */
export function createSky(opts: {
  top: string;
  mid: string;
  horizon: string;
  sun: string;
  sunDirection: THREE.Vector3;
}): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(opts.top) },
      uMid: { value: new THREE.Color(opts.mid) },
      uHorizon: { value: new THREE.Color(opts.horizon) },
      uSun: { value: new THREE.Color(opts.sun) },
      uSunDir: { value: opts.sunDirection.clone().normalize() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // pin the dome to the far plane
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSun;
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float s = max(dot(d, uSunDir), 0.0);

        // Gradient: amber at the horizon, peach above, dusty violet overhead. The band is
        // warmer and wider on the sun's side.
        float warm = pow(s, 2.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(-0.02, 0.16 + 0.12 * warm, h));
        col = mix(col, uTop, smoothstep(0.2 + 0.15 * warm, 0.75, h));

        // Sun: disc, tight halo, broad glow.
        col += uSun * (smoothstep(0.9993, 0.9997, s) * 3.0 + pow(s, 48.0) * 0.6 + pow(s, 6.0) * 0.22);

        // Clouds: long horizontal streaks on a plane above, thinning near the horizon.
        if (h > 0.0) {
          vec2 uv = d.xz / (h + 0.12);
          uv *= vec2(0.35, 1.1);
          float c = fbm(uv * 1.6 + vec2(uTime * 0.004, 0.0));
          c = smoothstep(0.52, 0.78, c) * smoothstep(0.015, 0.12, h) * (1.0 - smoothstep(0.45, 0.85, h));
          vec3 lit = mix(vec3(0.98, 0.62, 0.52), vec3(1.0, 0.86, 0.66), pow(s, 3.0));
          vec3 cloud = mix(lit * 0.85, uTop * 1.1, smoothstep(0.1, 0.6, h)) * (0.85 + 0.9 * pow(s, 8.0));
          col = mix(col, cloud, c * 0.8);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), material);
  mesh.name = 'Sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
