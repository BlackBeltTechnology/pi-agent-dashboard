# QA gates and export

## `human_audit` checks
| check | required | limit | how |
|---|---|---|---|
| `body_mesh_found` | yes | - | MPFB-tagged mesh, else the largest rig-deformed mesh |
| `rig_present` | yes | >= 20 bones | armature with most bones |
| `height_within_spec` | yes (when spec known) | +-1 cm | `body_extent` (delete masks off, pose evaluated); spec from `--height-cm` or rig prop `hc_height_cm_spec` |
| `feet_on_ground` | yes | +-10 mm | lowest evaluated bound of all rig meshes (shoes incl.) |
| `scale_applied` | yes | scale == 1 | meshes + rig |
| `body_weights_complete` | yes | <= 0.1 % unweighted verts | deform-bone groups only |
| `clothes_poke_through` | yes | <= 5 % | see `clothes.md` |
| `skin_has_subsurface` | no (advisory) | SSS > 0 | group or Principled |
| `textures_packed` | no | all packed | `pack_all` before moving the .blend |
| `triangle_budget` | only with `--max-tris` | user | sum of tris over character meshes |

Default MPFB character with suit/hair/shoes: ~62 900 tris, 7 meshes (body 19 158 verts incl. hidden helpers; ~13 400 visible).
The call fails with `gate-failed` when a required check fails.

## Detail gates (shading debug passes)
`_human_lib.debug_socket_render(objects, socket, frame=(centre, size_m), view=dir)` renders what feeds a Principled socket as emission
(orthographic Cycles, linear EXR, only `objects` visible, scene restored). `normal_hf_deg(img)` = mean angle between each pixel's shading
normal and its 5x5 mean (high-frequency detail); `value_spread(img)` = std of a scalar pass. Reference numbers (180 cm sample, 192 px):

| gate | before | after | limit used in tests |
|---|---|---|---|
| suit ELBOW normals, `cloth_detail` wrinkles + cotton (v0.6: gate at a joint, not the whole torso) | 1.02 deg | 5.05 deg | >= 1.5x |
| suit fold mask mean (folds at joints, not everywhere) | v0.5 0.85 | 0.404 | <= 0.45 |
| synthetic sleeve, wrinkles only | 0.36 deg | 1.60 deg | >= 2x and >= 1 deg |
| synthetic arm: fold energy elbow / mid-forearm | v0.5 2.93 | 11.5 | >= 3 |
| synthetic arm: fold orientation vs across-the-limb | v0.5 2.0 deg | 1.0 deg | <= 30 deg |
| synthetic arm: spectral regularity (1 = one pure frequency) | v0.5 0.774 | 0.249 | < 0.6 x 0.774 |
| displaced suit through a vest 4 mm out (max-displacement bound) | v0.5 14.8 % | 0 % | <= 5 % |
| textured garment tint (navy): hue error / contrast kept | - | 0 deg / 100 % | <= 10 deg / >= 80 % |
| face close-up normals, `closeup` skin | 3.25 deg | 4.40 deg | >= 1.2x |
| face roughness spread | 0.000 | 0.046 | >= 0.02 |
| vest / hard hat poke (A-pose + 3 walk poses) | v0.5 vest/suit 3.9 % | vest/body 1.9 %, vest/suit 0.0 % A-pose, 1.9 % walk, hat 0 % | <= 5 % |
| vest over raised bib straps (synthetic, 4 variants) | v0.5 strap region 51-100 % | 0 % (overall <= 0.4 %) | <= 2 % |

## Budgets / LOD
Cinematic: as built (63 k tris, 4k textures). Real-time: `rig: game_engine`, `skin.type: GAMEENGINE`, `eyes.model: low-poly`, no teeth, simple hair, then
decimate clothes/hair (Decimate modifier / `blender-hard-surface-modeling` LOD); target 25-40 k tris for hero characters, 8-15 k for crowds.

## Export (`export_human`)
- **Why a staging copy**: MPFB meshes carry `Hide helpers` and `Delete.*` MASK modifiers; exporters ignore unapplied masks, so helper geometry (tongue, skirt volume, joint cubes)
  would be exported. The script duplicates the character (`ExportService.create_character_copy`), bakes masks and subdivision keeping shape keys, and deletes nothing from your scene
  (it leaves the `_export` copy for you to remove; the test removes it).
- **Macro morphs**: the 10 `$md-*` shape keys are baked into Basis and removed (`strip_macro_keys`) so GLB carries only the ARKit morph targets. `--keep-macro-keys` keeps them.
- **Nude export** (`--no-clothes`) removes the delete-masks first so skin under clothing is exported.
- **Materials**: the ENHANCED_SSS node group does not survive glTF/FBX (warning printed). Build with `skin.type: GAMEENGINE`/`MAKESKIN`, or bake textures
  (see `blender-materials-texturing`). 9 images in the reference GLB.
- glTF: `export_apply=False` (needed to keep shape keys), Y-up, skins on, morphs on; the written file is parsed back (`glb_summary`: meshes, skins, nodes, vertices,
  morph target names, images). Reference result: 1 skin, 27 ARKit morph targets, 0 `$md-` targets; reimport height within 1.8 cm of spec including hair.
- FBX: `add_leaf_bones=False`, smoothing by face; morph targets export as blend shapes.
- Re-importing glTF creates an `Icosphere` bone-shape mesh (+-1 m) - ignore it when measuring.

## Licence and attribution checklist
MPFB (GPL-3.0-or-later) is a runtime dependency, not copied. Base mesh and the system assets are CC0 - no attribution required, but keep the pack JSON.
Anything from community packs: record author/licence per asset. Deliverables containing GPL *code* would be affected; deliverables containing CC0 *output* (renders, GLB) are not.

## Failure triage
| symptom | cause / fix |
|---|---|
| `MpfbMissing` | MPFB not installed for this Blender version/user |
| `FileNotFoundError asset ...` | system asset pack missing/partial: see `add_clothes --list` |
| `ValueError height ... outside reachable` | gender/age/proportions limit the range; lower the height or change macros |
| character floats / sinks 2-3 cm | shoes added after grounding: rerun with `ground: true` or `_human_lib.ground_character` |
| hair strands dark | rendering with EEVEE; use Cycles |
| skin looks plastic | SSS strength/scale outside ranges, or roughness < 0.3 (`skin_tune --preset matte`) |
| export has extra geometry | exported the live character instead of the baked copy |
