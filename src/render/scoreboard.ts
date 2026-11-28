// Numbers on the flip scoreboard beside the umpire chair. The board itself is baked into the
// rooftop (blender/build_rooftop.py); this lays two cards over its white panels and flips a
// card when its number changes.

import * as THREE from 'three';
import data from '../../shared/court.json';

/** Where the board's two white panels are (see build_props in blender/build_rooftop.py). */
const BOARD_X = data.court.widthDoubles / 2 + 1.5 - 0.1;
const BOARD_Z = 1.9;
const PANEL_FACE_X = BOARD_X - 0.078;
const PANEL_Y = 1.26;
const PANEL_W = 0.4;
const PANEL_H = 0.46;
const FLIP_TIME = 0.28;

class Card {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private value = '';
  private pending: string | null = null;
  private t = 0;

  constructor(z: number) {
    this.canvas.width = 256;
    this.canvas.height = 296;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_W, PANEL_H),
      // Unlit and a little dim, to sit with the baked board around it.
      new THREE.MeshBasicMaterial({ map: this.texture, color: '#ece2d0' }),
    );
    this.mesh.position.set(PANEL_FACE_X, PANEL_Y, z);
    this.mesh.rotation.y = -Math.PI / 2; // face the court (-x)
    this.draw('0');
  }

  private draw(text: string): void {
    const c = this.canvas.getContext('2d')!;
    const w = this.canvas.width;
    const h = this.canvas.height;
    c.fillStyle = '#f6efe1';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1f1a17';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 ${text.length > 1 ? 170 : 220}px Fredoka, system-ui, sans-serif`;
    c.fillText(text, w / 2, h / 2 + 10);
    // The split line and the two little rings of a flip card.
    c.fillStyle = 'rgba(31,26,23,0.35)';
    c.fillRect(0, h / 2 - 3, w, 6);
    c.fillStyle = '#9a9187';
    for (const x of [w * 0.2, w * 0.8]) {
      c.beginPath();
      c.arc(x, h / 2, 12, 0, Math.PI * 2);
      c.fill();
    }
    this.texture.needsUpdate = true;
    this.value = text;
  }

  set(text: string): void {
    if (text === this.value && this.pending === null) return;
    if (text === this.pending) return;
    this.pending = text;
    this.t = 0;
  }

  /** Redraw with the current text (e.g. once the web font has loaded). */
  refresh(): void {
    this.draw(this.value);
  }

  update(dt: number): void {
    if (this.pending === null) return;
    this.t += dt;
    const half = FLIP_TIME / 2;
    if (this.t >= half && this.value !== this.pending) this.draw(this.pending);
    // Squash to a line and open again, tipping forward a touch like a falling flap.
    const k = this.t < half ? 1 - this.t / half : Math.min(1, (this.t - half) / half);
    this.mesh.scale.y = Math.max(0.02, k);
    this.mesh.rotation.z = (1 - k) * 0.25;
    if (this.t >= FLIP_TIME) {
      this.pending = null;
      this.mesh.scale.y = 1;
      this.mesh.rotation.z = 0;
    }
  }
}

export class Scoreboard {
  readonly root = new THREE.Group();
  private readonly left = new Card(BOARD_Z - 0.27);
  private readonly right = new Card(BOARD_Z + 0.27);

  constructor() {
    this.root.add(this.left.mesh, this.right.mesh);
    // Canvas text needs the web font; redraw once it is ready.
    document.fonts?.ready.then(() => {
      this.left.refresh();
      this.right.refresh();
    });
  }

  /** The player's number on the left card, the opponent's on the right. */
  set(left: number | string, right: number | string): void {
    this.left.set(String(left));
    this.right.set(String(right));
  }

  update(dt: number): void {
    this.left.update(dt);
    this.right.update(dt);
  }
}
