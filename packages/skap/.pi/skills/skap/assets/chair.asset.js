// A wooden chair: a slatted backrest cut with CSG, a seat with a carry hole, tapered legs.
// Built in millimetres (units: 'mm'); it loads in metres like any asset.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';

export const asset = {
  format: 1,
  type: 'prop',
  name: 'Wooden chair',
  tags: ['furniture', 'interior'],
  units: 'mm',
  budget: { triangles: 8000, materials: 2 },
};

export const params = {
  seatWidth: { type: 'number', default: 440, min: 300, max: 700, step: 10 },
  seatDepth: { type: 'number', default: 420, min: 300, max: 600, step: 10 },
  seatHeight: { type: 'number', default: 450, min: 300, max: 800, step: 10 },
  backHeight: { type: 'number', default: 420, min: 150, max: 700, step: 10 },
  slots: { type: 'int', default: 3, min: 0, max: 7, label: 'Back slots' },
  leg: { type: 'number', default: 36, min: 20, max: 70, step: 1, label: 'Leg thickness' },
  wood: { type: 'color', default: '#a86f3c' },
  seatColor: { type: 'color', default: '#5a3b24' },
};

const evaluator = new Evaluator();

/** A brush from geometry at a position; three-bvh-csg reads the brush's world matrix. */
function brush(geometry, material, x = 0, y = 0, z = 0) {
  const b = new Brush(geometry, material);
  b.position.set(x, y, z);
  b.updateMatrixWorld();
  return b;
}

export default function build({ seatWidth: W, seatDepth: D, seatHeight: H, backHeight: BH, slots, leg, wood, seatColor }) {
  const root = new THREE.Group();
  root.name = 'chair';
  const woodMat = new THREE.MeshStandardMaterial({ color: wood, roughness: 0.6 });
  const seatMat = new THREE.MeshStandardMaterial({ color: seatColor, roughness: 0.7 });
  const seatT = 30;

  // Seat, with a carry hole near the back edge.
  let seat = brush(new RoundedBoxGeometry(W, seatT, D, 4, 6), seatMat, 0, H - seatT / 2, 0);
  const hole = brush(new RoundedBoxGeometry(W * 0.3, seatT * 3, 34, 4, 15), seatMat, 0, H - seatT / 2, -D / 2 + 115);
  seat = evaluator.evaluate(seat, hole, SUBTRACTION);
  seat.name = 'seat';
  root.add(seat);

  // Legs, tapering toward the floor.
  const legH = H - seatT;
  for (const [sx, sz, name] of [[-1, 1, 'front-left'], [1, 1, 'front-right'], [-1, -1, 'back-left'], [1, -1, 'back-right']]) {
    const g = new THREE.CylinderGeometry(leg / 2, leg * 0.36, legH, 24);
    const m = new THREE.Mesh(g, woodMat);
    m.name = `leg-${name}`;
    m.position.set(sx * (W / 2 - leg), legH / 2, sz * (D / 2 - leg));
    root.add(m);
  }

  // Stretchers between the legs, a third of the way up.
  const sy = legH * 0.32;
  for (const sx of [-1, 1]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(leg * 0.22, leg * 0.22, D - 2 * leg, 16), woodMat);
    s.name = `stretcher-${sx < 0 ? 'left' : 'right'}`;
    s.rotation.x = Math.PI / 2;
    s.position.set(sx * (W / 2 - leg), sy, 0);
    root.add(s);
  }

  // Backrest: a panel with vertical slots cut out, on two posts.
  const backT = 24;
  const panelH = BH * 0.55;
  const panelY = H + BH - panelH / 2;
  const backZ = -D / 2 + leg;
  let panel = brush(new RoundedBoxGeometry(W - leg, panelH, backT, 4, 8), woodMat, 0, panelY, backZ);
  if (slots > 0) {
    const pitch = (W - 2 * leg) / (slots + 1);
    for (let i = 1; i <= slots; i++) {
      const slot = brush(new RoundedBoxGeometry(pitch * 0.35, panelH * 0.6, backT * 3, 4, pitch * 0.15), woodMat, -W / 2 + leg + i * pitch, panelY, backZ);
      panel = evaluator.evaluate(panel, slot, SUBTRACTION);
    }
  }
  panel.name = 'backrest';
  root.add(panel);
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new RoundedBoxGeometry(leg * 0.8, BH, backT, 3, 6), woodMat);
    post.name = `post-${sx < 0 ? 'left' : 'right'}`;
    post.position.set(sx * (W / 2 - leg), H + BH / 2, backZ);
    root.add(post);
  }
  return root;
}
