# Photoreal checklist and the photo-match loop

Distilled from 17 published breakdowns of realistic Blender scenes (collected by the rubix982 study, MIT — see NOTICE) plus
this skill's measurements. What the 17 share is mostly *judgement*: 14 worked from photographs of the real thing, 13 modelled
the main objects themselves, composition (foreground/middle/background layers) was discussed in 4. The rest is settings that a
script can set — those are in `scripts/`.

## Settings every strong scene used (count of 17 in brackets)
- HDRI lighting (11) and/or a sun placed on the HDRI's sun (7) → `world_hdri --sun-from-hdri`.
- Colour temperature on lights, not RGB guesses (2 explicit) → `light_rig --key-kelvin`, `light.temperature`.
- Portals at windows for interiors (3/3 interiors) → `light.cycles.is_portal`.
- Atmosphere/haze (6; 3 volumetric, others faked) → `fog.py` (slab or mist).
- Layered surfaces: ≥ 2 materials blended by noise/mask/vertex paint (10); weathering — dirt, dust, fingerprints, rust (6)
  → texturing skill (`blender-materials-texturing`).
- Hand-scattered or density-painted vegetation/props (4) → hard-surface skill's GN scatter.
- The photographic finish: grading outside Blender (9), grain (4), glow (4), chromatic aberration (3), vignette (2) → `post_fx`.
- Shadows from objects the camera cannot see (gobos, tree rows) (2) → `obj.visible_camera = False`.

## What the settings leave to judgement (say so in the report)
Working from reference photographs of a real place, modelling the main objects, composition in layers, and *where imperfection
belongs* ("fingerprints on the glass where someone would hold it"). Whether an agent chose these well is tested by the
photo-match loop below, not by a setting.

## Failure modes seen in practice
| Symptom | Cause | Fix |
|---|---|---|
| Black render | no lights + near-black world; or world volume fog | `scene_audit` |
| Everything clipped | default sun 10 W/m², sky disc at strength 1 (94 W/m²), Standard view transform | sun ≈ 3–5, disc off, AgX |
| Flat, "CG" look | frontal key, no fill ratio, no value separation, no atmosphere/DOF/finish | key 40° off axis, fill 0.3, haze, bloom/vignette |
| Plasticky highlights | tiny light (radius 0), uniform roughness | size the source, texture roughness (materials skill) |
| Noisy fireflies | caustics on, unclamped indirect, tiny bright lights | preset clamps; remove caustics; bigger lights |
| Fine in EEVEE, dark/leaky in Cycles (or vice versa) | EEVEE needs ray tracing + jitter; AO node differs between engines | compare with a Cycles reference |
| Sunny day looks like overcast | no hard sun shadow: `angle` too large, weak sun vs sky | sun angle 0.5–1°, sky ≈ 20 % of sun |
| Mist looks painted on | uniform density, no light interaction | fog slab + anisotropy; or mist with a distance falloff |
| Noise pattern "stuck" on a moving camera | fixed seed in animation | `use_animated_seed` (preset default) |

## Photo-match loop (`compare_to_reference`)
1. Camera first: match focal length / position to the reference (camera skill, or `blender-reference-modeling` solve).
2. Rig the light direction from the reference's shadows (bearing/elevation → `light_rig --rig sunny --elevation E --bearing B`).
3. Render draft at the reference's aspect; run `compare_to_reference --render r.png --reference ref.jpg`.
4. Apply the first advice line only (exposure in stops → view exposure; warmer/cooler → key kelvin or grade gain; contrast → fill/bounce).
5. Repeat until `pass` (mean luma Δ ≤ 0.06, luma EMD ≤ 0.08, contrast ratio 0.75–1.25, |exposure| ≤ 0.5 stops) and
   `region_max_abs ≤ 0.15`. The 4×4 regional luma grid shows *where* the light layout differs (row/col 0,0 = top-left).
Numbers say "same light", not "same photograph": still look at the two images side by side.
