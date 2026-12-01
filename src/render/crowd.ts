// Spectators round the court: sitting on the benches, the parasol chairs and the umpire
// chair, or standing by the walls. They idle (each a little out of step with the others) and
// cheer when a point ends: arms up and waving, the standing ones hopping.

import * as THREE from 'three';
import characters from '../../shared/characters.json';
import data from '../../shared/court.json';
import { Rig, STYLES, type CharacterAsset, type SkinName, type StyleName } from './character';

const ROOF = data.roof;
const X = new THREE.Vector3(1, 0, 0);

interface Seat {
  x: number;
  z: number;
  /** Seat height for sitters, or null for someone standing. */
  seat: number | null;
  /** Point on the floor they face. */
  look: [number, number];
}

/**
 * Where people are, matching the props in blender/build_rooftop.py (benches at x0 + 1.1 and
 * x1 - 1.1, the parasol chairs, the umpire chair beside the net).
 */
function seats(): Seat[] {
  const x0 = ROOF.minX;
  const x1 = ROOF.maxX;
  const z0 = ROOF.minZ;
  const ux = x1 - 2.4;
  const uz = z0 + 2.5;
  const umpireX = data.court.widthDoubles / 2 + 1.5;
  const bench = 0.5;
  return [
    // Left bench by the far court.
    { x: x0 + 1.1, z: -4.2, seat: bench, look: [0, -4.2] },
    { x: x0 + 1.1, z: -3.3, seat: bench, look: [0, -3.0] },
    { x: x0 + 1.1, z: -2.4, seat: bench, look: [0, -1.8] },
    // Left bench by the near court.
    { x: x0 + 1.1, z: 4.8, seat: bench, look: [0, 3.5] },
    // Right bench.
    { x: x1 - 1.1, z: 3.1, seat: bench, look: [0, 2.0] },
    { x: x1 - 1.1, z: 4.4, seat: bench, look: [0, 3.2] },
    // Parasol chairs.
    { x: ux, z: uz + 1.2, seat: 0.47, look: [0, -3] },
    { x: ux + 1.5, z: uz + 0.6, seat: 0.47, look: [0, -3] },
    // Umpire, facing the net.
    { x: umpireX, z: 0, seat: 1.72, look: [0, 0] },
    // Standing: back wall, beside the tank, right wall.
    { x: -1.6, z: z0 + 1.1, seat: null, look: [0, -3] },
    { x: 4.3, z: z0 + 1.2, seat: null, look: [0, -3] },
    { x: x0 + 3.6, z: -7.6, seat: null, look: [0, -3] },
    { x: x1 - 1.2, z: -3.6, seat: null, look: [0, -2] },
  ];
}

class Spectator {
  readonly rig: Rig;
  private readonly seat: Seat;
  private readonly phase = Math.random() * Math.PI * 2;
  private readonly bones: Record<string, THREE.Bone>;
  private hipDrop = 0;
  private cheerT = 99;
  private cheerLen = 0;
  private cheerPower = 0;

  constructor(asset: CharacterAsset, skin: SkinName, cap: string | null, seat: Seat, chibi: boolean) {
    this.rig = new Rig(asset, { model: 'kenney', skin, cap, chibi });
    this.seat = seat;
    const b = (n: string) => this.rig.bone(n);
    this.bones = {
      hips: b('Hips'),
      spine: b('Spine'),
      lUp: b('LeftUpLeg'), lLeg: b('LeftLeg'), lFoot: b('LeftFoot'),
      rUp: b('RightUpLeg'), rLeg: b('RightLeg'), rFoot: b('RightFoot'),
      lArm: b('LeftArm'), lFore: b('LeftForeArm'), lHand: b('LeftHand'),
      rArm: b('RightArm'), rFore: b('RightForeArm'), rHand: b('RightHand'),
    };
    const m = this.rig.model;
    m.position.set(seat.x, 0, seat.z);
    m.rotation.y = Math.atan2(seat.look[0] - seat.x, seat.look[1] - seat.z);
    // Everyone breathes at their own pace.
    this.rig.idle.time = Math.random() * this.rig.idle.getClip().duration;
    this.rig.idle.timeScale = 0.85 + Math.random() * 0.3;
    if (seat.seat !== null) {
      // Lower the body so the hips rest on the seat once the legs bend.
      m.updateMatrixWorld(true);
      const hipsY = this.bones.hips.getWorldPosition(new THREE.Vector3()).y;
      this.hipDrop = hipsY - (seat.seat + 0.06);
    }
  }

  cheer(power: number, seconds: number): void {
    // A short, random delay so the crowd does not move as one.
    this.cheerT = -Math.random() * 0.25;
    this.cheerLen = seconds;
    this.cheerPower = power * (0.6 + Math.random() * 0.4);
  }

  update(dt: number, time: number): void {
    const rig = this.rig;
    const bn = this.bones;
    this.cheerT += dt;
    const cheering = this.cheerT >= 0 && this.cheerT < this.cheerLen;
    // Cheer strength 0..1, eased in and out so no pose ever jumps.
    let fade = 0;
    if (cheering) {
      const f = Math.min(1, this.cheerT / 0.3, (this.cheerLen - this.cheerT) / 0.45);
      fade = f * f * (3 - 2 * f);
    }
    const k = fade * this.cheerPower;

    const seated = this.seat.seat !== null;
    let y = seated ? -this.hipDrop : -rig.groundDrop;
    const bounce = Math.abs(Math.sin((this.cheerT + this.phase) * (seated ? 8 : 7)));
    y += k * bounce * (seated ? 0.04 : 0.18);
    rig.model.position.y = y;

    rig.updateClips(dt);

    if (seated) {
      // Thighs forward, shins down; leaning in a little with the hands on the knees. The
      // lean straightens smoothly as the cheer grows.
      rig.aim(bn.lUp, bn.lLeg, [0.08, -0.08, 1]);
      rig.aim(bn.rUp, bn.rLeg, [-0.08, -0.08, 1]);
      rig.aim(bn.lLeg, bn.lFoot, [0.02, -1, 0.12]);
      rig.aim(bn.rLeg, bn.rFoot, [-0.02, -1, 0.12]);
      rig.turn(bn.spine, X, 0.12 * (1 - k));
      rig.aim(bn.lArm, bn.lFore, [0.2, -0.75, 0.6]);
      rig.aim(bn.lFore, bn.lHand, [0.05, -0.35, 1]);
      rig.aim(bn.rArm, bn.rFore, [-0.2, -0.75, 0.6]);
      rig.aim(bn.rFore, bn.rHand, [-0.05, -0.35, 1]);
    }
    if (k > 0) {
      // From wherever the arms are, up and waving, in proportion to the cheer.
      const wave = Math.sin((this.cheerT + this.phase) * 10) * 0.35;
      rig.aimToward(bn.lArm, bn.lFore, [0.38, 0.9, 0.12], k);
      rig.aimToward(bn.lFore, bn.lHand, [0.15 + wave, 1, 0.1], k);
      rig.aimToward(bn.rArm, bn.rFore, [-0.38, 0.9, 0.12], k);
      rig.aimToward(bn.rFore, bn.rHand, [-0.15 - wave, 1, 0.1], k);
    }
    void time;
  }
}

/** All the spectators. */
export class Crowd {
  readonly root = new THREE.Group();
  private readonly people: Spectator[] = [];
  private time = 0;

  constructor(asset: CharacterAsset, style: StyleName) {
    const look = STYLES[style];
    const fans = look.fans as SkinName[];
    const caps = characters.capColors;
    seats().forEach((seat, i) => {
      // Two in three wear a cap, like the crowd in the references.
      const cap = look.caps && i % 3 !== 2 ? caps[(i * 4) % caps.length] : null;
      const p = new Spectator(asset, fans[(i * 3) % fans.length], cap, seat, look.chibi);
      this.people.push(p);
      this.root.add(p.rig.model);
    });
  }

  /** Removes everyone from the scene and frees their materials. */
  dispose(): void {
    this.root.parent?.remove(this.root);
    for (const p of this.people) p.rig.dispose();
  }

  /** Everyone cheers for `seconds`; `power` 0..1 scales how wildly. */
  cheer(power: number, seconds = 1.6): void {
    for (const p of this.people) p.cheer(power, seconds);
  }

  update(dt: number): void {
    this.time += dt;
    for (const p of this.people) p.update(dt, this.time);
  }
}
