# Skin, eyes, hair

## Skin shader (ENHANCED_SSS) - what the knobs do
MPFB builds a node group `<name>.body` around a Principled BSDF (random-walk subsurface, multi-GGX). Group inputs (defaults from a
middle-aged caucasian male) and the friendly key used by `skin_tune` / `_human_lib.tune_skin`:

| key | group socket | default | sensible range (human scale, metres) | effect |
|---|---|---|---|---|
| `sss_strength` | SSS strength | 0.20 | 0.10-0.40 | Subsurface Weight; > 0.4 looks waxy |
| `sss_scale` | SSS radius scale | 0.10 | 0.05-0.20 | scatter distance (m); skin ~ 0.1 |
| `sss_radius` | SSS radius R/G/B | 1 / 0.2 / 0.1 | R>G>B always | red scatters furthest = flesh tone; flatten it for pale/waxy |
| `roughness` | Roughness | 0.45 | 0.35-0.6 | < 0.3 = oily, > 0.6 = chalky |
| `clearcoat`, `clearcoat_roughness` | Clearcoat | 0.10 / 0.30 | 0-0.3 | sebum sheen (sweat/oil) |
| `pore_strength`, `pore_scale`, `pore_detail` | Pore * | 0.2 / 2500 / 2 | 0.1-0.4 | micro-normal noise; raise for aged/close-up |
| `tint`, `tint_strength` | colorMixIn(*) | red / 0.05 | strength 0-0.2 | blush / sunburn overlay |
| `brightness`, `contrast` | Brightness/Contrast | 0 / 0 | +-0.1 | grade the albedo texture |

| `micro_strength` | (added layer) | off / 0.45 in `closeup` | 0.2-0.6 | procedural pores (Voronoi pits) + fine lines (~4 mm), Bump after MPFB's own chain |
| `micro_pore_mm` | (added layer) | 0.7 | 0.5-1.2 | pore spacing in **metres of rest pose** (not UV: MPFB gives the face ~2x the UV density of the body) |
| `roughness_variation` | (added layer) | 0.25 | 0.1-0.3 | roughness x (1 +- v): oily/dry patches ~3 cm; the base `roughness` key keeps working |

Presets (`skin_tune --preset`): `soft_sss matte sweaty aged flushed pale closeup`; later `--set key=value` overrides. Change **one** thing,
re-render the head view, compare. On a plain Principled skin only `sss_strength sss_scale sss_radius roughness clearcoat clearcoat_roughness tint` + the three micro keys apply.
Gate: `has_subsurface` true (SSS strength > 0). Cycles shows SSS properly; EEVEE approximates it (screen-space) - check the final engine.

**Close-ups (face > 1/3 of the frame)**: MPFB's own pore noise is invisible at 85-100 mm; use `--preset closeup` (any skin shader, MPFB group
or plain Principled; the MPFB group tree is made single-user first; idempotent). Detail runs on Generated x texture-space size = rest-pose
metres, so it neither swims under the armature nor changes size across UV islands. Measured: face
`normal_hf_deg` 3.25 -> 4.40, roughness spread 0.000 -> 0.046 on the 180 cm sample, audit still ok. Numbers via
`_human_lib.debug_socket_render(objs, "Normal"|"Roughness", frame=(centre, size))` + `normal_hf_deg` / `value_spread`.
Procedural layers do not export to glTF/FBX (bake them, see `blender-materials-texturing`).

Other skin types: `MAKESKIN` (textures only, fast, flat), `GAMEENGINE` (simple Principled + maps; **use for glTF/FBX export**), `LAYERED`
(v2 node layers: color/body/face/ears/lips groups, `slot_overrides`), `ENHANCED` (no SSS).

## Skins and ethnicity
`<young|middleage|old>_<african|asian|caucasian>_<male|female>` textures are 4k-class diffuse maps (+ `young_caucasian_female2`, `toon01`).
Match skin to the race macros (auto does), otherwise the face shape and skin disagree.

## Eyes
- Textured eyes (default): `eyes/high-poly` (1 064 verts) with `alternative_materials` colour: `bluegreen brown brownlight deepblue green grey ice lightblue`.
  `low-poly` for game budgets. Gate: eyes are a child mesh with 1 material; iris visible in the head preview.
- Cornea needs light: add a key light with a small highlight source; flat HDRI-only light looks dead.
- `PROCEDURAL_EYES` (node group with `IrisMajorColor`, `IrisMinorColor`, `PupilSize`, `IrisToEyeWhiteRelation`...) logs vector-math socket
  errors on Blender 5.3; use only if you need parametric irises and then inspect a close render.

## Hair: cards vs strands
| | Card/proxy hair (MPFB asset) | Strand hair (`hair_strands`) |
|---|---|---|
| Engine | EEVEE + Cycles, game-ready | **Cycles only** (Principled Hair BSDF dark in EEVEE) |
| Cost | 1-2 k verts/hair | 12 000 strands x 6 points = 72 k points |
| Look | alpha-textured shell, good at distance | real depth/highlights, close-ups |
| Control | pick asset, tint via material | style, length, colour, seed |

Strand script facts: roots sampled by triangle area on the `scalp` group (676 tris on the default mesh); initial direction = 40 % surface
normal + 60 % combed (away from crown, downward); gravity per step by style (`buzz 0 / short .25 / medium .7 / long 1.4`); strands are
kept outside a skull sphere above the hairline; length x U(0.8,1.2); radius 0.4 mm tapering to 35 % (raise `--count` and lower radius for
more realism at the cost of render time; rule of thumb from groom practice: coverage = density x pi x radius^2 should be well < 1);
parented to the `head` bone so it follows poses. Colour via Chiang melanin parametrisation: black 1.0, brown 0.85, dark_blonde 0.35,
blonde 0.15, red 0.45 + redness 1.0, grey 0.02 + cool tint. Add `Random Color 0.08` / `Random Roughness 0.1` for strand variation.
`--hide-card-hair` hides the asset hair so the two do not stack. Long hair needs more points per strand and collision with shoulders (not simulated here).
Gate: `strands` = requested, `digest` stable per seed, no root below the hairline.

Ideas credited to the MIT `scenario-blender-hair` skill: few guides + masked procedural layers, per-strand randomness, trim with random offset,
judge renders at full density and in pose, Principled Hair vs EEVEE darkness. See NOTICE.

## Render settings for faces
Cycles, 64-128 samples + denoise, AgX view transform; key area light ~ 1.5 m wide at 45 deg, soft fill at 30 %; 85 mm lens for close-ups
(`preview_render(view="head")` uses 85 mm / 0.34 m frame). Subsurface radius in the shader assumes **metres** - do not scale the character.
