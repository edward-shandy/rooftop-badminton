import * as THREE from 'three';
import data from '../../shared/court.json';

const PAL = data.palette;

/**
 * Placeholder chibi: a capsule body, a big round head and a cap with a brim, about 1.3 m
 * tall. Replaced by the rigged Blender character in M4.
 */
export function createPlaceholderPlayer(shirt: string, cap: string): THREE.Group {
  const g = new THREE.Group();
  const mat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.32, 6, 16), mat(shirt));
  body.position.y = 0.5;
  const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.12, 4, 12), mat(PAL.wood));
  legs.position.y = 0.22;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), mat('#d9a57c'));
  head.position.y = 1.0;
  const capTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.31, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    mat(cap),
  );
  capTop.position.y = 1.05;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20, 1, false, -Math.PI / 2, Math.PI), mat(cap));
  brim.position.set(0, 1.06, -0.24);
  brim.scale.set(1, 1, 1.3);

  for (const m of [body, legs, head, capTop, brim]) {
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
