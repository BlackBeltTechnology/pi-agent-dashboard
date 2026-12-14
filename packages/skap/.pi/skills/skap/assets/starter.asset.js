// A skap asset: plain three.js. Units are metres, Y is up, the base sits on y = 0.
// See it:    skap render crate.asset.js --views front,right,top,iso
// Check it:  skap check crate.asset.js
// Watch it:  skap view crate.asset.js
import * as THREE from 'three';
import { canvasTexture } from 'skap/kit';

// The header: a plain literal, so engines and tools can read it without running this file.
export const asset = {
  format: 1,
  type: 'prop',
  name: 'Crate',
  tags: ['storage'],
  budget: { triangles: 2000, materials: 2, texture: 512 },
};

// Each param becomes a slider in the viewer; the person's values are saved in crate.params.json.
export const params = {
  size: { type: 'number', default: 0.8, min: 0.3, max: 2, step: 0.05, label: 'Size (m)' },
  planks: { type: 'int', default: 4, min: 2, max: 8 },
  wood: { type: 'color', default: '#9a6b3f' },
};

function woodTexture(color, planks) {
  return canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    const h = size / planks;
    for (let i = 0; i < planks; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.08 + 0.06 * (i % 2)})`;
      ctx.fillRect(0, i * h, size, h);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, i * h, size, 2); // the gap between planks
    }
  });
}

export default function build({ size, planks, wood }) {
  const root = new THREE.Group();
  root.name = 'crate';
  const material = new THREE.MeshStandardMaterial({ map: woodTexture(wood, planks), roughness: 0.8 });
  const frame = new THREE.MeshStandardMaterial({ color: '#4a3626', roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.85, size), material);
  body.name = 'body';
  body.position.y = (size * 0.85) / 2;
  root.add(body);

  // The lid turns about its back edge: a pivot group at the hinge holds it.
  const hinge = new THREE.Group();
  hinge.name = 'lid-hinge';
  hinge.position.set(0, size * 0.85, -size / 2);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(size * 1.02, size * 0.15, size * 1.02), frame);
  lid.name = 'lid';
  lid.position.set(0, size * 0.075, size / 2);
  hinge.add(lid);
  root.add(hinge);
  return root;
}

export const clips = {
  open: {
    duration: 1,
    animate(root, t) {
      root.getObjectByName('lid-hinge').rotation.x = -1.9 * Math.min(t, 1);
    },
  },
};
