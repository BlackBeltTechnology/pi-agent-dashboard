## 3D assets (skap)

3D assets here are plain three.js files named `<name>.asset.js`, made with skap. Edit them with your normal file
tools; use the `skap` CLI to see and check what you made. The person watches the same files live in the viewer,
and a game can import them as they are.

An asset is an ES module:

```js
import * as THREE from 'three';
import { canvasTexture, skeleton, skin, skinParts } from 'skap/kit';   // when you need them

export const asset = {                       // the header: a plain literal (no variables, no calls)
  format: 1,
  type: 'prop',                              // prop character creature vehicle weapon building foliage terrain effect part
  name: 'Treasure chest',
  tags: ['dungeon'],
  budget: { triangles: 3000, materials: 3, texture: 1024 },   // optional: check warns when over
  lods: [0.5, 0.2],                                           // optional: LOD triangle ratios
};
export const params = { width: { type: 'number', default: 0.9, min: 0.4, max: 2, step: 0.05 } };  // a literal too
export default function build({ width }) { /* … */ return group; }     // an Object3D or BufferGeometry; may be async
export const clips = {                                                // optional, named animations
  open: { duration: 1.2, animate(root, t, params) { root.getObjectByName('lid-hinge').rotation.x = -1.9 * Math.min(t / 1.2, 1); } },
  idle: { duration: 2, loop: true, animate(root, t) { /* … */ } },
};
```

- Units are metres, Y up. The asset stands on y = 0, centred on the origin (its pivot), at real-world size (a chair is
  about 0.9 m tall). A CAD-style part may say `units: 'mm'` in the header instead.
- Name every part (`mesh.name = 'lid'`): notes, clips and engines find parts by name. To turn a part about a hinge or
  joint, put it in a named group placed at the pivot and rotate the group.
- A clip's `animate` sets transforms from `t` alone: every clip starts from the rest pose (what `build` made), so it does
  not need to undo anything. Set rotations and positions; do not accumulate. `animate` gets the params as its third
  argument, and a GLB export bakes clips at the asset's current param values.
- Imports: `three`, `three/addons/…` (BufferGeometryUtils, RoundedBoxGeometry, ConvexGeometry, SkeletonUtils…),
  `three-bvh-csg` (booleans), `three-mesh-bvh`, `manifold-3d` (watertight CSG for printing), `skap/kit`, and
  relative files of the asset's folder (helper modules are plain `.js`, not `.asset.js`).
- Textures: `canvasTexture(512, (ctx, size) => { … })` draws one in the right colour space, with repeat wrapping; or
  load a file next to the asset with `new THREE.TextureLoader().loadAsync(new URL('./bark.png', import.meta.url).href)`
  in an async build. Textured meshes need UVs; keep texture sides powers of two. Built-in geometries have 0–1 UVs on
  each face, which stretch on faces that are not square; UVs in metres (u = x / 0.6 for a tile every 0.6 m) keep the
  texture the same scale on every face and when params change the size. `--mode uv` is for textured meshes; ignore
  the checker on untextured ones, or delete their UVs.
- glTF has no flat shading flag, so `flatShading: true` looks faceted in skap and smooth in an engine. For a faceted
  look that survives export, put it in the geometry: `geometry = geometry.toNonIndexed(); geometry.computeVertexNormals()`.
- LODs simplify each mesh on its own. Hard edges and the borders of small separate parts stay where they are, so a
  faceted box or a thin band barely reduces, and a band that sits a few mm proud of a smooth surface can sink into it.
  Keep most triangles in smooth, connected meshes, look at `render --lod 1` and `--lod 2`, and read the LOD lines
  of `check`.
- `three-bvh-csg` is quick, but its results have open edges: fine for game assets, not for an STL to print. Build a
  printable part (`type: 'part'`) with `manifold-3d`, and check that `skap export --format stl` says watertight.
- Rigging, with `skap/kit`:
  - `const rig = skeleton({ name: 'hips', at: [0, 0.9, 0], children: [{ name: 'spine', at: [0, 1.2, 0] }, …] })` gives
    `{ root, bones, skeleton, get(name) }`. `at` is the bone's head in the asset's space; a bone without children can
    give a `tail` where it ends. Each bone keeps its rest head in `bone.userData.head`.
  - Bones start unrotated, so their axes are the asset's. On a character facing +Z, the `-l` bones are on +X, and a
    negative `rotation.x` swings a hanging arm or leg forward. Clips turn bones:
    `root.getObjectByName('thigh-l').rotation.x = …`.
  - `skin(geometry, rig, { material, only, falloff: 6, influences: 4 })` weights a smooth mesh automatically by distance
    to the bones. Use `only` so a torso does not follow the arms beside it.
  - `skinParts([{ geometry, bone: 'shin-l', color: '#445' }, …], rig, material)` merges parts that each move rigidly with
    one bone into one mesh (one draw call); name the mesh it returns. For pieces that need their own names (helmet,
    pauldron-l), call it once per piece; each call is another draw call.
  - Pass the same material to every `skin` and `skinParts` call that should share one; without it each call makes its
    own, which counts against the budget's materials. Several meshes can share one rig; the first one bound carries the
    bones.
  - Check that feet stay on the ground in a walk from the side: `animate --clip walk --view left --size 400`.
- Param types: `number`, `int` (min, max, step), `boolean`, `color` ('#rrggbb'), `select` (options), `string`.

Commands (they print a few lines; paths of images to look at are in them):

| Command | Use it to |
| --- | --- |
| `skap render a.asset.js --views front,right,top,iso` | see it; then open the PNG. Axis views are orthographic over a metric grid. `--mode wire\|normals\|clay\|uv`, `--clip walk --t 0.4`, `--lod 1`, `--bones`, `--set width=1.2`, `--out` to keep a picture (each render overwrites `.skap/renders/a.png`) |
| `skap check a.asset.js` | its status (ok, warn, broken), part tree, totals against the budget, pivot, LODs, clips and problems. The watertight count matters only for printable parts |
| `skap animate a.asset.js --clip walk --frames 12 [--video]` | see a clip as a contact sheet (and an MP4); `--view left`, `--size 400` for a closer look |
| `skap export a.asset.js --format glb\|module\|stl\|obj` | write `exports/a.<format>`: GLB with clips, skins, textures and LODs; a JS module for three.js games |
| `skap feedback a.asset.js` | read the person's notes (pinned on parts, with screenshots); `--done 2 --reply "…"` when fixed |
| `skap manifest [folder]` | check every asset in a folder and write `assets.manifest.json` with thumbnails |
| `skap view a.asset.js` | start the live viewer for the person (keeps running) |

Work in a loop: write the asset, render it from several views, look at the picture, fix, render again. Render clips with
`animate` and look at the frames. Run `skap check` before saying an asset is done (status ok, or warn with every
warning understood), and read the person's open notes when there are any.
