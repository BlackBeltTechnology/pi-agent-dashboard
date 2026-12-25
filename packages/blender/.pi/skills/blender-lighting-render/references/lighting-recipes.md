# Lighting recipes — units, rigs, colour, shadows

All numbers marked ✔ were measured on Blender 5.3.0 (Cycles + EEVEE) by
(white card, albedo 0.8, black world, scene-linear EXR, `E = pi * L / 0.8`).

## 1. Units: what the numbers mean
| Light | `energy` means | Irradiance on a surface facing it | ✔ |
|---|---|---|---|
| Sun | strength = **W/m²** | `E = strength` (× cos tilt) | exact both engines |
| Point / Spot | **radiant watts** | `E = P / (4π d²)`; a spot's cone masks, it does not focus | ≤ 1 % |
| Area (rect/square, *normalize* on) | **radiant watts** | `E = P·F / A`, `F` = on-axis form factor of the rectangle (far field `P/(π d²)`) | ≤ 3 % |
| World (uniform colour L, strength s) | radiance | `E = π · L · s` on an up-facing surface | ✔ |

`_lr_lib.irradiance_to_power(kind, E, distance, size, size_y)` implements the inverse for every row. **A white card
(0.8) facing E = π W/m² reads 0.8 scene-linear; E = 3 reads 0.76 → AgX ≈ 0.74.** So "key irradiance 3" is a
sane default for a key on a subject; a clear-day sun is 3–5 here, the default `bpy.data.lights.new` sun (10) clips.
- `bpy.data.lights.new` gives energy 10 for every type (a 10 W/m² sun); `light_add` operator differs. Always set `energy`.
- `light.temperature` is **luminance-normalised** ✔ (industrial rig at 4000 K delivered 3.02 for a requested 3.0, luma),
  so colour does not change brightness; individual channels differ. Measure luma, not green.
- Global brightness = view-transform `exposure` (stops), not scaled lamps: it keeps every ratio, world and emissives.

## 2. Rigs (`scripts/light_rig`)
Geometry is relative to the subject's bounding sphere (radius R, distance D = max(3R, 1 m)) and the camera's front vector.
| Rig | Lights | World |
|---|---|---|
| `studio` | key area (size 1.2R) az 40°/el 35°, E; fill area (2R) az −50°/el 15°, E·0.3, 6500 K; rim area (0.8R) az 150°/el 40° on the **key side**, E·1.2 | near-black 0.015 (controlled base) |
| `product` | top softbox 3R at 85°; two strip lights (0.8R × 3R) at ±80°; low front fill | near-black 0.01 |
| `overcast` | one huge soft dome area 25 % of E (shadow direction) | uniform sky colour 75 % of E (`π·L`) |
| `sunny` | Sun E (5300 K, 0.53° disc) at elevation/bearing | no-disc sky, strength ≈ 0.2E / 12 (≈ 20 % sky/sun) |
| `industrial` | N×M ceiling panels 1.2×0.6 m, 4000 K, equal power so ΣE_i at subject = E (Lambertian `h²/r⁴` weights) | near-black |

Why these choices (artist practice, checked here): shape comes from **size** — big source = soft, hides pores; small = hard,
shows texture. Inverse square is an attention tool (move a light closer rather than add helpers). Dim the shadow side
until it reads as shadow *with detail* (key:fill ≈ 3:1 → `--fill-ratio 0.3`; no ratio is a rule). Every light needs a
motivation and the rim belongs on the key side (on the shadow side it reads as a bounce from nowhere). Separate subject
from background by **value**, check desaturated.
`flags` in the result warn when the key is < 20° off the camera axis (flat) or fill/key > 0.7.

## 3. Sun placement
`sun_rotation(elevation, bearing)` → `(radians(90 − el), 0, radians(180 − bearing))` (+Y north, +X east, clockwise).
A sun shines down local −Z, so `rotation_x = elevation` is wrong (it gives 90 − el). ✔ A Sky Texture's
`sun_elevation`/`sun_rotation` use the same elevation/bearing: the rendered disc sat within 1° of the prediction
(`tests`: camera aimed along `sun_direction_to_sun` sees the disc, 2900× brighter than off-axis).
Sun `angle` (disc diameter, default 0.526°) = penumbra softness: width ≈ 2·h·tan(angle/2) at occluder height h.

## 4. Sky / world
- No-disc sky, strength 1 ≈ **10–18 W/m²** ✔ (MULTIPLE_SCATTERING Cycles 10.1…13.6, EEVEE 12.8…18.0 for sun el 20…45°);
  with the disc on ≈ **94–108 W/m²** → blown out. Next to a Sun light use `sun_disc=False` and strength ≈ 0.05–0.1.
- 5.x sky types: `SINGLE_SCATTERING`, `MULTIPLE_SCATTERING` (Nishita is gone; `PREETHAM`/`HOSEK_WILKIE` still listed).
  `world_hdri.sky_world(sky_type='auto')` picks the right one per version.
- **EEVEE ignores the sky's sun disc** → always pair a Sun light with the sky in EEVEE.
- HDRI: `Mapping.Rotation.z = θ` moves content to `Rz(−θ)·d_image` ✔. Equirect centre column (u = 0.5) is **+X**, u = 0.25 is **+Y** ✔.
  `add_hdri_sun` moves the dominant lobe into a Sun: energy conserved to 0.1 %, peak direction error 0.05° (synthetic test).
- `--backdrop r g b` shows a plain colour to camera rays while the HDRI lights the scene (Light Path → Is Camera Ray).
- Poly Haven HDRIs are CC0; the user downloads them into the project.

## 5. Tricks that scripts can do
| Need | How |
|---|---|
| Light only some objects / shadow-only blockers | `sun.light_linking.receiver_collection` / `blocker_collection` (entries on the **light object**, pairs by position in `collection.objects` / `collection_objects`) |
| Shadow from something the camera must not see (gobo, tree row) | `obj.visible_camera = False` — shadow stays |
| Window light with less noise (Cycles interiors) | Area light at the window with `light.cycles.is_portal = True` |
| Oval/stretched spot pool | scale the spot *object* — the cone scales with it |
| Shadow catcher | `obj.is_shadow_catcher = True` (on Object, not `object.cycles`) + film transparent; EEVEE has none |
| Light layers for rebalancing | Cycles light groups (`view_layer.lightgroups.add`) → comp gains; EEVEE: light linking + view layers |
| Specular only for eyes/hero metal | `light.specular_factor` 0 on fills; `is_caustics_light` off |
| EEVEE soft shadow width | per-light `use_shadow_jitter = True` (measured 98 mm vs 136 mm vs Cycles 131 mm penumbra for a 10° sun) — `_lr_lib.new_light` sets it |
| EEVEE light leaks through walls | thicker walls, shadow steps 12–16, volume-probe/light-probe placement inside rooms |

## 6. Colour temperature guide (K)
candle 1850 · tungsten/incandescent 2700 · halogen 3200 · sunrise/sunset 3000–4000 · fluorescent office 4000 ·
noon sun 5200–5600 · overcast/flash 6000–6500 · open shade/sky 7000–9000. Practical lamps 2700 against a cool 6500–7500
window is the classic dusk-interior contrast. Native `use_temperature` exists from 4.5 (fallback RGB tint in `_lr_lib.kelvin_to_rgb`).
