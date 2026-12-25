# Colour spaces, Principled v2 sockets, normal/height rules

## Colour space by role (the #1 cause of "my material looks wrong")

| Map | Colour space | Where it plugs in |
|---|---|---|
| Base colour / albedo / diffuse, emission colour, decals, hand-painted colour | **sRGB** | `Base Color`, `Emission Color` |
| Roughness, gloss, metallic, AO, ORM/ARM, opacity, height/displacement, masks, curvature | **Non-Color** | `Roughness`, `Metallic`, `Alpha`, Mix factors, Bump/Displacement `Height` |
| Normal map | **Non-Color** | image -> **Normal Map node** -> `Normal` (never image -> `Normal` directly) |

- `scripts/_mat_lib.py:colorspace_for_role(role)` returns the rule; `apply_pbr_set` applies it; `material_audit` checks it
  (`IMG_COLORSPACE`, `NORMAL_DIRECT`). Role is read from the file name first, from the socket the image feeds second.
- Hex/colour pickers: Blender colour fields are **linear**. A designer's `#C8202A` must be converted (`_mat_lib.hex_to_linear`).
- EXR/float height maps are Non-Color too. 16-bit PNG is the minimum for displacement (8-bit terraces).
- View transform for judging: `Standard` for albedo/value checks, `AgX` (default) or `Khronos PBR Neutral` for beauty/product colour.

## Principled BSDF v2 socket names (5.x)

`Base Color, Metallic, Roughness, IOR, Alpha, Normal, Diffuse Roughness (5.x), Subsurface Weight/Radius/Scale/IOR/Anisotropy,
Specular IOR Level (0.5), Specular Tint (colour), Anisotropic, Anisotropic Rotation, Tangent, Transmission Weight,
Coat Weight/Roughness/IOR/Tint/Normal, Sheen Weight/Roughness/Tint, Emission Color/Strength, Thin Film Thickness/IOR`.
`Thin Wall` is a boolean input (window panes: no refraction offset). `Subsurface IOR` only exists when
`bsdf.subsurface_method = 'RANDOM_WALK_SKIN'` - **set the method before the inputs**, otherwise `principled_input` raises.

## One relief source: normal map OR height, never both

Both encode the same shape; together the relief is applied twice (`NORMAL_PLUS_DISPLACEMENT`).

| Situation | Use |
|---|---|
| UV-mapped, has normal map | Normal Map node (strength 1; DirectX map -> flip green) |
| No normal map, has height | Bump node: `Distance` = real height range in metres (0.002-0.02 for bricks/bark), Strength 0.5-1 |
| Box/triplanar projection (no UVs) | **Bump from height** - tangent-space normal maps need UV tangents |
| Silhouette must change (bricks, rocks seen at grazing angles) | true Displacement: Simple Subdivision (or adaptive in Cycles), `mat.displacement_method = 'DISPLACEMENT'`, `Scale` = real height, `Midlevel 0.5`, Cubic interpolation, 16-bit source; drop the normal map |

`apply_pbr_set --height-as auto|bump|displacement|none` implements exactly this table.

## OpenGL vs DirectX normals

Poly Haven ships `nor_gl` and `nor_dx`; ambientCG `NormalGL`/`NormalDX`; Blender wants **OpenGL (+Y)**. DirectX maps get the
green channel inverted (`1 - G`); the script does it from the name (`normal_dx`) or `--flip-green`. Symptom of a wrong
flip: bumps look like dents, lighting from above reads as lighting from below.

## ORM / ARM packing

R = ambient occlusion, G = roughness, B = metallic (glTF / Unreal / Poly Haven `arm`). Wire with Separate Color: G -> Roughness,
B -> Metallic, R -> AO multiply on Base Color (factor 1; for glTF export keep AO in the ORM texture instead of baking it into colour).
Gloss maps are roughness inverted (Invert node).

## Projection and UVs

- **UV** is required for deformation (rigged/animated meshes), baked maps, and tangent-space normals. `ensure_uv(obj)` smart-projects when missing.
- **Box / triplanar** (Image Texture `projection='BOX'`, blend 0.2, Texture Coordinate `Object`) needs no UVs but the object must have **scale applied**
  and it follows the object (not world) coordinates, so it swims on deforming meshes. Mapping scale = 1 / physical tile size in metres
  (`--tile-size`; or `tile_size_m` in the folder's `bx_texture.json`).
- Procedural noise on **Object** coordinates stays stable under UV edits but **swims on deforming meshes** (armature,
  shape keys, cloth): Object = evaluated (posed) positions. `build_preset(..., coords=)` / `--coords` picks the space:
  `auto` (default) = `object` on rigid meshes; on deforming ones `uv` when a UV map exists (active UV x
  `uv_metre_scale(obj)` = sqrt(3D area / UV area), so pitch stays in metres; warp follows U - author UVs with the grain
  straight and similar island scale), else `rest` (Attribute node `rest_position`, filled by
  `Object.add_rest_position_attribute` = positions before modifiers/shape keys; object space, metres, no seams).
  Every object that shares a `rest` material needs `enable_rest_position(obj)`, otherwise the attribute reads 0 and the
  pattern goes flat. Generated coords are also undeformed but bbox-normalised (no metric pitch).
  Gate: texture coord at a tracked vertex moves <= 1 % of thread pitch between poses.

## EEVEE vs Cycles (5.x)

- `Bevel` and `Pointiness` nodes are Cycles-only; EEVEE shows no Bevel edges. `Ambient Occlusion` node works in both but differs.
  `wear_layers` therefore never picks `live` masks for an EEVEE target (`auto` -> `baked`/`attr`) and warns on an explicit `live`.
  `wear_layers --mask-source attr` (default) writes the masks to mesh attributes so both engines agree.
- Glass/refraction in EEVEE needs ray tracing; material `surface_render_method = 'DITHERED'` (default) for opaque/alpha cut-out, `'BLENDED'` for sorted translucency.
- Thresholded live masks give fractional metallic at any sample count; threshold **baked** or attribute masks instead.
