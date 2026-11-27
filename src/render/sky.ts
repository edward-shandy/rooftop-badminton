import * as THREE from 'three';

/**
 * A golden-hour sky dome: a vertical gradient from a hazy warm horizon to a dusty top,
 * with a soft glow around the sun. Drawn behind everything and never fogged.
 */
export function createSky(opts: {
  top: string;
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
      uHorizon: { value: new THREE.Color(opts.horizon) },
      uSun: { value: new THREE.Color(opts.sun) },
      uSunDir: { value: opts.sunDirection.clone().normalize() },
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
      uniform vec3 uHorizon;
      uniform vec3 uSun;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
        float s = max(dot(normalize(vDir), uSunDir), 0.0);
        col += uSun * (pow(s, 64.0) * 1.2 + pow(s, 6.0) * 0.25);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), material);
  mesh.name = 'Sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
