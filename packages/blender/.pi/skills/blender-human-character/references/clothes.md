# Clothes, shoes, hats (MakeHuman .mhclo assets)

## How MPFB fits clothes
An `.mhclo` stores, per clothing vertex, 3 body-vertex indices + barycentric weights + offset. `add_mhclo_asset` therefore re-fits to any
macro shape, interpolates rig weights from the body, loads the asset's material (`.mhmat`, MAKESKIN) and adds a mask modifier
`Delete.<asset>` on the **body** that hides skin under the garment. Result: clothes deform with the same armature; no cloth sim.

## Installed assets (system pack, CC0)
`clothes`: `fedora01 fedora_cocked female_casualsuit01/02 female_elegantsuit01 female_sportsuit01 male_casualsuit01..06 male_elegantsuit01 male_worksuit01 shoes01..06`
(list live with `add_clothes --list`). `shoes*` count as clothes. Hair/eyes/brows/lashes/teeth use the same loader.

## Workflow
```json
blender_craft {"skill": "blender-human-character", "script": "add_clothes", "backend": "native",
  "args": ["--blend", "blender-out/alex.blend", "--remove", "casualsuit", "shoes", "--clothes", "male_elegantsuit01", "shoes03", "--out", "dressed.blend"]}
```
`--remove <fragment>` deletes matching child meshes and their `Delete.*` mask; always remove before swapping so skin does not stay hidden.
Order matters visually: body -> shirt/suit -> shoes -> hat. Layering (jacket over shirt) works only with assets designed to stack; the poke
report is per item vs the **body**, so a shirt under a jacket may legitimately sit "inside" the jacket.

## Poke-through gate (`_human_lib.poke_through`)
Samples clothes vertices (stride, <= 1500) against the evaluated posed body (delete masks off), using the nearest-face normal; a vertex is "poking" when
it is more than `tol` (2 mm) **below** the skin. Gate: **<= 5 %** of samples per item. Measured on this pack: casual suit 1.5 %, elegant
suit 0.3 %, shoes03 3.0 % (inner sole). Positive control in the tests: shrinking a suit by 12 % gives 42 % (and a 10 % shrunk box 76 %).
Fixes: re-fit after changing macros (`HumanService.refit(obj)`), reduce `muscle/weight` extremes, pick a closer-fitting asset, or push
offending verts out along normals. Never build on a copy whose shape keys were cleared (mpfb-api.md). Concave areas (armpit, crotch) cause a few false positives -
keep the threshold, not zero.

## Posing and clothes
Clothes follow the rig through weights. Extreme poses (arms overhead) shear sleeves: audit again **in pose** (`human_audit` evaluates the pose).

## Workwear generators (`add_workwear`)
```json
blender_craft {"skill": "blender-human-character", "script": "add_workwear", "backend": "native",
  "args": ["--blend", "blender-out/alex.blend", "--vest", "--hard-hat", "--out", "ppe.blend"]}
```
`--over auto` (default): the vest clears every rig-deformed garment. `--materials local` = built-in colours instead of the material presets.
**Hi-vis vest** (`hivis_vest(rig, body, over=None)`): built from the BODY torso, never from a garment (cutting from a suit copies its buttons,
straps, pockets and a ragged edge). Steps: `detached_copy` (shape mix baked, see mpfb-api) -> keep faces between hip - 3 cm and shoulder + 6 cm
(scaled by torso length), drop helpers (`Hide helpers` group), arm-dominant vertices, neck opening (r 95 mm), arm holes (0.91 / 0.78 x shoulder
half-width below / above the armpit) and a 30 mm front slit -> drop crumbs -> per-vertex required offset = max(skin + 12 mm, garment + 8 mm)
over **every layer under it** (`over=None` -> `under_layers`: every mesh deformed by the rig except the body, bone-parented props, hair,
eyes, brows, lashes, teeth - MPFB type when MPFB is loaded, else name; a garment's own name never matters), ray along the normal to the
**outermost** surface of each layer (a bib strap over the shirt in one mesh), cap 60 mm -> drop single-vertex spikes only (a v0.5 2-ring
median erased bib straps -> 51-100 % poke on the strap) -> smoothed **upper envelope** (never below the requirement; plain smoothing or a
Smooth modifier pulls the vest back inside: 12-20 % poke) -> relax boundary loops -> **final clearance projection** (every vertex >=
over_gap/2 outside each layer and the skin; relaxed armholes/hems slid into the sleeve: 2.6 % -> 0 %) -> two 50 mm bands cut with
`bisect_plane` -> Solidify 3 mm **without even offset** (even offset shot a 29 cm spike from a sliver corner). Material slots are appended
before band indices are set. Materials (`materials="auto"`): presets `hi_vis_fabric` + `retroreflective_tape` (hat: `hard_hat_hdpe`) from
the sibling skill blender-materials-texturing when importable (`sibling_presets()`, path `MATERIALS_SKILL`, signature
`mat["bx_preset"]`), else local: fluorescent knit (low sheen, faint emission), retro-reflective tape (silver; true retro-reflection is
not modelled - add a light at the camera or `retroreflective_material(boost=...)` for flash shots). `presets` forces the sibling (error if
absent), `local` never uses it. The vest is tagged `["hc_fit"] = "loose"` (drape folds in cloth_detail).
`VEST_RANGES` (EN ISO 20471 layout): band >= 50 mm wide, >= 50 mm apart, lower band >= 50 mm above the hem; front gap 10-70 mm; length
0.45-0.80 m. Measured on the sample: bands 50 mm, spacing 101 mm, front gap 33 mm; poke vs body <= 1.9 %, vs the casual suit 0.0 % in A-pose
and <= 1.9 % in 3 walk poses (v0.5: 3.7 / 3.9 %). Synthetic gate: raised 30 mm bib straps in the suit,
as a separate unnamed mesh and joined into the suit mesh, fine and coarse tessellation -> vest poke <= 2 % overall and on the straps. Weights are the body's, so the vest follows any pose.

**Hard hat** (`hard_hat(rig, body, hair=[...])`): superellipsoid shell (exp. 2.3 horizontal / 2.6 vertical = flatter crown, steeper
sides than an ellipsoid "bowl") sized from the **skull** (+20 mm sides, 30 mm crown), tilted 6 deg (front up), 3 front-to-back ribs (4 mm),
front peak 50 mm, side/back brim 12 mm, rolled rim, Solidify 3 mm, headband (fitted per angle, +4 mm) + 2 crossed straps 10 mm under
the shell, parented to the head bone (built in rest pose). Hair: `hair_mode="squash"` (default) adds shape key `hc_under_hat` (value 1)
pulling hair that sticks out under the shell - set it to 0 when the hat is hidden/removed; `fit` sizes around card hair (oversized,
~270 mm wide); `ignore`. `HARD_HAT_RANGES_MM`: length 260-330, width 205-250, height 125-175 (e.g. MSA V-Gard cap 277 x 218 x 146),
EN 397 crown clearance 25-50 mm, external vertical distance <= 80 mm, shell 2-4 mm. Sample: 317 x 225 x 139 mm, crown 30 mm, poke 0 %.

Other props: data-API mesh parented to a bone keeping the world matrix (`mw = ob.matrix_world.copy(); parent; update; ob.matrix_world = mw`),
sized from `_human_lib.bone_world`. Re-check camera clearance when a prop changes the silhouette.

## Folds and fabric without simulation (`cloth_detail`)
MakeHuman garments are smooth shells (no folds) with a generic material -> "rubber". Real folds form where fabric is **compressed**
(inside of a bent elbow, back of the knee, waist/hip crease, armpit), run **across** the limb, and are irregular. `add_wrinkles(obj, rig)`
stores point attributes from the rig in rest pose: `hc_wrinkle_s` = arc length along the bone chain (continuous across joints: iso-lines run
across the limb), `hc_wrinkle_mask` = compression likelihood: Gaussian around each bending joint (radius min(8 cm, half the shorter bone);
strength scaled by bone length so spine/finger chains count less), 0.7 x concavity, and the CURRENT pose's edge compression
(`clip((1 - posed/rest edge) / 0.2)`, inner elbow when bent), floor `base` 0.05 (v0.5 also used the weight blend -> mask mean 0.85 on MPFB,
contour lines everywhere; now 0.40 on the casual suit), `hc_wrinkle_rest` = rest world position (metric noise domain, no swimming),
`hc_wrinkle_clear` = displacement clamp (1 = free).
Shader `fitted` (default): two fold families (45 mm and 26 mm) with phase warped by metric rest-space noise (spacing varies 0.6-1.6x,
slight diagonal), crests sharpened `(0.5 + 0.5 sin)^3`, amplitude breakup (some folds vanish) x mask -> Bump (6 mm) chained after the
garment's own normal map. Synthetic arm: fold energy elbow / mid-forearm 11.5 (v0.5 2.9), orientation 1 deg
off "across the limb", spectral regularity (peak / total power along the limb) 0.25 (v0.5 pure sine 0.77). `loose` (`obj["hc_fit"]`,
vests/coats; or `style="loose"`): few large soft drape folds (2.5x wavelength) stretched along gravity, weight max(mask, 0.35), no rings.
Zero geometry cost, EEVEE + Cycles. `--displace` (hero frames, Cycles) routes `height x hc_wrinkle_clear` to material displacement
(`displacement_method BOTH`) + a render-only Subdivision (levels 0/2). **Layers**: with `outer="auto"` the meshes deformed by the same rig
that lie outside the garment (>= 10 % of outward normal rays hit within 5 cm) clamp it: `clear = clip((gap - 1.5 mm) / depth, 0, 1)`;
an inner suit under a vest 4 mm away no longer pokes through (14.8 % -> 0 %). Clamp is computed in the current pose; `--no-layer-clamp`
disables it. `--objects auto` = `auto_targets`: deforming garments incl. a generated vest; never the body, bone-parented props (hard hat), hair, eyes or footwear. Folds are static (rest-pose
fields): for folds that react to motion bake a short cloth sim on hero frames instead.
`fabric_finish(obj_or_mat, "cotton"|"denim"|"polyester"|"knit_mesh")`: sheen 0.15-0.45, roughness 0.6-0.85, specular 0.35-0.5 (only
unlinked sockets) + weave micro-normal (two Wave textures, metric pitch 0.5-1.6 mm via measured metres-per-UV). Gates in
`qa-and-export.md` (suit normals 5.3 -> 9.0 deg). Texture swimming: all fields are rest-pose / UV, so nothing slides under deformation.

**Recolour a textured garment** (`tint_garment(obj_or_mat, rgb, strength=1, hue_range=None, vertex_group=None)`): MakeHuman garments
often share ONE texture for several parts (`male_worksuit01`: T-shirt + overall), so a flat preset cannot replace it. Luminance-ratio
recolour `out = rgb x lum(tex) / mean_lum(tex)`: the mean colour becomes `rgb` (hue and brightness, e.g. navy `(0.010, 0.022, 0.080)`),
every texel keeps its brightness ratio (stitches, print, weave). Region: `hue_range=(180, 260)` tints only texels of that texture hue
(saturation > 0.13; white shirt stays), `vertex_group` limits by weights (attr `hc_tint_region`). `rgb=None` removes it (original link
restored); idempotent (labels `hc_tint_*`). Gate: mean hue within 10 deg of the target (0 deg),
relative contrast kept >= 80 % (100 %), untouched region shift < 0.02 (0.0000).

## Licences
System-pack assets: CC0. Third-party MakeHuman community assets: often CC-BY or CC-BY-SA, some CC0 - record author/licence in the
asset's `.mhclo`/`.mhmat` header; the pack's `packs/makehuman_system_assets.json` lists `license: CC0` per asset.
