// Small bits of juice: feathers off the shuttle on a hard hit, a puff of dust where it lands,
// and confetti for a won match. One instanced mesh of little quads, simple physics.

import * as THREE from 'three';

interface Bit {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  size: number;
  /** Seconds left; the bit shrinks away over the last 0.3 s. */
  life: number;
  drag: number;
  gravity: number;
  grow: number;
}

const MAX = 400;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

export class Particles {
  readonly mesh: THREE.InstancedMesh;
  private readonly bits: (Bit | null)[] = new Array(MAX).fill(null);
  private next = 0;

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }),
      MAX,
    );
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = MAX;
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, _m);
  }

  private spawn(bit: Bit, color: THREE.ColorRepresentation): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.bits[i] = bit;
    this.mesh.setColorAt(i, new THREE.Color(color));
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** Feathers off the shuttle: more and faster for a harder hit. */
  feathers(at: { x: number; y: number; z: number }, power: number): void {
    const n = Math.round(3 + power * 8);
    for (let k = 0; k < n; k++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(1 + power * 2.5 * Math.random());
      this.spawn(
        {
          pos: new THREE.Vector3(at.x, at.y, at.z),
          vel: v,
          rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0),
          spin: new THREE.Vector3(Math.random() * 10 - 5, Math.random() * 10 - 5, 0),
          size: 0.035 + Math.random() * 0.03,
          life: 0.8 + Math.random() * 0.6,
          drag: 3.5,
          gravity: 0.6,
          grow: 0,
        },
        '#fffaf0',
      );
    }
  }

  /** A puff of dust where the shuttle lands. */
  dust(at: { x: number; z: number }): void {
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + Math.random() * 0.4;
      this.spawn(
        {
          pos: new THREE.Vector3(at.x, 0.04, at.z),
          vel: new THREE.Vector3(Math.cos(a) * 0.6, 0.25 + Math.random() * 0.2, Math.sin(a) * 0.6),
          rot: new THREE.Euler(-Math.PI / 2, 0, Math.random() * 6),
          spin: new THREE.Vector3(0, 0, Math.random() * 2 - 1),
          size: 0.07,
          life: 0.55,
          drag: 4,
          gravity: 0,
          grow: 0.35,
        },
        '#e8d2b4',
      );
    }
  }

  /** Confetti falling over the near court for a won match. */
  confetti(): void {
    const colors = ['#e5835b', '#3f8f86', '#f1e6d2', '#e0b04a', '#e6a0a8', '#8fb7cf'];
    for (let k = 0; k < 160; k++) {
      this.spawn(
        {
          pos: new THREE.Vector3((Math.random() - 0.5) * 9, 4 + Math.random() * 3, -2 + Math.random() * 10),
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.4 - Math.random() * 0.6, (Math.random() - 0.5) * 0.6),
          rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
          spin: new THREE.Vector3(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4),
          size: 0.07 + Math.random() * 0.05,
          life: 4 + Math.random() * 2,
          drag: 0.6,
          gravity: 0.5,
          grow: 0,
        },
        colors[k % colors.length],
      );
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    let any = false;
    for (let i = 0; i < MAX; i++) {
      const b = this.bits[i];
      if (!b) continue;
      any = true;
      b.life -= dt;
      if (b.life <= 0 || b.pos.y < -0.05) {
        this.bits[i] = null;
        _m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, _m);
        continue;
      }
      b.vel.multiplyScalar(Math.exp(-b.drag * dt));
      b.vel.y -= b.gravity * dt;
      b.pos.addScaledVector(b.vel, dt);
      if (b.pos.y < 0.01 && b.gravity > 0) {
        b.pos.y = 0.01;
        b.vel.set(0, 0, 0);
        b.spin.set(0, 0, 0);
      }
      b.rot.x += b.spin.x * dt;
      b.rot.y += b.spin.y * dt;
      b.rot.z += b.spin.z * dt;
      b.size += b.grow * dt;
      const fade = Math.min(1, b.life / 0.3);
      _q.setFromEuler(b.rot);
      _s.setScalar(b.size * fade);
      _m.compose(b.pos, _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
