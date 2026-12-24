# Baking: AO, curvature, normals, channels - and shipping materials to EEVEE / glTF

Bake when: the target is not Cycles (EEVEE load time, glTF/USD export, game/web engines), when a procedural stack is too slow, or when a
mask must be thresholded without sampling noise. Bake **last**, from a finished look.

## Command map (`scripts/bake_maps`, always CPU Cycles, no denoise)

| Need | Maps | Notes |
|---|---|---|
| Contact shadows in the albedo / ORM texture | `ao` | Non-Color. Multiply into Base Color at factor 1 (render) or keep in ORM R (glTF/game) |
| Edge/cavity mask for a shader or for wear | `curvature` | 0.5 flat, >0.5 convex, <0.5 concave; built from `bx_edge`/`bx_cavity` (run `wear_layers.compute_edge_attrs` first) |
| Detail of a high-poly on a low-poly | `normal` with `--high H1 H2 --cage 0.02` | tangent space, **OpenGL (+Y)**; selected-to-active; cage extrusion ~ 1-3 % of object size |
| Freeze a procedural/wear material | `basecolor roughness metallic` (+ `normal`, `ao`) | each channel goes through a temporary Emission shader; the node graph is restored afterwards |
| Lit lookdev snapshot | `combined` / `diffuse` | not for reuse as PBR input (lighting is baked in) |
| Portable material from the maps | `--rebuild-material NAME` | replaces the live graph by plain image nodes (UV, Non-Color data maps) - audit-clean, glTF-friendly |

Un-baked texels are pre-filled with a neutral value (AO white, normal 0.5/0.5/1, curvature 0.5, base 0.5 grey), so gutters never carry black halos
and the image statistics describe the surface.

## Settings that matter

- **Resolution / texel density:** px per metre = resolution x UV-island fraction / world size. Aim for 512-1024 px/m on hero props (2K for a 2-3 m object), 128-256 px/m for background; keep density uniform between neighbouring parts.
- **Margin:** 8-16 px (`--margin`); `EXTEND` margin type. Too small -> seams show when mip-mapped.
- **Samples:** AO 16-64 (noise shows in the dark regions first), channel/emit bakes 4-8 are exact (no sampling), normal 4-16, combined 64+.
- **Cage:** if rays miss, raise `--cage`; if wrong surfaces are hit, lower it or set `--max-ray`. Low and high poly must overlap in space (same origin, scale applied).
- **UVs:** non-overlapping 0..1 islands for baking (the repeating UVs of a tiling material must be replaced). `ensure_uv` smart-projects only when no UV exists - for finals use a real unwrap/trim sheet.
- **Colour space:** colour maps `sRGB`, data maps `Non-Color` (the script sets it before baking). Save 8-bit PNG for colour, 16-bit/EXR for height.
- Images are **never saved with the .blend by a script** - bake_maps writes PNGs explicitly; keep the paths in your own manifest (`audit` flags unsaved generated images).

## glTF / USD hand-off

- Principled -> glTF exporter understands Base Color, Metallic, Roughness, Normal (via Normal Map node), Emission, Alpha, Coat/Sheen/Transmission/IOR extensions. It does **not** understand procedural nodes - bake them (`--rebuild-material`).
- glTF wants ORM in one texture (R=AO, G=roughness, B=metallic): pack with numpy or the exporter's "glTF Material Output" group; the rebuilt material keeps channels separate for clarity.
- Keep `Metallic` binary, albedo inside 30..240 sRGB and roughness >= 0.03 so every engine's shading agrees (`material_audit --strict` before export).
- Scale applied, normals OpenGL, one UV map per mesh (`UVMap`), no node groups on export materials.

## Round-trip gate used by the tests

Bake a worn material (basecolor/roughness/metallic/ao/normal at 256 px, 8 samples), rebuild it, render both: mean brightness on the object within
15 % and mean absolute per-pixel difference <= 0.06 (measured 0.0035 on a beveled crate).
