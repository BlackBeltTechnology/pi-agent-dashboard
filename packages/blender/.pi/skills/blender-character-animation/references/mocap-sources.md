# Mocap sources and licences (read before downloading anything)

This skill never downloads. Everything below is the user's decision; licence terms change — **read the source's current terms** before
shipping. "Verify" marks statements recalled from memory.

| Source | Format | Terms (summary) | Notes |
|---|---|---|---|
| CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu) | ASF/AMC, c3d; BVH conversions (cgspeed) | stated as free for all uses, commercial products included, but the data may not be resold directly (also converted) — verify on the site | ~2500 clips, 31 markers; heights/units odd → `--target-height`; BVH skeleton = `cmu_bvh` |
| 100STYLE (Mason/Starke/Komura 2022) | BVH, 60 fps | CC BY 4.0 (verify) — attribute | 100 locomotion styles; layout = `bvh_collar_style` (verify names) |
| LAFAN1 (Ubisoft La Forge) | BVH, 30 fps | CC BY-NC-ND 4.0 (verify) — **non-commercial**, no derivatives | Mixamo-like names; fine for research only |
| Mixamo (Adobe) | FBX | free with an Adobe ID; use in own projects allowed, no redistribution of the clips/characters as a library (see Adobe's Mixamo FAQ) | user's own login; cm units; `mixamo` profile |
| Mesh2Motion | glTF/FBX in-browser retarget | open-source tool; check each animation pack's licence (verify) | handy for quick human/creature retargets |
| AMASS / SMPL datasets | SMPL parameters (npz) | research / non-commercial, per-dataset licence | needs SMPL(-X) model files (own licence); convert to BVH/FBX first |
| Video → mocap (GVHMR, WHAM, 4DHumans, etc.) | SMPL params | research licences, heavy GPU deps — **opt-in reference only**, never in the default path | export → BVH/FBX → this skill; expect foot sliding → `foot_lock` |
| Truebones, Rokoko free packs, Sketchfab mocap | FBX/BVH | per-pack | check redistribution + commercial |

## Import facts

* `import_anim.bvh`: `global_scale`, `axis_forward/up` (defaults -Z/Y), `frame_start`, `use_fps_scale` (resamples to scene fps — off here),
  `update_scene_fps`/`update_scene_duration`, `rotate_mode` (NATIVE). `import_mocap` uses these; clip fps becomes the scene fps.
* FBX: `import_scene.fbx` (or `wm.fbx_import`); Mixamo armature is cm with a 0.01 object scale unless "apply transform" was used — measure
  with `import_mocap`'s `height_m`, never assume.
* glTF/GLB: `import_scene.gltf`; keep the armature with most bones (helper armatures are ignored).
* After import run `--show-map`; BVH root often sits at the origin with Y-up converted to Z-up (hence `facing`/`yaw`).
* Clip frame rate vs target: BVH at 120 fps retargeted 1:1 gives a 120-fps action. `import_mocap --fps 24` resamples by interpolation
  (fractional source frames, quaternion-safe; duration kept within half a frame; 30→24 test: 0.01 cm from the fractional reference).
  `--fps` without resampling would play 5× slow — the old behaviour.
* CMU / Hahne BVH: **frame 1 is the reference T-pose**, the BVH rest is not (neck/head pitched, hips tilted ~21°). `retarget` detects
  this (`--source-rest-frame auto`) and skips frame 1; force with `--source-rest-frame 1`. CMU toe channels are noisy (toe pops 37–44° on
  35_01/35_02/08_01 in the field test): drop the `toe.*` roles with a `--map` copy for stiff shoes, or pick a clean clip.
* `--target-height` re-imports a BVH at the exact scale and removes only the actions that import created (other objects' and shape-key
  actions survive).

## Attribution

Record dataset name, version, licence and the original file name beside the produced `.blend` (custom property or `README`), and keep the
licence text with any distributed result.
