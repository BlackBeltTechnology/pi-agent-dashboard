// A printable L-bracket with countersunk screw holes and gussets, made with manifold-3d so the solid is watertight.
// Built in millimetres (units: 'mm'). Export for printing: skap export bracket.asset.js --format stl
import * as THREE from 'three';
import Module from 'manifold-3d';

export const asset = {
  format: 1,
  type: 'part',
  name: 'L-bracket',
  tags: ['printable', 'hardware'],
  units: 'mm',
};

const wasm = await Module();
wasm.setup();
const { Manifold, CrossSection } = wasm;

export const params = {
  length: { type: 'number', default: 60, min: 20, max: 200, step: 1, label: 'Base length' },
  height: { type: 'number', default: 50, min: 20, max: 200, step: 1 },
  width: { type: 'number', default: 30, min: 10, max: 120, step: 1 },
  thickness: { type: 'number', default: 5, min: 2, max: 15, step: 0.5 },
  hole: { type: 'number', default: 4.5, min: 2, max: 10, step: 0.1, label: 'Hole Ø (M4 = 4.5)' },
  holesPerLeg: { type: 'int', default: 2, min: 0, max: 4 },
  gussets: { type: 'boolean', default: true },
  color: { type: 'color', default: '#e8692c' },
};

/** A manifold-3d solid as a three.js geometry, with flat normals so its edges stay crisp. */
function toGeometry(solid) {
  const mesh = solid.getMesh();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.vertProperties, mesh.numProp));
  g.setIndex(new THREE.BufferAttribute(mesh.triVerts, 1));
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** A hole along Y through the base at (x, z), countersunk at the top face. */
function baseHole(x, z, r, t) {
  const bore = Manifold.cylinder(t * 4, r, r, 32, true).rotate([-90, 0, 0]);
  const sink = Manifold.cylinder(r, r, r * 2, 32).rotate([-90, 0, 0]).translate([0, t - r, 0]);
  return bore.add(sink).translate([x, 0, z]);
}

/** A hole along X through the upright at (y, z), countersunk at the inside face. */
function uprightHole(x0, y, z, r, t) {
  const bore = Manifold.cylinder(t * 4, r, r, 32, true).rotate([0, 90, 0]);
  const sink = Manifold.cylinder(r, r * 2, r, 32).rotate([0, 90, 0]).translate([t - r, 0, 0]);
  return bore.add(sink).translate([x0, y, z]);
}

export default function build({ length: L, height: H, width: W, thickness: T, hole, holesPerLeg: n, gussets, color }) {
  const x0 = -L / 2;
  let solid = Manifold.cube([L, T, W]).translate([x0, 0, -W / 2]); // base, on the ground
  solid = solid.add(Manifold.cube([T, H, W]).translate([x0, 0, -W / 2])); // upright

  if (gussets) {
    const g = Math.min(L, H) * 0.55;
    const gt = Math.max(T * 0.8, 2);
    const tri = new CrossSection([[0, 0], [g, 0], [0, g]]).extrude(gt);
    for (const z of [-W / 2, W / 2 - gt]) solid = solid.add(tri.translate([x0 + T, T, z]));
  }

  // Holes on the centre line: along the base, away from the upright, and up the upright, above the base.
  const r = hole / 2;
  for (let i = 1; i <= n; i++) {
    const along = i / (n + 1);
    solid = solid.subtract(baseHole(x0 + T + (L - T) * along, 0, r, T));
    solid = solid.subtract(uprightHole(x0, T + (H - T) * along, 0, r, T));
  }

  const mesh = new THREE.Mesh(toGeometry(solid), new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
  mesh.name = 'bracket';
  solid.delete();
  return mesh;
}
