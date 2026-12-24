---
name: blender-lighting-render
description: Photoreal lighting and rendering in headless Blender - light rigs in real W/m2, sky/HDRI worlds, Cycles/EEVEE presets, AgX exposure, fog, DOF, bloom/grain compositor, frame ranges, render-vs-photo matching. Use for "light the scene", "make it photorealistic", "too dark/blown out/flat", "HDRI", "EEVEE or Cycles", "fireflies/noise", "fog", "bokeh", "film grain", "match this photo's lighting".
---

# blender-lighting-render — photoreal lighting, render setup, post, animation rendering

Takes a modelled + textured scene with a camera and makes it **look lit and photographed**, measurably. Every script reports its numbers as JSON.
**Siblings:** modelling → `blender-hard-surface-modeling` / `blender-reference-modeling`; surfaces, skin, wear →
`blender-materials-texturing`; camera paths, framing, orbit/turntable shots, rack focus keys → `blender-camera-cinematography`;
motion → `blender-object-animation` / `blender-character-animation`. Pipeline order: … → camera → **lighting/render**.

## Run the scripts

Scripts run through the `blender_craft` tool (MCP server `blender-wasm`) or `pi-blender craft <skill> <script> … -- <args>` in a shell. `args: ["--help"]` prints a script's flags. Path flags take project-relative paths. Files appear below `outputDir` (default `blender-out`) and only when the script succeeds; a failed gate is `gate-failed` with the numbers in `result`. `backend: "wasm"` (default) works on the live `blender_*` scene, `backend: "native"` runs an installed Blender per call. **Pick one backend per workflow**: a `.blend` does not cross over, a GLB does. A script that clears the scene needs `reset: true` while the live scene holds work. The references name internal helpers (`_…_lib`, functions) to say which code applies a rule; only the scripts below can be called.

```json
blender_craft {"skill": "blender-lighting-render", "script": "light_rig",
  "args": ["--blend", "scene.blend", "--rig", "studio", "--subject", "Crate", "--key-irradiance", "3", "--save", "lit.blend"]}
```

Rigs, worlds, fog and post run on both backends; **Cycles presets, `scene_audit --measure` and `render_frames` are native only**. For one quick still of the live scene or of a GLB use the `render` tool instead.

| Script | Job | Key options |
|---|---|---|
| `scene_audit` | static flags (no camera/lights, default sun 10, sky disc, world fog, odd size, DOF default focus) + measured luma | `--blend`; `--measure --measure-percent 25` (native) |
| `light_rig` | studio / product / overcast / sunny / industrial rig sized by irradiance, world included; idempotent | `--rig --subject --key-irradiance --fill-ratio --key-kelvin --elevation --bearing --save` |
| `world_hdri` | solid / procedural sky / local HDRI (+ sun extraction, backdrop) | `--mode sky --elevation 35 --bearing 135`; `--mode hdri --hdri studio.hdr --rotation 90 --sun-from-hdri --backdrop R G B` |
| `render_preset` (native) | draft/preview/final per engine + AgX/Neutral/exposure, DOF, motion blur, passes, multilayer EXR | `--engine CYCLES --quality final --res 1920 1080 --view agx --look --exposure --dof-fstop --focus-object NAME --motion-blur --passes --percent --save`; `draft` = 50 % (see `applied.effective_res`, `--percent 100` for full size) |
| `fog` | fog slab (Cycles+EEVEE) or mist-pass fog; visibility ↔ density | `--mode volume --visibility M --color R G B` |
| `post_fx` | 5.x compositor chain: mist, bloom, lens dist/CA, vignette, grade, grain | `--bloom 0.25 --ca 0.03 --vignette 0.25 --grain 0.015 --distortion --grade --clear` |
| `render_frames` (native) | frame range with a time budget, shards, ETA | `--blend final.blend --start 1 --end 60 --budget-seconds 500 --shard i/n --dry-run` |
| `compare_to_reference` | exposure stops, contrast, colour cast, luma EMD, 4×4 light layout, noise RMS → advice | `--render shot.png --reference photo.jpg [--noise-pair other_seed.png]` |

`render_frames` starts from an empty output folder on every call: it cannot see frames of an earlier call. Render in chunks: set `--budget-seconds` below `timeoutSec` (max 600), then continue with `--start` = last `rendered_frames` entry + 1 while `remaining` > 0. A call that times out commits nothing.

## Procedure (gate = a number, not a feeling)
1. **Audit the inputs.** `scene_audit`. Gate: `flags` empty or each one consciously accepted; units 1 BU = 1 m (light falloff and DOF need real metres); camera exists and is final (lighting is view-dependent).
2. **Choose engine, iterate in draft.** EEVEE/`draft` to place lights, one Cycles reference later (`references/render-settings.md`). Gate: draft render < ~10 s at 50 %.
3. **Controlled base + key.** `light_rig` (near-black world for studio/product; sky/overcast outdoors) or `world_hdri`. Think in **irradiance**: key 3 W/m² puts a white card at 0.76 linear (AgX 0.74); a sunny day is sun 3–5 + sky ≈ 20 %. Gate: rig `flags` empty (key ≥ 20° off camera axis, fill/key ≤ 0.7); `expected_white_card` in the result matches a probe within ±10 %.
4. **Exposure with the view transform**, never by scaling lamps: `render_preset --exposure ±stops`, AgX for scenes, Khronos Neutral for product colour (`references/render-settings.md` table). Gate: `scene_audit --measure` → mean display luma 0.15–0.5, clipped ≤ 1 %, p5–p95 contrast ≥ 0.25, black ≤ 40 %.
5. **Separate and shape.** Subject owns the highest value group; dim the surround before brightening the subject; rim on the key side; big source = soft, small = texture/grit. Add `fog` for depth (shallow slab, never world volume), DOF (`--dof-fstop`, focus_object), motion blur only for film looks (`references/atmosphere-dof-motion.md`).
6. **Match a reference when there is one.** `compare_to_reference`; follow the first `advice` line per iteration. Gate: `pass` true — mean luma Δ ≤ 0.06, luma EMD ≤ 0.08, contrast ratio 0.75–1.25, |exposure| ≤ 0.5 stops, `region_max_abs` ≤ 0.15 (`references/photoreal-checklist.md`).
7. **Finish.** `post_fx` with restraint (bloom 0.1–0.4, CA 0.02–0.05, vignette 0.2–0.4, grain 0.01–0.03); re-run step 4's gates on the finished frame.
8. **Final render.** `render_preset --quality final` (+ `--passes`, `--exr-multilayer` if comp/grade follows). Gate: noise (`--noise-pair`, two seeds) ≤ 0.01; no fireflies; EEVEE finals within ~30 % of the Cycles reference on the subject.
9. **Animation.** Probe 3 frames for `seconds_per_frame`, then `render_frames` in chunks (above). Gate: `remaining: 0` over the whole range, even frame size, mean-luma outliers across shots ≤ 0.5 stop (`references/animation-rendering.md`).
10. **Report** the light table (name, kind, W, irradiance, kelvin), the engine/preset, measured luma/noise numbers, and what was not verified.

## Pitfalls (5.x, mostly verified on 5.3 — details in the references)
- `render_preset` `draft` renders at **50 %** resolution: `applied.effective_res` reports the real output size; pass `--percent 100` when the draft must be full-size. `focus_object`/`focus_distance` without `dof_fstop` > 0 are ignored (listed in `skipped`); `focus_object` takes a name, an unknown one -> `KeyError` naming it.
- `bpy.data.lights.new` energy is 10 for every type (a 10 W/m² sun). Always set energy; sun = W/m², others = watts.
- Sun elevation: `rotation_x = 90 − elevation`; a Sky Texture's `sun_rotation` is the compass **bearing**. EEVEE ignores the sky's sun disc → add a Sun light. Sky strength 1 without disc ≈ 10–18 W/m², with disc ≈ 100 W/m².
- Sky types on 5.x are `SINGLE_SCATTERING` / `MULTIPLE_SCATTERING` (no `NISHITA`) — `world_hdri` picks one.
- Compositor: `scene.compositing_node_group` still works but **5.3 deprecates it** (compositor effects); node options are input sockets (Glare `Type` = `'Bloom'`); `Composite`, `MixRGB`, `Vignette`, `Texture` nodes are gone; `Image Coordinates` needs its `Image` input wired or returns a constant. See `references/compositor-5x.md`.
- Never fog the world Volume in a sunlit scene (everything → black); fog volume meshes need closed outward normals; EEVEE fog stops at `volumetric_end` (100 m).
- `light.temperature` is luminance-normalised: measure luma, not one channel. `light.use_shadow_jitter` (per light) is what gives EEVEE correct soft shadows.
- AgX hides clipping — judge highlights on the linear EXR. `look` enum depends on the view transform: set the transform first.
- MENU sockets take display strings; Color Balance has two `Gain` sockets (VALUE + RGBA) — pick by type.
- Re-running scripts replaces the previous rig (objects tagged `bx_rig`) — never stack lights by calling a rig twice.
- HDRIs are local project files: nothing is downloaded (Poly Haven HDRIs are CC0; the user fetches them).

## References
- `references/lighting-recipes.md` — read for light units/maths, rig geometry, sun/sky/HDRI conventions, linking/portals/gobos, colour temperatures.
- `references/render-settings.md` — read when choosing engine/samples/denoise/bounces, colour management tables, EEVEE 5.x settings, passes, noise numbers.
- `references/compositor-5x.md` — read before touching the compositor in 5.x (what exists, sockets, recipes with measured values).
- `references/atmosphere-dof-motion.md` — read for fog rules, density/visibility, DOF maths, motion blur, lens effects.
- `references/photoreal-checklist.md` — read for realism checklist, failure-mode table and the photo-match loop.
- `references/animation-rendering.md` — read for budgets, resumable/sharded rendering, flicker, output/encode.
