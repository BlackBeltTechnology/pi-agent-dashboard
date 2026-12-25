# MPFB (MakeHuman for Blender 2.x) - headless API notes

Verified: MPFB **2.0.18** on Blender **5.3.0** (macOS arm64). MPFB is a Blender *extension* (`bl_ext.<repo>.mpfb`); code GPL-3.0-or-later,
base mesh and the `makehuman_system_assets_cc0` pack are CC0.

## Install (the user does this)
- Extension: https://extensions.blender.org/add-ons/mpfb/ (drag into Blender, or Preferences -> Get Extensions). Nothing here installs it.
- Assets: the CC0 system pack (~280 MB) from the MPFB panel -> Assets, or
  https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip. It lands in the extension's user
  data directory: `skins/ clothes/ hair/ eyes/ eyebrows/ eyelashes/ teeth/ tongue/ proxymeshes/`.
- Check: `add_clothes --list` prints the installed assets.

## Import + enable
```python
# `ns` = the MPFB services; enable the add-on with default_set=True (without it MPFB preference lookups fail)
body = ns.HumanService.create_human(macro_detail_dict=macros, feet_on_ground=True, scale=0.1)
rig  = ns.HumanService.add_builtin_rig(body, "default")           # returns the armature; meshes are parented to it
ns.HumanService.add_mhclo_asset(path, body, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
ns.HumanService.set_character_skin(mhmat, body, skin_type="ENHANCED_SSS", material_instances=False)
```
`ns` carries: `HumanService TargetService LocationService ObjectService FaceService ExportService RigService SystemService ClothesService`.

## Calls that matter
| Call | Notes |
|---|---|
| `TargetService.get_default_macro_info_dict()` | `{gender, age, muscle, weight, proportions, height, cupsize, firmness, race{asian,caucasian,african}}` all 0..1; race default 0.33 each |
| `HumanService.create_human(...)` | 0.08 s; 19 158 verts; default height 1.659 m (gender .5); `feet_on_ground=True` moves the **mesh** so lowest point = 0 then `transform_apply` |
| `HumanService.add_builtin_rig(body, name)` | names: `default(163 bones) default_no_toes(137) game_engine(53) game_engine_with_breast(55) mixamo(52) mixamo_unity(64) cmu_mb(31) openpose(24)`, `rigify.human[_toes]` (needs Rigify). Loads weights, adds Armature modifier, sets `rig.location = body.location` |
| `add_mhclo_asset(path, body, asset_type, ...)` | `asset_type` Eyes/Eyebrows/Eyelashes/Hair/Clothes/Teeth; fits to body, copies weights, adds `Delete.<asset>` mask on the body; object named `<body>.<asset>` |
| `alternative_materials={uuid: "brown.mhmat"}` | pick an eye colour / clothes variant; uuid = `uuid` line of the .mhclo (`_human_lib.mhclo_uuid`); matched by file *basename* under the asset kind |
| `set_character_skin(mhmat, ...)` | skin types `ENHANCED_SSS ENHANCED MAKESKIN GAMEENGINE LAYERED`; ENHANCED* builds a node group `<body>.body` with the sockets in `skin-eyes-hair.md` |
| `FaceService.is_faceunits01_installed()` | False on a plain install: ARKit/viseme target packs are separate downloads (MPFB panel) |
| `ExportService.create_character_copy(rig)` + `bake_modifiers_remove_helpers(base, bake_masks=True, bake_subdiv=True)` | export prep: bakes mask modifiers keeping shape keys |
| `ObjectService.object_is_basemesh(o)`, `get_object_type(o)` | `Basemesh`, `Clothes`, `Hair`, `Eyes`, ... (custom properties on the object) |
| `TargetService.load_target(body, full_path, weight=0, name=...)` | loads a `.target.gz` as a shape key (absolute coordinates; delta = key - Basis) |

## Scale, axes, bones
- 1 BU = 1 m. Character faces **-Y**, its left side is **+X**, up **+Z**; `rig.location` holds the grounding offset.
- Macros are implemented as `$md-...` shape keys on the basemesh (values driven by the macro props) - they are *not* animation keys.
- Vertex groups on the basemesh: `body` (skin), `scalp`, `ears`, `lips`, `fingernails`, `helper-*` (hair volume, skirt, tongue, teeth...),
  plus one per deform bone. A `Hide helpers` MASK on `body` hides the helper geometry.

## Quirks found on 5.3
- `PROCEDURAL_EYES` material logs `Found an input name which didn't exist as socket: Scale` (Vector Math group) - iris pattern may be
  wrong. Use the default textured eyes; or tune `IrisMajorColor/IrisMinorColor` group sockets if you must.
- `bpy.utils.resource_path('USER')` is where MPFB writes logs/config; it ignores `BLENDER_USER_*`. For an isolated CI run redirect it
  in-process before enabling MPFB (`bpy.utils.resource_path = lambda kind, *a, **k: ISO if kind == "USER" else orig(kind, *a, **k)`).
- A new `mpfb/` dir appearing under `~/Library/Application Support/Blender/<ver>/` means that redirect was missing.
- Material `use_nodes` is deprecated on 5.x (DeprecationWarning, removed in 6.0): materials already have trees; only set it when `node_tree is None`.
- Rigify rigs: `SystemService.check_for_rigify()` False -> `NotImplementedError`. Enable the Rigify extension first.
- `reset_scene()` (bx) removes MPFB's datablocks safely; MPFB recreates its node groups on demand.
- **Copying a body/clothes mesh and calling `shape_key_clear()` reverts it to the DEFAULT body**: the macros (height, muscle, weight,
  race, proportions) live in 10 `$md-*` shape keys. Anything built on such a copy is the wrong shape (178 mm max error on the 180 cm
  sample; a vest built that way poked through 12 %). Use `_human_lib.detached_copy(src, name)` (copy + `bake_shape_mix` = `shape_key_add
  (from_mix=True)` -> base coords -> clear; masks and MPFB tags dropped, armature + weights kept). `bake_shape_mix` refuses shared mesh data.
  A detached clothes copy no longer refits when macros change (it is plain geometry) - rebuild it after editing macros.
