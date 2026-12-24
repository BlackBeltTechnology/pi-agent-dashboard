# Blender 4.2 → 5.x Python API migration table

Legend: **✔ 5.3** = probed/executed on Blender 5.3.0 headless. **docs** = taken from release notes / API docs, *not* re-verified here (usually
4.x behaviour that cannot be run on 5.3). When in doubt, probe the target build with `blender_python`.

Rows marked ⚙ differ between versions: branch on `bpy.app.version` when a script must run on both.

## Render engines & settings

| Topic | 4.2 – 4.5 | 5.0+ (5.3 verified) | Notes |
|---|---|---|---|
| EEVEE engine id ⚙ `compat.eevee_engine_id()` | `BLENDER_EEVEE_NEXT` (docs) | `BLENDER_EEVEE` ✔ 5.3 (`render.engine` enum = `BLENDER_EEVEE`, `BLENDER_WORKBENCH`, `CYCLES`) | ≤4.1 also `BLENDER_EEVEE` (legacy engine, different settings) |
| EEVEE legacy settings | `use_gtao`, `use_ssr`, `use_bloom`, `use_soft_shadows`… gone since 4.2 (docs) | still gone ✔ 5.3 (`hasattr(scene.eevee, 'use_gtao') == False`) | Use `use_raytracing`, `ray_tracing_method` (`PROBE`/`SCREEN` ✔), `fast_gi_*`, `shadow_*`, `taa_render_samples` ✔ |
| EEVEE samples | `scene.eevee.taa_render_samples` | same ✔ | |
| Material transparency | `blend_method` + `shadow_method` (≤4.1) → 4.2 `surface_render_method` `DITHERED`/`BLENDED` | `surface_render_method` ✔ default `DITHERED`; `blend_method` still readable ✔; `Material.shadow_method` **gone** ✔ | |
| Cycles denoiser | OIDN / OptiX | `scene.cycles.denoiser` enum on Apple = only `OPENIMAGEDENOISE` ✔ | OptiX appears only with an NVIDIA backend |
| Cycles GPU | `preferences.addons['cycles'].preferences` → `compute_device_type` (`CUDA/OPTIX/HIP/METAL/ONEAPI`), `refresh_devices()`/`get_devices()`, set `device.use`, then `scene.cycles.device='GPU'` | same ✔ (Apple M5: types `NONE`,`METAL`; devices `Apple M5 Pro` CPU + `Apple M5 Pro (GPU - 20 cores)`) | |
| Colour management | AgX default since 4.0; looks named `AgX - Punchy` etc. (docs) | view transforms ✔: `Standard, ACES 1.3, ACES 2.0, Khronos PBR Neutral, AgX, Filmic, Filmic Log, False Color, Raw`. AgX looks ✔: `None, AgX - Punchy, AgX - Greyscale, AgX - Very High Contrast, AgX - High Contrast, AgX - Medium High Contrast, AgX - Base Contrast, AgX - Medium Low Contrast, AgX - Low Contrast, AgX - Very Low Contrast` | The **look list depends on the current view transform** (Filmic → `Very High Contrast`…, no prefix). Set the transform first, then the look. |
| Dynamic enum discovery | – | `prop.bl_rna.properties['look'].enum_items` is **context-filtered** (returned only `NONE`) ✔ | Assign an invalid value and read the valid identifiers from the `TypeError` text |
| Video output | `image_settings.file_format = 'FFMPEG'` + `render.ffmpeg.*` | 5.0 adds `image_settings.media_type` (`IMAGE`, `MULTI_LAYER_IMAGE`, `VIDEO`) ✔ exists; setting `media_type='VIDEO'` gives `file_format == 'FFMPEG'` ✔ and `file_format='FFMPEG'` is still accepted ✔ | Set `media_type` first on 5.x (guard with `hasattr`). `ffmpeg.format` ✔ MPEG4/MKV/WEBM/…, `ffmpeg.codec` ✔ H264/H265/AV1/… |
| `scene.use_nodes`, `world.use_nodes`, `material.use_nodes` | needed to enable nodes | still present but **deprecated, "expected to be removed in 6.0"** ✔ (DeprecationWarning). New materials/worlds already have node trees ✔ (`Principled BSDF` + `Material Output`) | Don't toggle them; just use `.node_tree` |

## Compositor

| Topic | 4.x | 5.x (5.3 verified) |
|---|---|---|
| Node tree location | `scene.use_nodes = True; scene.node_tree` (docs) | `scene.compositing_node_group` (a `CompositorNodeTree` datablock, **None by default** ✔). Create: `g = bpy.data.node_groups.new("Comp", "CompositorNodeTree"); scene.compositing_node_group = g` ✔ |
| Output node | `CompositorNodeComposite` | **removed** ✔ (`Node type CompositorNodeComposite undefined`). Add an interface output `g.interface.new_socket("Image", in_out='OUTPUT', socket_type='NodeSocketColor')` and link into a `NodeGroupOutput` ✔ (renders correctly: an `Invert` node inverted the frame) |
| Render Layers | `CompositorNodeRLayers` | same ✔ (outputs `Image`, `Alpha`, …) |
| Mix | `CompositorNodeMixRGB` | **missing** ✔; `CompositorNodeMix` also missing ✔ — use `ShaderNodeMix` (works in compositor trees ✔) |
| Nodes confirmed present ✔ | | `Invert, Blur, Lensdist, ColorBalance, Glare, OutputFile, Group, AlphaOver, CurveRGB, Filter, Zcombine, Defocus, BokehBlur, Cryptomatte, Split, Scale, CombineColor, Denoise, Normalize, BrightContrast, HueSat, Tonemap, DilateErode, Levels, Translate, Viewer` (all `CompositorNode…`) |
| Confirmed missing ✔ | | `CompositorNodeGamma`, `CompositorNodeVignette`, `CompositorNodeComposite`, `CompositorNodeMixRGB`, `CompositorNodeMix` |
| File Output node | `node.file_slots[i]`, `layer_slots` (docs) | `node.file_output_items` ✔ attribute exists (also `directory`, `file_name`, `format`, `active_item_index`) — item API not exercised, unverified |
| `render.use_compositing` | ✔ | ✔ `True` by default in a fresh scene |

## Animation (slotted actions) ⚙

| Topic | ≤4.3 | 4.4 | 5.0+ (5.3 verified) |
|---|---|---|---|
| `action.fcurves` | list of F-curves | still works, deprecated (docs) | **removed** ✔ (`hasattr(action,'fcurves') == False`). Also `action.groups` removed ✔ (groups live on the channelbag: `bag.groups` ✔) |
| Structure | flat | layered/slotted introduced (docs) | `action.slots`, `action.layers[].strips[]` (`type='KEYFRAME'`), `strip.channelbag(slot, ensure=True)` → `.fcurves` ✔ |
| Read curves ⚙ | `action.fcurves` | – | walk `action.layers[].strips[].channelbag(slot).fcurves` for each slot ✔ |
| Keyframing | `obj.keyframe_insert(...)` | same | same ✔: auto-creates slot `OB<name>` (e.g. `OBCube`), layer, strip, channelbag; `obj.animation_data.action_slot` is set ✔ |
| Manual build ✔ | `action.fcurves.new(path, index=)` | – | `slot = action.slots.new(id_type='OBJECT', name='Cube')`; `layer = action.layers.new('L')`; `strip = layer.strips.new(type='KEYFRAME')`; `bag = strip.channelbag(slot, ensure=True)`; `fc = bag.fcurves.new('location', index=0)`; `fc.keyframe_points.insert(frame, value)` |
| Shortcut ✔ | – | – | `action.fcurve_ensure_for_datablock(datablock, data_path, index=0)` exists ✔ |
| Assign ✔ | `ad.action = a` | – | **Assigning an action does NOT auto-pick a slot** when the slot name does not match (`animation_data.action_slot` was `None` after `ad.action = a`) ✔. Set `ad.action_slot = slot` too. |
| Introspection ✔ | | | `animation_data.action_slot`, `action_suitable_slots`, `last_slot_identifier`; `slot.identifier` (`OBCube`), `slot.name_display` (`Cube`), `slot.target_id_type`; `action.frame_range`, `action.curve_frame_range`, `action.is_action_layered`, `is_action_legacy` |
| Keyframe point | `co, interpolation, easing, handle_left_type, handle_right_type, handle_left` ✔ | | same ✔ |
| Sequencer | `sequence_editor.sequences`, `.sequences_all` | – | **renamed** `sequence_editor.strips`, `.strips_all` ✔ (`sequences*` absent ✔) |

## Shading — Principled BSDF v2 (since 4.0)

Socket names on 5.3 ✔ (full list): `Base Color, Metallic, Roughness, IOR, Alpha, Thin Wall, Normal, Weight, Diffuse Roughness,
Subsurface Weight, Subsurface Radius, Subsurface Scale, Subsurface IOR, Subsurface Anisotropy, Specular IOR Level, Specular Tint,
Anisotropic, Anisotropic Rotation, Tangent, Transmission Weight, Transmission Dispersion Scale, Transmission Dispersion Abbe Number,
Coat Weight, Coat Roughness, Coat IOR, Coat Tint, Coat Normal, Sheen Weight, Sheen Roughness, Sheen Tint, Emission Color,
Emission Strength, Thin Film Thickness, Thin Film IOR`. (`Diffuse Roughness` is new in 5.x; `Thin Film *` since 4.2 — docs.)

| Legacy (≤3.6) name ⚙ `compat.principled_input` | v2 name |
|---|---|
| `Subsurface` | `Subsurface Weight` |
| `Subsurface Color` | removed (docs) → uses `Base Color` |
| `Specular` | `Specular IOR Level` (default 0.5 ✔) |
| `Specular Tint` | now a **colour** socket ✔ (`RGBA`) |
| `Transmission` | `Transmission Weight` |
| `Clearcoat`, `Clearcoat Roughness`, `Clearcoat Normal` | `Coat Weight`, `Coat Roughness`, `Coat Normal` |
| `Sheen` / `Sheen Tint` | `Sheen Weight` / `Sheen Tint` (colour) |
| `Emission` | `Emission Color` + `Emission Strength` (**default strength 0.0** ✔, colour white — set strength > 0 to glow) |
| `Subsurface Radius` | unchanged, `VECTOR` ✔ |

Node properties ✔: `node.distribution` (`MULTI_GGX`), `node.subsurface_method` (`RANDOM_WALK`).

| Node | Status on 5.3 ✔ |
|---|---|
| `ShaderNodeTexMusgrave` | **removed** (4.1: merged into Noise Texture — `noise_type`, `Detail/Roughness/Lacunarity` inputs; docs for the merge) |
| `ShaderNodeMixRGB` | still exists ✔ (legacy); prefer `ShaderNodeMix` (`data_type='RGBA'`, `blend_type`) |
| `ShaderNodeBsdfSpecular` | missing ✔ (EEVEE-legacy; only `ShaderNodeEeveeSpecular` remains) |
| present ✔ | `Bevel, TexNoise, TexBrick, TexGabor (new), Bump, Displacement, AmbientOcclusion, BsdfToon, BsdfSheen, BsdfGlass, BsdfHairPrincipled, VectorMath, ValToRGB, TexImage, Mix` |

## Mesh & modifiers

| Topic | Status |
|---|---|
| `Mesh.use_auto_smooth` | **removed** (4.1) ✔ absent. Also absent ✔: `calc_normals`, `calc_normals_split`, `create_normals_split`, `free_normals_split`. Present ✔: `normals_domain`, `corner_normals`, `attributes`, `color_attributes` (`vertex_colors` still there) |
| Smooth by angle ✔ | `bpy.ops.object.shade_smooth_by_angle(angle=rad)` writes the `sharp_edge` attribute, **no modifier**. `bpy.ops.object.shade_auto_smooth(use_auto_smooth=True, angle=rad)` adds a **`Smooth by Angle`** Geometry-Nodes modifier (`type 'NODES'`). Adding the modifier directly from the essentials asset via `modifier_add_node_group(asset_library_type='ESSENTIALS', …)` returned `CANCELLED` in background — **unverified**; use the two ops above |
| Importers ✔ present | `wm.obj_import`, `wm.stl_import`, `wm.ply_import`, `wm.usd_import`, `wm.alembic_import`, `wm.fbx_import`, `import_scene.fbx`, `import_scene.gltf`, `export_scene.gltf`, `import_anim.bvh`; legacy `import_scene.obj`/`import_mesh.stl`/`import_mesh.ply` also still registered on 5.3. Prefer the `wm.*_import` C++ versions (fast) |
| Armature bone collections ✔ | `armature.collections`, `collections_all`; the 3.x `armature.layers` is **gone** ✔ (`bone.layers` per docs) |

## Operators & context

| Topic | Status |
|---|---|
| Context override | `bpy.ops.x(override_dict, …)` was removed in 4.0 (docs). Use `with bpy.context.temp_override(active_object=o, selected_objects=[o]): bpy.ops...` ✔ works headless on 5.3 |
| Prefer data API | `bpy.data.objects.new` / `bpy.data.meshes.new` + `bmesh` do not need a context and never `CANCELLED` — use them in scripts; `bpy.ops` only when no data-API equivalent exists |
| Poll failures | `RuntimeError: Operator bpy.ops.… poll() failed, context is incorrect` → wrong mode/active object; set `view_layer.objects.active`, call `bpy.ops.object.mode_set(mode='OBJECT')`, or use `temp_override` |
| `bpy.ops.wm.read_factory_settings(use_empty=True)` ✔ | resets everything **including enabled add-ons/extensions**; remove the datablocks instead to keep e.g. MPFB loaded |
| Python | Blender 5.3 embeds Python **3.13** ✔, numpy 2.x ✔ (`2.3.4`) |

## Traps found while authoring the collection (verified on 5.3)

| Area | 4.x | 5.x | Use |
|---|---|---|---|
| Geometry Nodes modifier inputs | `mod["Socket_2"] = v` | raises `TypeError`; values in `mod.properties.inputs[id]`; Object/Collection sockets are `{'value','type'}` groups → set `["value"]` (direct ID assignment corrupts it, next `view_layer.update()` hangs) | assign `["value"]` on 5.x, the property itself on 4.x |
| Curves for Follow Path | — | `bpy.data.curves.new()` has `use_path=False` by default → Follow Path silently does nothing | set `curve.use_path = True` |
| Timeline markers | — | survive datablock-level resets | call `scene.timeline_markers.clear()` |
