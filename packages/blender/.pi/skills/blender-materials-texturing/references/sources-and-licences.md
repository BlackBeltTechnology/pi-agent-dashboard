# Texture & asset sources, licences, attribution

| Source | Licence | What | Access |
|---|---|---|---|
| Poly Haven (polyhaven.com) | **CC0 1.0** (https://polyhaven.com/license) | PBR texture sets (diff, nor_gl/nor_dx, rough, arm, disp, ...), HDRIs, models | the user downloads the map files into the project, one folder per set |
| ambientCG (ambientcg.com) | **CC0 1.0** (https://docs.ambientcg.com/license/) | PBR material zips (`Color, NormalGL/DX, Roughness, Metalness, AmbientOcclusion, Displacement`), physical size in the API | the user downloads and unzips the set into the project |
| Poliigon, Quixel/Fab, Textures.com, 3DTextures | **not CC0** - per-asset licences/credits | - | never fetched; use only with the user's own account/licence |
| Material Maker / Substance / Blender procedural | your own output | procedural graphs, bake with `bake_maps` | - |

Nothing here downloads anything. Keep the licence next to the maps. An optional `bx_texture.json` in the folder (`{"tile_size_m": 1.5, "license": "CC0-1.0"}`)
is read by `apply_pbr_set`. CC0 needs no attribution, but credit is good practice.

Physical size: Poly Haven `dimensions` are millimetres (largest side used), ambientCG `dimensionX` is centimetres; store metres as
`tile_size_m`, and `apply_pbr_set --projection BOX` uses it as the texture repeat so bricks come out brick-sized.

## Choosing a set
Prefer 1K-2K for props seen at <= 1 m of screen width, 4K only for hero surfaces/close-ups; `arm` packs (3 maps in 1 file) beat separate AO/rough/metal.
Check for visible repetition at the distance you render (break it with a second, larger-scale noise layer or `wear_layers` grime).
