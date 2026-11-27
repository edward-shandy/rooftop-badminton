import * as THREE from 'three';

/** The shuttle is drawn larger than life so it reads from the broadcast camera. */
const VISUAL_SCALE = 2.4;
const TRAIL_POINTS = 18;
const TRAIL_WIDTH = 0.07;

/**
 * Everything that helps read the shuttle in flight: the shuttle itself (cork first, along its
 * velocity), a fading trail, a dark spot on the floor straight below it, and a ring where it
 * is going to land.
 */
export class ShuttleView {
  readonly root = new THREE.Group();
  private readonly shuttle = new THREE.Group();
  private readonly blob: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly trailPoints: THREE.Vector3[] = [];
  private readonly trailPos: Float32Array;
  private readonly trailCol: Float32Array;
  private ringTime = 0;

  constructor() {
    const white = new THREE.MeshStandardMaterial({ color: '#fbf7ee', roughness: 0.6 });
    const cork = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 10), new THREE.MeshStandardMaterial({ color: '#f2e6cc', roughness: 0.7 }));
    cork.position.z = 0.012;
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.034, 0.055, 16, 1, true), white);
    skirt.material.side = THREE.DoubleSide;
    skirt.rotation.x = Math.PI / 2; // narrow top (+y) turns to +z by the cork; wide end trails
    skirt.position.z = -0.02;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.008, 16), new THREE.MeshStandardMaterial({ color: '#c26a44' }));
    band.rotation.x = Math.PI / 2;
    band.position.z = 0.004;
    for (const m of [cork, skirt, band]) {
      m.castShadow = true;
      this.shuttle.add(m);
    }
    this.shuttle.scale.setScalar(VISUAL_SCALE);

    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.13, 24),
      new THREE.MeshBasicMaterial({ color: '#3b2a1c', transparent: true, opacity: 0.4, depthWrite: false }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = 2;

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.32, 40),
      new THREE.MeshBasicMaterial({ color: '#fff4dc', transparent: true, opacity: 0, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.015;
    this.ring.renderOrder = 2;

    const geo = new THREE.BufferGeometry();
    this.trailPos = new Float32Array(TRAIL_POINTS * 2 * 3);
    this.trailCol = new Float32Array(TRAIL_POINTS * 2 * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 4));
    const index: number[] = [];
    for (let i = 0; i < TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(index);
    this.trail = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.trail.frustumCulled = false;

    this.root.add(this.shuttle, this.blob, this.ring, this.trail);
  }

  /** Clears the trail, e.g. when the shuttle is put back in the server's hand. */
  resetTrail(): void {
    this.trailPoints.length = 0;
  }

  update(
    pos: { x: number; y: number; z: number },
    vel: { x: number; y: number; z: number },
    landing: { x: number; z: number } | null,
    inFlight: boolean,
    camera: THREE.Camera,
    dt: number,
  ): void {
    this.shuttle.position.set(pos.x, pos.y, pos.z);
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    if (speed > 0.05) {
      this.shuttle.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
    } else if (!inFlight) {
      this.shuttle.rotation.set(Math.PI / 2, 0, 0); // resting: cork down
    }

    // Floor spot: darker and tighter the closer the shuttle is to the floor.
    const h = Math.max(0, pos.y);
    this.blob.position.set(pos.x, 0.013, pos.z);
    this.blob.material.opacity = 0.42 * Math.max(0.25, 1 - h / 7);
    this.blob.scale.setScalar(1 + h * 0.08);

    // Landing ring: shows once the shuttle is on its way down, pulses gently.
    this.ringTime += dt;
    const showRing = inFlight && landing !== null && vel.y < 0;
    const target = showRing ? 0.85 : 0;
    const m = this.ring.material;
    m.opacity += (target - m.opacity) * Math.min(1, dt * 10);
    if (landing) this.ring.position.set(landing.x, 0.015, landing.z);
    this.ring.scale.setScalar(1 + 0.08 * Math.sin(this.ringTime * 8));
    this.ring.visible = m.opacity > 0.01;

    this.updateTrail(pos, inFlight && speed > 0.5, camera);
  }

  private updateTrail(pos: { x: number; y: number; z: number }, active: boolean, camera: THREE.Camera): void {
    if (active) {
      this.trailPoints.unshift(new THREE.Vector3(pos.x, pos.y, pos.z));
      if (this.trailPoints.length > TRAIL_POINTS) this.trailPoints.length = TRAIL_POINTS;
    } else if (this.trailPoints.length) {
      this.trailPoints.pop(); // let it shrink away
    }
    const n = this.trailPoints.length;
    this.trail.visible = n >= 2;
    if (n < 2) return;

    const camPos = camera.position;
    const side = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const p = this.trailPoints[Math.min(i, n - 1)];
      const q = this.trailPoints[Math.min(i + 1, n - 1)];
      const r = this.trailPoints[Math.min(Math.max(i - 1, 0), n - 1)];
      tangent.subVectors(r, q);
      if (tangent.lengthSq() < 1e-8) tangent.set(0, 0, 1);
      toCam.subVectors(camPos, p);
      side.crossVectors(tangent, toCam).normalize();
      const f = i < n ? 1 - i / (n - 1) : 0;
      const w = TRAIL_WIDTH * f;
      this.trailPos.set([p.x + side.x * w, p.y + side.y * w, p.z + side.z * w], i * 6);
      this.trailPos.set([p.x - side.x * w, p.y - side.y * w, p.z - side.z * w], i * 6 + 3);
      const a = 0.55 * f * f;
      this.trailCol.set([1, 0.97, 0.9, a, 1, 0.97, 0.9, a], i * 8);
    }
    const geo = this.trail.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }
}
