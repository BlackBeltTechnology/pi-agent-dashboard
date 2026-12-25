# Notice: third-party attribution of the craft skills

The craft skills in `.pi/skills/blender-*` were ported from the personal collection `pi-blender-skills`. Every source a skill
copied from, adapted or studied is listed below. Sources without a licence were read for ideas only; nothing of them is included.

## blender-camera-cinematography

| Source repo | Path | Licence | What was taken |
|---|---|---|---|
| scenario-labs/skills | dcc/blender/scenario-blender-previs-storyboard, scenario-blender-blockout | MIT | Read for the shot-list / previs / marker-binding workflow idea only; no text or code copied |
| Sk3tch-Dev-Ux/dayz-toolkit | skills/blender-animation (camera section) | Apache-2.0 | Read for camera keyframing conventions; no text or code copied |
| Kilo-Loco/blockbuster-studio | blender-previs | NOASSERTION | Ideas only (shot sizes, contact-sheet previs); nothing copied |
| tinchak0207/eimu | blender-director | not recorded | Ideas only (framing maths); nothing copied |
All scripts, tables and prose in this skill are original; projection maths verified against `bpy_extras.object_utils.world_to_camera_view`.

## blender-character-animation

| Source repo | Path | Licence | What was taken |
|---|---|---|---|
| shinyobjectz/raea-skills | skills/blender (retarget.py, bake_action.py, loop_check.py) | Apache-2.0 | Read for the world-rotation retarget / bake-to-slotted-action / loop-check structure; all code here is re-written (no text or code copied) |
| rafaelvidaurre/furanku-skills | skills/jam-3d-retarget (references/method.md) | MIT (per SPECS.md) | Read for the retarget method: rest alignment Q per limb, leg-length scaling of root travel, facing check, contact windows; re-derived and re-implemented, nothing copied |
| el4cteo/blender-skills | skills/blender-animation (retarget.py, loop_check.py) | MIT (per SPECS.md) | Read for role/name canonicalisation idea (Mixamo/Rigify/UE names) and chain proportional mapping; own implementation and own bone-map JSON |
| scenario-labs/skills | dcc/blender/scenario-blender-animation | MIT | Read for the foot-slip metric idea only; metric re-defined (height + vertical-stillness contacts) |
| mixermf/footduel | .claude/skills/3d-animator | none (no licence) | Ideas only; nothing copied |
| venkateshannabathina/Blender-animation-retargeting | blender-mixamo-retarget | none | Ideas only; nothing copied |
| akillness/jeo-skills | .agent-skills/motion2mixamo | MIT | Read only (heavy deps; video-to-mocap referenced as opt-in in `mocap-sources.md`); nothing copied |
| MPFB (MakeHuman Plugin for Blender) | data/rigs/standard/rig.default.json, rig.game_engine.json, rig.mixamo.json (installed locally) | GPL/CC0 data files (not redistributed) | Bone NAMES only were read to author `bone_maps/mpfb_*.json` / `mixamo.json`, and `tests/test_mpfb_rig.py` reads the installed files at test time; no data files are copied into this package |
Bone-map JSONs for CMU, 100STYLE-style, SMPL and Rigify are original name lists (names are facts; Rigify/100STYLE names from memory/docs are flagged "unverified" inside the files and in `references/skeleton-mapping.md`).
All scripts, tests, tables and prose in this skill are original. Dataset licence statements in `references/mocap-sources.md` are summaries to verify at the source.

v0.5 fixes (import_mocap action scoping, source reference frame, vertical grounding + mesh sole QA, `cycle_along_path`, fps
resample, in_place recentring, Rigify probe) are original code; ideas came from this collection's own field-test report — no new
third-party text or code was copied.

v2-field fixes A1–A4 (summed foot-chain sole region, toe `followers`, `cycle_along_path` laps/frames/sole-mesh/reach anchors/pelvis
cap, `arm_clearance.py`) are original code; ideas came from this collection's own field-test report (workarounds W1/W2/W4, F9) — no
third-party text or code was copied.

v0.7 (3ds Max Biped / Rocketbox support: `bone_maps/max_biped.json`, `lower_arms.py`, `blender-human-character/scripts/import_character.py`)
is original code. Microsoft Rocketbox (MIT) is referenced ONLY as the source of the "Bip01 X" bone NAMES (names are facts) and of one
asset used for manual verification outside this package; no Rocketbox file, texture or text is included.

## blender-hard-surface-modeling

| source repo | path | licence | what was taken |
|---|---|---|---|
| (none copied) | – | – | All code and prose are original. Ideas only (workflow order bevel→weighted-normal, kitbash/trim-sheet practice, node-kit patterns) from the studied hard-surface skills: cypherpoet/custom-agent-skills blender-mastery (MIT), gokayfem/video-to-blender procedural-blender-nodes (MIT), scenario-labs scenario-blender-expert / hard-surface (MIT), edemaistre/blender-expert-skills blender-hard-surface, utrazin-game blender-hard-surface (licences unchecked → ideas only). |

0.8.0 additions (merged into NOTICE.md): Commons pallet-rack photos = measurement reference only (CC BY-SA 4.0, nothing redistributed); ISO 4017/4032/7089 table values from baouch.fr + pytparts.de charts (facts); RAL Lab data from the RAL web shop (facts, in the materials skill).

## blender-human-character

| source repo | path | licence | what was taken |
|---|---|---|---|
| local / blender-realistic-human-mpfb-headless (this project's own skill) | SKILL.md | own work, free to reuse | workflow only: extension install via the API, `HumanService` call sequence, aim-by-direction posing, bone parenting of props; re-implemented and generalised in `scripts/` |
| conorluddy/vcr | skills/mpfb/SKILL.md | Apache-2.0 | ideas/facts only (no text or code copied): enable MPFB with `addon_utils.enable(..., default_set=True)`, the `bpy.utils.resource_path('USER')` isolation trap, sha256-verified install, "height macro changes coordinates not topology" |
| scenario-labs/skills | skills/dcc/blender/scenario-blender-hair/SKILL.md | MIT | ideas/numbers only, re-worded: few evenly spaced guides + masked layers, per-strand randomness, Principled Hair is dark in EEVEE, judge at full density/in pose, coverage sanity check (`density x pi x r^2`); cited in `references/skin-eyes-hair.md` |
| alvmivan/blender-skills (blender-makehuman) | - | GPL (not read for code) | none - listed in the spec as ideas-only; nothing used |
| makehumancommunity/mpfb2 (runtime dependency, not copied) | - | GPL-3.0-or-later code; base mesh + system assets CC0 | API behaviour was learned by reading the installed extension's public service signatures; no code or data is redistributed by this package |
| (standards / product data, facts only) | EN 397 clearances, EN ISO 20471 band layout, MSA V-Gard cap dimensions | public facts, no text copied | numeric ranges in `HARD_HAT_RANGES_MM` / `VEST_RANGES` and `references/clothes.md` |
| field-test report of this package (own work) | pilot vest/hard-hat workarounds | own work, free to reuse | ideas generalised: vest from body skin, smoothed offset field, boundary relax, `from_mix` bake; re-implemented in `scripts/add_workwear.py`, `_human_lib.detached_copy` |
| field-test report v2 of this package (own work) + sibling skill blender-materials-texturing (same package) | FINDINGS F5/F6/F8, pilot MULTIPLY suit tint; `material_presets.build_preset` | own work, free to reuse | ideas generalised: joint/compression fold mask, layer-clamped displacement, luminance-ratio garment tint (`cloth_detail.tint_garment`); presets are IMPORTED at runtime from the sibling skill (`add_workwear.sibling_presets`), not copied |

## blender-lighting-render

No third-party code or prose was copied. Ideas, measurement targets and the artist-practice summary were *studied* from the
sources below (all MIT); every script and number in this skill was written and re-measured on Blender 5.3.0.

| Source repo | Path | Licence | What was taken |
|---|---|---|---|
| Rubix982/agentic-blender | `skills/blender/areas/realism.md`, `areas/light-world-camera.md` | MIT | Ideas + findings re-verified or re-stated with credit: world-volume fog renders black; fog slab depth; EEVEE `volumetric_end`/`use_volumetric_shadows`; the 17-breakdown realism statistics ("HDRI 11/17", "grain 4", …) in `references/photoreal-checklist.md`; sun elevation/bearing rule; light linking; portals; `visible_camera=False` shadows. Measured numbers from the 4.5 study are labelled as such. |
| scenario-labs/skills | `skills/dcc/blender/scenario-blender-lighting-rendering/SKILL.md` | MIT | Workflow stance (value separation, light size = look, motivated lights, rim on key side, expose in the view transform, rebalance in comp, Cycles economy). White-furnace colour-error figures are quoted as *reported, not re-measured*. |
| VisualxIntelligence/motion-tools-and-skills | `skills/blender-agent-skills/.../blender-lighting-lookdev` | MIT | Read only (turntable/lookdev idea); nothing used. |
| vladi21k/3DSceneRenderer, codepawl/creator-generalist | photoreal-scene-from-photos, use-3d-software | MIT | Read only; nothing used. |
| edemaistre/blender-expert-skills | blender-lighting-rendering | none (no licence) | Not read for content; no ideas taken. |

External data: Poly Haven HDRIs are CC0 (https://polyhaven.com/license); none is bundled or downloaded.

## blender-materials-texturing

All code and prose in this skill were written for this package. The sources below were read for method; where text/numbers were adapted
the row says so. Texture libraries are never bundled or downloaded.

| source repo | path | licence | what was taken |
|---|---|---|---|
| scenario-labs/skills | `skills/dcc/blender/scenario-blender-texturing-shading/SKILL.md` | MIT | ideas/stance adapted into own prose: data maps Non-Color, normal-OR-displacement rule, masks-not-painted-colour, bump Distance = real height, Cycles-only Bevel/AO live masks, skin SSS anatomy and scale range, audit rule list |
| scenario-labs/skills | `skills/dcc/blender/scenario-blender-texturing-shading/scripts/bx_materials.py` (`classify_texture`, `find_texture_set`) | MIT | design idea: role word searched from the end of the file name, DX-normal detection, format preference; re-implemented independently in `scripts/texture_roles.py` |
| VisualxIntelligence/motion-tools-and-skills | `skills/3d-product/references/wear-materials.md` | MIT | adapted: wear level definitions (hero-clean / lightly-used / field-worn), layer order (scratches, edge, cavity, grime, dust last), dust recipe numbers (up-facing smoothstep 0.55-0.95, ~3 % film, colour/roughness), fingerprint/reflection note; code written independently |
| edemaistre/blender-expert-skills | `blender-texturing-shading` | NONE | not copied (no licence); topic coverage cross-check only |
| shinyobjectz/raea-skills | `skills/blender` | Apache-2.0 | listed in the spec; no text or code copied |
| Hoffman 2010 / Filament docs (published tables) | metal F0 values | factual data | linear F0 table in `pbr-values.md` and `material_presets.py` |
| ISO 20471:2013 Table 2 (via tnet.org.tw summary) | fluorescent colour polygons + minimum luminance factors | factual data | xy polygon corners and beta minima in `pbr-values.md` / `ISO_20471`; no text copied |
| Polymer refractive index tables (polyethylene n ~1.54) | HDPE IOR | factual data | `hard_hat_hdpe` IOR 1.54 |

## blender-object-animation

No third-party code or prose was copied. All scripts, tests and numbers were written and measured on Blender 5.3.0. Ideas and
findings were *studied* from the sources below and re-verified on 5.3 (or labelled unverified).

| Source repo | Path | Licence | What was taken |
|---|---|---|---|
| Sk3tch-Dev-Ux/dayz-toolkit | `plugins/dayz-toolkit/skills/blender-animation/SKILL.md`, `references/physics-sims.md` | Apache-2.0 | Ideas, each re-probed or re-worded: slotted-action wall, stale `keyframe_points` references, data-API-only curve editing, headless `bpy.ops.graph`/`bake_to_keyframes` failures, no rigid-body initial velocity (kinematic hand-off), `steps_per_second` removed, blocking → spline → polish / offset-and-overlap / moving-hold timing advice, `Bone.select`-free workflow. Linear-ratio / unison / overshoot audit idea informed `motion_qa.py` (different metrics, own code). |
| duolahypercho/zstack | `skills/vehicle` | MIT | Headings only (spec → build → critique loop); nothing used. |
| el4cteo/blender-skills | `skills/blender-animation`, `blender-simulation` | MIT | Headings only; nothing used. |
| Festus12lo/thermoshelter, hashgraph-online/awesome-codex-plugins (brief2mp4) | blender-agent-studio / brief2mp4 | MIT / unchecked | Not read. |
| byteplus-sa/ark-director | `blender-animation-rigging`, `blender-physics-simulation` | none (no licence) | Not read; its `action.fcurves` examples are wrong on 5.x. |

Blender manual/API behaviour cited in `references/` was checked on 5.3.0 unless marked *unverified*.

## blender-reference-modeling

All scripts in `scripts/` and `tests/` are original code written for this package (numpy/bpy; no source file was copied).
Method/prose ideas were taken from the MIT sources below; the idea-only source is listed for transparency.

| source repo | path | licence | what was taken |
|---|---|---|---|
| colinurbs/claude-modeling-skills | skills/reference-modeling/SKILL.md (+ scripts/silhouette_iou.py, trace_profile.py, extent_profile.py, symmetry.py read for method) | MIT | Method only: numeric phase gates (dimension/IoU/taper/landmark), blockout→silhouette→form-pass phase order, construction-strategy decision (mirror/revolve/array), boolean-then-bevel order, regression-gate and "banned verdict" practices. Re-implemented/reworded; no code copied. |
| alanfrigo/frigo-skills | skills/asset-3d/SKILL.md, scripts/compare_shape.py | MIT | Method only: image-to-3D route table, provenance record, "numeric gate ≠ visual verdict", import-clean-scale-ground-QA hand-off ideas. Re-implemented/reworded; no code copied. |
| duolahypercho/zstack | skills/vehicle | MIT | Method only: reference-driven spec-in-metres first. No text copied. |
| m4bwav/polywright, CheshireJCat/blender (create-3d-model), ozanzeng/blender-LPM-skill | skills/* | MIT | Consulted for routing/phase ideas (contour-to-mesh, landmark/fit repair); no text or code copied. |
| YoungMins/Blender-agent-skills (blender-blueprint-reconstruction) | — | none (NO licence) | Ideas only (blueprint reconstruction workflow); nothing copied. |
| johnhkchen/forge (tidy-mesh) | — | none (NO licence) | Ideas only (mesh clean-up checklist); nothing copied. |
