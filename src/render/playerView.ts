import * as THREE from 'three';
import data from '../../shared/court.json';
import type { Side } from '../game/court';
import type { Swing } from '../game/rally';
import { CONTACT_DELAY, SWING_TIME } from '../game/shots';

const PAL = data.palette;

/** How high a smash jump lifts the player, metres. */
const JUMP_HEIGHT = 0.45;

/**
 * Placeholder chibi with a racket: a capsule body, a big round head, a cap with a brim and
 * a racket in the right hand, about 1.3 m tall. Replaced by the rigged Blender character in
 * M4. The racket swings with the rally's swing timer; a smash adds a small jump.
 */
export class PlayerView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly arm = new THREE.Group();

  constructor(side: Side, shirt: string, cap: string) {
    const mat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.32, 6, 16), mat(shirt));
    torso.position.y = 0.5;
    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.12, 4, 12), mat(PAL.wood));
    legs.position.y = 0.22;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), mat('#d9a57c'));
    head.position.y = 1.0;
    const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.31, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(cap));
    capTop.position.y = 1.05;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20, 1, false, -Math.PI / 2, Math.PI), mat(cap));
    brim.position.set(0, 1.06, -0.24);
    brim.scale.set(1, 1, 1.3);

    // Arm pivots at the right shoulder; the racket hangs off its end.
    this.arm.position.set(0.24, 0.72, 0);
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.22, 4, 8), mat('#d9a57c'));
    forearm.position.y = 0.16;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 8), mat(PAL.netDark));
    handle.position.y = 0.42;
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 8, 28), mat(PAL.terracotta));
    frame.position.y = 0.68;
    frame.scale.set(0.8, 1.05, 1);
    const strings = new THREE.Mesh(
      new THREE.CircleGeometry(0.125, 24),
      new THREE.MeshStandardMaterial({ color: PAL.cream, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    strings.position.y = 0.68;
    strings.scale.set(0.8, 1.05, 1);
    this.arm.add(forearm, handle, frame, strings);

    for (const m of [torso, legs, head, capTop, brim, forearm, handle, frame]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    this.body.add(torso, legs, head, capTop, brim, this.arm);
    this.root.add(this.body);
    if (side === 'far') this.root.rotation.y = Math.PI; // faces the camera
    this.setRest();
  }

  private setRest(): void {
    // Racket held up and slightly forward, ready position.
    this.arm.rotation.set(-0.35, 0, -0.35);
  }

  update(x: number, z: number, swing: Swing | null): void {
    this.root.position.set(x, 0, z);
    if (!swing) {
      this.setRest();
      this.body.position.y = 0;
      return;
    }
    const t = swing.t;
    if (swing.button === 'power') {
      // Wind back over the shoulder, whip through at contact, follow through low.
      // rotation.x > 0 tips the racket back over the shoulder, < 0 forward and down.
      const k = t < CONTACT_DELAY ? t / CONTACT_DELAY : 1 + (t - CONTACT_DELAY) / (SWING_TIME - CONTACT_DELAY);
      const angle = k < 1 ? 1.7 - 2.0 * k * k : -0.3 - 1.9 * (k - 1);
      this.arm.rotation.set(angle, 0, -0.2);
    } else {
      // A short push from low to forward.
      const k = Math.min(1, t / CONTACT_DELAY);
      const after = Math.max(0, (t - CONTACT_DELAY) / (SWING_TIME - CONTACT_DELAY));
      this.arm.rotation.set(-0.3 - 1.0 * k + 0.4 * after, 0, -0.9 + 0.5 * k);
    }
    this.body.position.y = swing.jump ? JUMP_HEIGHT * Math.sin(Math.PI * Math.min(1, t / SWING_TIME)) : 0;
  }
}
