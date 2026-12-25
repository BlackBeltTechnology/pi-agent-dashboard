---
name: blender-materials-texturing
description: Physically based materials and textures in headless Blender - 37 presets (metal, paint, wood, glass, fabric), PBR texture sets, wear/dirt/dust, decals, baking, material audit. Use for "material", "shader", "PBR", "make it look photoreal / less plastic", "normal map", "apply texture set", "galvanised steel", "edge wear", "scratches", "weathering", "decal / label", "bake AO", "audit materials".
---

# blender-materials-texturing

Photoreal surfaces come from **correct values + layered masks**, not from painted colour: a clean physically plausible base (preset or
scanned map set), then black/white masks that place wear, dirt, dust, decals, all judged under honest light and finally baked for portability.
Target: Blender 5.x headless.

**Use this skill** after the geometry exists (bevels, UVs) and before animation/lighting. **Use a sibling instead** for: shape/bevels/UV trim sheets ->
`blender-hard-surface-modeling`; lights, HDRI, AgX looks, denoise, post -> `blender-lighting-render`; human skin assets/MPFB/hair systems ->
`blender-human-character` (this skill supplies the skin *values*, see `references/skin-eyes-hair.md`).

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

```json
blender_craft {"skill": "blender-materials-texturing", "script": "material_presets",
  "args": ["--blend", "crate.blend", "--obj", "Crate", "--preset", "steel_galvanised", "--save", "a.blend"]}
```

1. A physically plausible base: `material_presets --blend … --obj Crate --preset steel_galvanised --save a.blend` (`--list`: all 37; colour presets take `--color "#C8202A"`, sRGB hex).
2. Or a scanned set from the project: `apply_pbr_set --blend … --dir textures/rock --obj Rock --projection BOX --save b.blend`. Nothing is downloaded: Poly Haven and ambientCG sets are CC0, the user fetches them.
3. Age it (**native only**: masks are baked): `wear_layers --blend … --obj Crate --material bx_steel_galvanised --level field-worn --seed 3 --save b.blend` (chips in world mm, capped; adds no triangles; `--engine EEVEE` avoids Cycles-only masks).
4. Label it: `decal --blend … --target Crate --image label.png --point 0 -0.5 0 --size 0.3 0.2 --save c.blend`.
5. Check: `material_audit --blend … --strict`.
6. Bake for EEVEE/glTF (**native only**): `bake_maps --blend … --obj Crate --maps basecolor roughness metallic ao normal --res 1024 --rebuild-material crate_baked --out-dir maps --save d.blend`.

`--blend` opens a file first, `--save` writes the result; images from the project are packed into the saved `.blend`. When wear or baking is planned, use `backend: "native"` from the first script on.

## Procedure (each step has a numeric gate)

1. **Know the target and style.** Cycles still / EEVEE / glTF-game? realistic or stylised? deforming (needs UV) or rigid (box projection ok)? hero-clean or worn?
   Gate: you can name engine, projection (UV|BOX) and wear level before touching nodes. Model at real scale with **scale applied**.
2. **Base material.** Preset or PBR set (`references/pbr-values.md` for numbers). Colour spaces by role, binary metallic, one relief source
   (`references/colour-and-sockets.md`). Gate: `material_audit` -> `errors == 0`, no warnings you cannot justify.
3. **Variation, not uniformity.** Presets add object-space noise to roughness/colour/bump; scanned sets get a larger-scale second layer to break repetition. Gate: render a roughness-only view (Base Color black) - it must show breakup; no perfectly constant roughness on large surfaces.
4. **Wear stack** (only when the brief wants age): `wear_layers`. Chips are world-unit (`--chip-mm`, default 3/6 mm), limited to half the part thickness and to `--max-chipped` (8 % lightly-used / 20 % field-worn) of each object's surface, at any mesh density or scale. Gates: `chip.chipped_fraction_bound <= chip.cap`, `tris.delta == 0` (densifying is opt-in `--densify` and warns with the tri cost), edge wear only on convex creases, dust only on up-facing surfaces, same `--seed` = identical result. Use `lightly-used` before `field-worn`; keep one or two cues for product work. Live (Cycles Bevel) masks need flat faces shaded flat; render it to check a mask. EEVEE target (`--engine`, default the scene's): `auto` picks `baked` (live field baked once into a packed UV image) or `attr`, never `live`; gate: EEVEE edge field on creases >= 0.7 x the Cycles live field, ~0 on faces; an explicit `live` under EEVEE warns "invisible in EEVEE".
5. **Decals/labels** (`decal`): alpha-cut PNG, sRGB, projector Empty on the surface; gate: footprint area within 10 % of `size`, no bleed onto faces turned away.
6. **Judge honestly:** Standard view + neutral grey world, grazing light for relief, hard backlight for SSS, EEVEE vs Cycles side by side. Compare against a reference photo with numbers (mean/contrast), not by eye alone.
7. **Bake & ship** (`references/baking-and-export.md`): AO/curvature/normal/channels, `--rebuild-material` for a portable image-based material; gate: baked vs live brightness within 15 %, audit clean, 8-16 px margin, normals OpenGL.

## Scripts

| Script | Job |
|---|---|
| `material_presets` | 37 named presets (`--list`, `--coords auto`, `object`, `rest`, `uv`); metals reject custom colours; `wood_raw`/`wood_varnished` (procedural grain), `cardboard` (kraft, flute bump), workwear/PPE `hi_vis_fabric[_orange]` (EN ISO 20471 xy, mesh weave), `retroreflective_tape` (view-aligned retro lobe), `cotton_tshirt` (jersey weave), `denim` (twill, warp/weft colour), `hard_hat_hdpe` (rough 0.3) - all within `MEASURED_RANGES` |
| `apply_pbr_set` | folder of maps -> material: role detection by name, sRGB/Non-Color, ORM split, AO multiply, DX flip, normal-or-height, UV/BOX, tile size from `bx_texture.json` |
| `wear_layers` | scratches, edge wear, cavity dirt, grime gradient, dust on any Principled material; world-mm capped chips; `auto`/`attr`/`live`/`baked` masks, `--engine` (EEVEE-safe), `--bake-res`; `--densify` (opt-in); `--seed` |
| `decal` | projected image decals via Empty (depth gate, facing gate, opacity, roughness override) |
| `bake_maps` | Cycles bake: ao, curvature, normal (high->low), combined, diffuse, basecolor/roughness/metallic via emission; `--rebuild-material` |
| `material_audit` | 21 rules (colour space, direct normal, fractional metal, albedo/F0 (`ALBEDO_LOW` < linear 0.013, skips metals/emissive), roughness, IOR, emission 0, SSS scale, bump distance, noise detail, Add Shader, missing UV/file, unsaved image, double relief); `--strict`; `--only MAT_OR_OBJ_PREFIX` / `--obj A B` scope the audit (no unrelated meshes) |

## Pitfalls

- **Procedural pattern swims on a rigged garment** -> Object coords are posed positions. `--coords auto` switches deforming meshes to UV (metre-scaled) or `rest_position`. Gate: coord drift <= 1 % pitch.
- **Data map left sRGB** -> bent bumps, wrong gloss (`IMG_COLORSPACE`). Image straight into `Normal` -> needs a Normal Map node.
- **Normal map + displacement together** doubles the relief; BOX projection + tangent-space normal map is wrong (no UV tangents) - the importer switches to Bump.
- `Specular` was renamed `Specular IOR Level` (0.5); `Subsurface IOR` exists only with `RANDOM_WALK_SKIN` (set the method first); `Emission Strength` defaults to **0** on 5.x; `Material.shadow_method` and `Musgrave` node are gone; `use_nodes` is deprecated (trees exist already).
- Edge/cavity attributes interpolate across faces: a big flat quad reads as fully worn. `auto` uses `live` instead and never subdivides; `--densify` is an explicit, reported tri cost.
- Live Bevel/AO masks are Cycles-only and noisy and compare against the flat face normal (smooth-shaded big faces read as wear; it warns). Never feed them into Metallic as a threshold. For EEVEE/export use `attr` or `baked` (auto does this when the target engine is EEVEE); `baked` is one object per material and packs its image.
- `material_audit` on a production scene: pass `--only <material/object prefix>` or `--obj ...`, otherwise every mesh without a material is reported.
- Metal colour is F0: rust/paint are dielectrics (metallic 0). Do not tint metals; use `paint_*` presets for colour.
- Baking needs non-overlapping UVs and overlapping high/low meshes; raise `--cage` if rays miss. Images are not saved with the .blend - bake_maps writes PNGs.
- Hex colours are sRGB; Blender colour fields are linear (`--color` converts).
- `retroreflective_tape` is a Mix Shader of two Principled nodes (retro lobe Normal = `Geometry > Incoming`): it only shows under a light near the camera (headlamp, flash, camera-mounted light); glTF cannot carry it - bake or swap to the grey base for export. Hi-vis orange cannot reach the EN ISO 20471 beta 0.40 without fluorescence (documented in pbr-values.md); a little AgX desaturation of hi-vis yellow is the view transform, not the albedo.

## References

- `references/pbr-values.md` - read for measured value tables: metal F0, dielectric albedo, wood/cardboard, workwear/PPE (hi-vis chromaticity, retroreflection approximation, fabric thread pitch, HDPE), skin, guard rails, the generated preset table.
- `references/colour-and-sockets.md` - read for colour-space rules, Principled v2 sockets, normal-vs-height decision table, DX/GL, ORM, projection, EEVEE-vs-Cycles differences.
- `references/wear-and-dirt.md` - read before building age: layer order, levels, mask sources, the vertex-density trap, recipes, determinism.
- `references/baking-and-export.md` - read when baking, setting texel density/margins/cage, or exporting to glTF/USD.
- `references/skin-eyes-hair.md` - read for skin SSS, eye/cornea, hair, fabric, leather, glass values.
- `references/sources-and-licences.md` - read before fetching textures: CC0 libraries, what is never downloaded, provenance files.
- `../blender/references/api-changes-5x.md` - read when a bpy call fails on 5.x.
