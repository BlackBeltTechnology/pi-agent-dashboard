# Render settings — engine choice, budgets, light paths, colour management

## Pick the engine
| Situation | Engine |
|---|---|
| Iteration, animation with fixed deadline, stylised, many volumes, motion-graphics | **EEVEE** (`compat.eevee_engine_id()` → `BLENDER_EEVEE` on 5.x, `BLENDER_EEVEE_NEXT` on 4.2–4.5) |
| Glass close-ups, interiors with bounce/GI realism, SSS skin, caustic-free hero stills, a *reference* to judge EEVEE against | **Cycles** |
| Product with a plain studio | either; EEVEE final with ray tracing is close, check with `compare_to_reference` |
Rule: iterate in EEVEE/draft, render **one Cycles reference** at the camera you will ship; the subject should be within
~30 % of it and show no engine artefacts (EEVEE: light leaks, missing contact shadows, screen-space reflection holes).
Headless Apple Silicon: Cycles on Metal GPU with `render_preset --device AUTO`.

## Presets (`render_preset`)
| | draft | preview | final |
|---|---|---|---|
| Cycles samples / adaptive thr | 24 / 0.10 | 96 / 0.03 | 512 / 0.01 |
| bounces total / diffuse / glossy / transmission / volume | 4/2/2/4/0 | 6/3/3/6/1 | 12/4/4/8/2 |
| clamp indirect | 5 | 10 | 10 (direct 0) |
| denoise (OIDN, albedo+normal, ACCURATE prefilter) | BALANCED | BALANCED | HIGH |
| resolution % | 50 | 100 | 100 |
| EEVEE samples / ray tracing / RT res | 16 / off / 1:4 | 48 / on / 1:2 | 160 / on / 1:1 |
| EEVEE shadow rays / steps / volume samples + tile | 1/6/32 + 8 | 1/8/64 + 4 | 2/12/128 + 2 |
Always on: adaptive sampling, light tree, caustics **off** (fireflies), `use_persistent_data` (animation, keeps the BVH),
`use_animated_seed` (new noise each frame; pass `--seed N` for a reproducible still). Raise bounces/transmission only when
the image proves it needs it (glass stacks, SSS, interior GI) — film practice is ~3 bounces + clamped indirect + faked bounces.
Every setter is guarded: a property that does not exist on the running build appears in `skipped`, not as a crash.

## Noise as a number
`compare_to_reference --render a.png --noise-pair b.png` (same frame, different `--seed`): per-image noise =
std(a−b)/√2 on display luma. ✔ 4 spp → 0.039, 64 spp → 0.006 on the test crate. Gate: finals ≤ 0.01, drafts ≤ 0.03.
Denoising (OIDN) hides noise but also detail; judge on the denoised image, check texture detail survives.

## Colour management (display-referred values measured on 5.3, scene-linear grey in → display out)
| View transform | 0.18 | 0.8 | 1.0 | 4.0 | 16 |
|---|---|---|---|---|---|
| Standard | 0.459 | 0.906 | 1.0 | 1.0 | 1.0 (clips) |
| AgX | 0.459 | 0.737 | 0.769 | 0.914 | 0.996 |
| AgX + Punchy | 0.345 | 0.651 | 0.690 | 0.871 | 0.976 |
| Khronos PBR Neutral | 0.412 | 0.882 | 0.937 | 0.992 | 0.996 |
| ACES 2.0 | 0.349 | 0.663 | 0.706 | 0.898 | 0.973 |
- **AgX** for scenes (hides clipping, soft roll-off); **Khronos PBR Neutral** when brand/product colour must survive
  (white-furnace brand-colour error ≈ 4/255 Neutral vs 27–42/255 AgX — reported by the scenario-labs skill, **not re-measured here**); ACES 2.0 / AgX High Contrast for skin with punch.
- `look` enum depends on the view transform: set the transform first (`render_preset.apply_color` does).
- Save **EXR** (linear, 16/32-bit) as master and PNG for display; AgX hides clipping, so read the EXR to judge highlights.
- 5.x: `image_settings.media_type='MULTI_LAYER_IMAGE'` then `file_format='OPEN_EXR_MULTILAYER'`; `media_type='IMAGE'`
  must be restored *before* setting `PNG` (`render_preset` does).

## EEVEE 5.x settings that matter
`use_raytracing` (screen-space GI/reflections; off in a factory scene), `ray_tracing_options.resolution_scale` (`'1'`,`'2'`,`'4'`,…
strings), `fast_gi_*`, `shadow_ray_count`, `shadow_step_count`, `use_volumetric_shadows`, `volumetric_end` (default 100 m!),
`volumetric_samples`, `volumetric_tile_size` (`'2'` finest), per-light `use_shadow_jitter`. Gone: `use_gtao`, `use_ssr`,
`use_bloom`, `use_soft_shadows`, `light.use_contact_shadow`.

## Passes / AOVs (`render_preset --passes`)
`z, mist, normal, position, vector, uv, ao, emit, environment, shadow, diffuse, glossy, transmission, subsurface,
cryptomatte, object_index, material_index, shadow_catcher, denoising_data`. Mist: `world.mist_settings.start/depth/falloff`;
the pass **rises with distance** ✔ (0 near → 1 far, as the compositor sees it). Write multilayer EXR with
`--exr-multilayer` (16-bit DWAA). Light groups (Cycles): `view_layer.lightgroups.add(name=...)` + `light_object.lightgroup = name` — **unverified here**.

## Output hygiene
Even dimensions for H.264/H.265; `scale_length` = 1; set camera before judging lighting (lighting is view-dependent);
render stills with `render.render_still`, sequences with `render_frames`.
