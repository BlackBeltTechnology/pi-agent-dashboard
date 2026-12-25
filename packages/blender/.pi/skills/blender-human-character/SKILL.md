---
name: blender-human-character
description: Realistic rigged humans in headless Blender with MPFB2 (MakeHuman), from a JSON character sheet; skin, hair, clothes, PPE, poses, ARKit face keys, audit, GLB/FBX export. Use for "add a person/worker", "MakeHuman / MPFB", "skin shader", "hair strands", "put clothes on the human", "hi-vis vest / hard hat", "A-pose", "ARKit blendshapes", "import a Rocketbox / Mixamo character". Not for walk cycles.
---

# blender-human-character - realistic humans via MPFB, headless

Builds one believable person per run: **character sheet (JSON) -> MPFB basemesh with solved height -> rig -> eyes/brows/lashes/hair/
clothes -> skin shader -> grounded .blend**, then lets you tune skin, add clothes or strand hair, pose by aiming bones, drive
ARKit-style face keys, audit numerically and export GLB/FBX. No GUI is needed.

**Use a sibling instead when:** animating the figure (walk cycle, mocap, retarget, foot lock) -> `blender-character-animation`;
generic shader/texture craft -> `blender-materials-texturing`; portrait lighting/render -> `blender-lighting-render`; camera
rigs -> `blender-camera-cinematography`; machines/vehicles -> `blender-object-animation`.

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

**Everything except `import_character` needs `backend: "native"`** with the MPFB extension installed in that Blender (never installed for you: [extensions.blender.org/add-ons/mpfb](https://extensions.blender.org/add-ons/mpfb/), then the CC0 system asset pack from the MPFB panel, ~280 MB). `script-failed` with "MPFB … is not installed" means that step is missing: tell the user.

```json
blender_craft {"skill": "blender-human-character", "script": "make_human", "backend": "native", "timeoutSec": 300,
  "args": ["--sheet", "alex.json", "--out", "alex.blend", "--preview", "alex.png"]}
```

| Script | Example args (`--blend` = the previous step's file below `blender-out/`) |
|---|---|
| `make_human` | `--sheet alex.json --out alex.blend --preview alex.png` (copy `assets/sample_sheet.json` into the project to start) |
| `human_audit` | `--blend …` - height, grounding, weights, SSS, poke-through; `gate-failed` when a required check fails |
| `pose_human` | `--blend … --preset a_pose --out pose.blend` (`--pose aims.json` = own aim directions) |
| `face_keys` | `--blend … --expression smile --out face.blend` |
| `hair_strands` | `--blend … --style short --color brown --hide-card-hair --out hair.blend` |
| `add_clothes` | `--list`; `--blend … --clothes NAME --hair NAME --remove NAME --out dressed.blend` + poke report |
| `add_workwear` | `--blend … --vest --hard-hat --out ppe.blend` - hi-vis vest + EN 397-style hat (`--materials auto`, `presets`, `local`) |
| `cloth_detail` | `--blend … --objects auto --fabric cotton --out folds.blend`; hero shots: `--fabric none --displace` (layer-clamped) |
| `skin_tune` | `--blend … --preset closeup --out skin.blend` - SSS, roughness, pores, tint |
| `export_human` | `--blend … --out alex.glb` (or `.fbx`) |
| `import_character` (wasm or native) | `--file Char.fbx --texture-dir Textures --out char.blend` - relink textures, Non-Color maps, Metallic 1 -> 0; `--check-albedo` is native only |

`import_character` brings in a READY-MADE game character (Microsoft Rocketbox, Mixamo, Unity/Unreal export; no MPFB needed): textures whose recorded
path points at the author's machine are relinked by basename from `--texture-dir` (missing ones are listed in `missing`, `passed` false), normal/
specular/roughness/opacity maps -> Non-Color, the specular-intensity map -> `Specular IOR Level`, the importer's legacy `Metallic = 1`
(FBX ReflectionFactor, no metallic map) -> 0, `--normals directx` flips green. Name every texture directory: only named files are staged. Gate (`--check-albedo`):
`albedo[mat].max_err` <= 0.05 and `max_abs` <= 0.02. Animate it with `blender-character-animation` (profile `max_biped`).

## Procedure (each step has a numeric gate)
1. **Probe** - run `add_clothes` with `--list`. Gate: it lists clothes, hair and eyebrows; an MPFB error or empty lists mean the
   extension or the asset pack is missing: stop and tell the user.
2. **Write the sheet** (`references/character-sheet.md`): gender, `age_years`, `height_cm`, muscle/weight/proportions, race mix, rig,
   skin (`auto` picks `<young|middleage|old>_<race>_<sex>`), eyes, hair, clothes. Gate: `validate_sheet` passes (it lists *all* problems).
3. **Build** with `make_human`. Height is solved by bisection on the height macro. Gate: nude height within **+-1 cm** of spec,
   lowest point of all meshes at z = 0 (+-5 mm), `skin_type` ENHANCED_SSS with SSS strength > 0.
4. **Look at it** (`--preview out.png`, `--preview-view head`): a small lit EEVEE still. Gate: `foreground_fraction` > 0.04 and
   `mean_luma` 0.03-0.9 (not blank/black); then judge skin/hair by eye - numbers do not replace a look.
5. **Skin** (`skin_tune`, `references/skin-eyes-hair.md`): presets `soft_sss matte sweaty aged flushed pale`; tune one thing at a time.
   Gate: `has_subsurface` stays true; roughness 0.35-0.6, SSS scale 0.05-0.2 for human scale. Close-ups: `--preset closeup`
   (metric procedural pores + roughness breakup). Gate: face `normal_hf_deg` >= 1.2x, roughness `value_spread` >= 0.02, audit ok.
6. **Hair**: card hair from the asset pack (fast, EEVEE-friendly) or **true strands** (`hair_strands`, Cycles, 12k strands default).
   Gate: strands `count`, `digest` reproducible per seed, roots on the scalp (z above the hairline).
7. **Clothes** (`add_clothes`, `references/clothes.md`). Gate: poke-through fraction **<= 5 %** per item (2 mm tolerance).
   PPE (`add_workwear`): vest from the body torso, outside EVERY rig-deformed garment (default `over=None`), hard hat sized from the
   skull. Gate: poke <= 5 % in A-pose **and** walk poses (vest vs each garment <= 2 % in A-pose), `ranges_ok` (hat 260-330 x 205-250 x
   125-175 mm, crown gap 25-50 mm; bands >= 50 mm wide/apart). Folds + fabric (`cloth_detail`): folds only where cloth compresses -
   gate `normal_hf_deg` at a joint (elbow/knee) >= 1.5x, `mask_mean` <= 0.45; `--displace` on layered garments: inner layer clamped by
   `hc_wrinkle_clear` (report `outer`, `clamped_frac`). Look at a close render - numbers do not judge "rubber".
8. **Pose** (`pose_human`, `references/rigs-and-poses.md`) by aiming bones; the script re-grounds the feet. Gate: aim error <= 2 deg,
   `min_z` = 0 after posing.
9. **Face** (`face_keys`, `references/face-and-expressions.md`): 27 ARKit-named keys built from MPFB's own face units, interpolated
   onto brows/lashes/hair. Gate: `jawOpen` >= 30 mm displacement, left/right smile keys separate the halves.
10. **Audit + export** (`human_audit`, `export_human`, `references/qa-and-export.md`). Gate: every *required* audit check ok;
    GLB has 1 skin, ARKit morph targets, no `$md-` macro morphs, no helper geometry.

## Pitfalls (read before debugging)
- `create_human(scale=0.1)` already yields **metres** (1.66 m default). Check `dimensions_world`, not `body.scale`.
- Rest pose is a **T-pose with arbitrary bone rolls**; Euler guesses go wrong. Aim bones by direction in armature space
  (faces -Y, left = +X, up = +Z).
- **Never `shape_key_clear()` a copy of an MPFB mesh**: the body shape lives in `$md-*` keys, the copy reverts to the default body (12 %
  poke for a vest built on it). Bake the mix first.
- Solidify with *even thickness* spikes at sliver corners (bisect cuts): leave it off, gate the evaluated bounds.
- Append material slots **before** assigning `polygon.material_index`; clearing materials resets indices to 0.
- Procedural skin/cloth detail must not use UVs for metric size (MPFB face UVs are ~2x denser) nor Object coords (they swim under
  the armature): use Generated x texture-space size (skin) or measured metres-per-UV (fabric grain).
- Fold detail as a pure sine on bone arc length + a mask from weight blending = evenly spaced "contour lines" over the whole garment
  (MPFB weights blend almost everywhere). Folds need a joint/compression mask, noise-warped spacing and amplitude breakup; loose
  garments (`obj["hc_fit"] = "loose"`, set by the vest generator) get few large drape folds instead.
- Shader displacement on two layered garments pushes the inner one through the outer: `add_wrinkles(..., displace=True)` clamps by the
  outer layer's gap (`outer="auto"`); a clamp is computed in the current pose - re-run after big pose changes.
- A vest offset field that is median-filtered erases narrow raised features (bib straps, buttons) -> poke-through; and a ray's FIRST hit
  is the shirt under a strap in the same mesh. The generator uses the outermost hit + an upper envelope + a final clearance projection.
- Meshes are children of the **rig**, not of the body. Loop over the rig's children.
- Body skin under clothes is hidden by `Delete.*` mask modifiers and helpers by `Hide helpers`: measure height with
  the delete masks off (`human_audit` does) and **bake masks before export** (`export_human` does).
- `PROCEDURAL_EYES` logs node errors on Blender 5.3 (MPFB node JSON vs 5.x vector-math sockets): use the textured eyes (default).
- Rigify rigs (`rigify.human`) need the Rigify extension enabled; absent here -> `NotImplementedError`. Use `default`,
  `game_engine`, `mixamo`, `cmu_mb` (all verified) instead.
- Principled **Hair BSDF is Cycles-only**; EEVEE renders it dark. Procedural ENHANCED skin does **not** export to glTF/FBX: use
  `skin.type: GAMEENGINE` for runtime builds.
- Licences: MPFB code GPL-3.0-or-later, base mesh + system assets CC0 (output is free for commercial use); community assets
  may be CC-BY. No GPL code is copied into this package.

## References
- `references/mpfb-api.md` - read when calling MPFB services directly, installing, or when an MPFB call fails (signatures, data dirs, quirks).
- `references/character-sheet.md` - read when writing/validating a sheet: every key, ranges, age/height mapping, rig and skin choices.
- `references/skin-eyes-hair.md` - read for skin shader tuning, eye colours, card hair vs strands, Principled Hair parameters, render settings.
- `references/clothes.md` - read when adding/removing clothes, fixing poke-through, layering, workwear (vest/hard hat), folds/fabric, or asset licences.
- `references/rigs-and-poses.md` - read for rig families, bone roles, aim posing, grounding after pose, hand-off to animation.
- `references/face-and-expressions.md` - read for ARKit keys, expression recipes, visemes/lip-sync hooks, native packs.
- `references/qa-and-export.md` - read for audit checks/limits, detail gates (debug passes), export traps (GLB/FBX), size budgets and licence notes.
- `assets/sample_sheet.json`, `assets/sample_sheet_female.json` - working example sheets (male default rig, female game_engine rig).
