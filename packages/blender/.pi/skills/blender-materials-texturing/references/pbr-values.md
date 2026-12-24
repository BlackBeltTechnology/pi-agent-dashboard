# PBR value tables (what the presets and the audit assume)

Starting points, not laws: judge every material under neutral light (Standard view transform, mid-grey world,
a grazing light for relief) in **both** EEVEE and Cycles before trusting a number. Values are **linear** unless a column says sRGB.

## Guard rails (enforced by `material_audit`)

| Quantity | Rule | Audit code |
|---|---|---|
| `Metallic` | exactly 0 or 1 on constants; transitions only through a mask (paint chip, rust patch) | `METALLIC_FRACTIONAL` |
| Dielectric Base Color | luminance inside sRGB 30..240 = linear 0.013..0.871 (no real surface is coal-black or pure white; fresh snow ~0.9) | `ALBEDO_LOW/HIGH` |
| `ALBEDO_LOW` floor | constant Base Color luminance < `ALBEDO_FLOOR_LIN` = 0.0130 linear (sRGB 30/255). Darkest measured dielectrics sit above it: charcoal 0.02, car tyre 0.023 (Physically Based). Skipped for metals (`METAL_F0_LOW` instead), emissive surfaces (Emission Strength > 0 with a colour: screens/LEDs have a black base), transmission >= 0.5 and alpha < 1 | `ALBEDO_LOW` |
| Metal Base Color (= F0) | luminance >= 0.35 linear, usually >= 0.45 (sRGB 180+) | `METAL_F0_LOW` |
| `Roughness` | 0..1; below 0.02 only for glass/chrome - real dielectrics start ~0.03 | `ROUGHNESS_RANGE/MIRROR` |
| `Specular IOR Level` | 0.5 (physical default); 0.3-0.7 tolerated, change `IOR` instead of specular | `SPECULAR_LEVEL` |
| `IOR` | 1.0-3.0; glass 1.45-1.55, water 1.33, skin 1.4, plastic 1.45-1.6 | `IOR_RANGE` |
| `Emission Strength` | > 0 whenever an Emission Color is set (5.x default strength is 0) | `EMISSION_STRENGTH_ZERO` |
| Bump `Distance` | the real height (m) of the 0..1 map; <= 0.05 m. Lower Distance, not Strength | `BUMP_DISTANCE` |
| Noise `Detail` | <= 5 (cost doubles per level) | `NOISE_DETAIL` |
| Subsurface Scale (skin) | 0.005-0.04 m on a human head; bigger looks like wax | `SSS_SCALE_LARGE` |

## Metal F0 (linear, published tables e.g. Hoffman 2010 / Filament docs)

| metal | R | G | B | | metal | R | G | B |
|---|---|---|---|---|---|---|---|---|
| iron / steel | 0.560 | 0.570 | 0.580 | | gold | 1.000 | 0.782 | 0.344 |
| aluminium | 0.913 | 0.922 | 0.924 | | copper | 0.955 | 0.638 | 0.538 |
| silver | 0.972 | 0.960 | 0.915 | | brass | 0.910 | 0.778 | 0.423 |
| chromium | 0.550 | 0.556 | 0.554 | | titanium | 0.542 | 0.497 | 0.449 |
| nickel | 0.660 | 0.609 | 0.526 | | zinc | 0.664 | 0.824 | 0.850 |

Metal colour comes from F0 only; **rust, paint, lacquer, oxide are dielectrics** -> metallic 0 with their own
albedo. Roughness is what separates mirror chrome (0.03-0.08), polished (0.1-0.2), satin/brushed (0.3-0.45), blasted/cast (0.5-0.7).

## Dielectric albedo (sRGB 8-bit, rule-of-thumb typical)

| surface | sRGB | linear | roughness |
|---|---|---|---|
| fresh asphalt / black rubber | 40-60 | 0.02-0.045 | 0.8-0.95 |
| worn asphalt, dark soil | 70-90 | 0.06-0.10 | 0.85-0.95 |
| concrete (cured) | 140-175 | 0.26-0.43 | 0.8-0.9 |
| red brick | 120-150 | 0.19-0.30 | 0.7-0.85 |
| dry grass / dirt | 80-120 | 0.08-0.19 | 0.85-0.95 |
| white paint (clean) | 200-230 | 0.58-0.79 | 0.35-0.6 |
| ABS / PE plastic | 60-230 (colour) | - | 0.25-0.5 (glossy 0.15-0.3) |
| car paint (colour layer) | any, saturated | - | 0.3-0.4 under a clear coat (Coat Weight 1, Coat Roughness 0.03-0.06) |
| wood (varnished) | 90-160 | 0.1-0.35 | base 0.4-0.7 under a clear coat (Coat Roughness 0.03-0.3) |
| cotton / canvas | 60-200 | - | 0.85-0.95 + Sheen 0.3-0.7 |

## Wood and cardboard (presets `wood_raw`, `wood_varnished`, `cardboard`; ranges = `MEASURED_RANGES`, tested)

| preset | albedo luminance (linear) | roughness | other | source |
|---|---|---|---|---|
| `wood_raw` | 0.10-0.55 (walnut ~0.13, beech/oiled oak ~0.34, light oak ~0.54) | 0.6-0.9 | grain rings 4 mm, latewood = earlywood x 0.55 | Gustafs LRV (CIE Y of real-wood veneer panels: Oak 54.1, Oiled Oak 34.8, Warm Beech 34.0, Classic Walnut 13.4), https://gustafs.com/knowledge-hub/surfaces/light-reflection-values/ |
| `wood_varnished` | 0.08-0.50 (varnish wets and darkens the wood) | base 0.4-0.7; Coat Roughness 0.03-0.30 (gloss ~0.05, satin 0.2-0.3) | Coat Weight 1, Coat IOR 1.5 | Gustafs LRV (as above) |
| `cardboard` | 0.15-0.35 (brown kraft 0.351, 0.208, 0.110 -> 0.23) | 0.45-0.75 (preset = database 0.5, ±0.05 variation; up to 0.75 for worn/fibrous liner) | flute pitch 3.2-9.5 mm: E ~3.4, B ~6.5, C ~7.75 (129 flutes/m), A ~9 | Physically Based: Cardboard (spectrophotometer, CC0), https://physicallybased.info ; flute counts: Wikipedia "Corrugated fiberboard" |

- Wood albedo is a *range*: tint with `--color` (earlywood, sRGB hex) for the species; keep it inside the band. Roughness for
  raw/varnished wood is practice (low-gloss sawn timber, clear-coat gloss), not a spectrophotometer value.
- Grain is procedural (`Wave` rings around the grain axis, noise-distorted, Object space - apply scale); flutes are sine bands with
  a bump of 0.3 mm. `pattern=False` / `--no-pattern` drops both; `variation=False` drops all procedural detail.

## Workwear and PPE (presets `hi_vis_fabric`, `hi_vis_fabric_orange`, `retroreflective_tape`, `cotton_tshirt`, `denim`, `hard_hat_hdpe`; ranges = `MEASURED_RANGES`, tested)

| preset | albedo luminance (linear) | roughness | other | source |
|---|---|---|---|---|
| `hi_vis_fabric` | 0.70-0.87 (preset xy 0.380/0.520, Y 0.78 -> linear 0.573, 0.917, 0.031) | 0.5-0.8 | Sheen 0.1-0.3 (0.2: more sheen + AgX washes the yellow out); polyester mesh weave pitch 0.8-2.5 mm (1.5) | EN ISO 20471:2013 Table 2: fluorescent yellow polygon xy (0.387,0.610) (0.356,0.494) (0.398,0.452) (0.460,0.540), beta >= 0.70 |
| `hi_vis_fabric_orange` | 0.25-0.34 (preset xy 0.560/0.370, Y 0.29) | 0.5-0.8 | as above | EN ISO 20471:2013 Table 2: orange-red polygon (0.610,0.390) (0.535,0.375) (0.570,0.340) (0.655,0.345), beta >= 0.40 |
| `retroreflective_tape` | 0.25-0.55 (grey 0.40 by day; visual estimate, not measured) | base 0.4-0.7; retro lobe 0.1-0.3 (0.2) | Mix 0.6 of a metallic glossy lobe, F0 0.9, Normal = Geometry Incoming | Retroreflection approximation (below); EN ISO 20471 retroreflective material: R_A >= 330 cd lx^-1 m^-2 at 12' observation / 5 deg entrance (published summaries of the standard) |
| `cotton_tshirt` | 0.013-0.87 (any dye; `--color`) | 0.8-1.0 | Sheen 0.3-0.8 (0.5); jersey wale pitch 0.4-1.2 mm (0.7 ~ 14 wales/cm) | Knit and woven fabric (practice values, below) |
| `denim` | 0.02-0.25 (indigo warp 0.035, 0.05, 0.11 -> 0.047; up to ~0.21 where the ecru weft shows) | 0.75-0.95 | Sheen 0.1-0.5 (0.3); twill rib pitch 0.5-1.5 mm (0.9), weft share <= 0.35 (3/1 warp-faced) | Knit and woven fabric (practice values, below) |
| `hard_hat_hdpe` | 0.05-0.87 (any moulded colour; default safety yellow 0.56) | 0.25-0.35 (0.30 ±0.03) | IOR 1.54 (F0 ~0.045) | HDPE helmet shell: refractive index of polyethylene ~1.54 (polymer handbooks / refractiveindex.info); roughness = moulded-gloss practice |

- **Fluorescence (hi-vis).** Fluorescent dyes absorb blue/UV and re-emit yellow-green, so the luminance factor can exceed
  what a non-fluorescent reflector of that chromaticity reaches. A BSDF with Base Color <= 1 cannot do that: yellow fits
  (beta 0.78 inside the polygon and the sRGB gamut), orange-red tops out near beta 0.31 inside the polygon, so the preset
  stays at 0.29 (documented shortfall vs the 0.40 minimum). For a daylight hero shot a small `Emission Color` = base,
  `Emission Strength` 0.05-0.2 fakes the extra glow - it also glows in the dark, so never use it for night scenes.
  Keep the view transform in mind: AgX desaturates very saturated albedo; judge the colour under Standard or AgX Punchy.
- **Retroreflection approximation.** Glass-bead / prismatic tape returns light towards its source within a cone of a
  few tenths of a degree. The preset mixes the grey day surface with a metallic glossy lobe whose shading normal is the
  view vector (`Geometry > Incoming`): the mirror direction of a light at the camera is then the camera itself at any
  viewing angle, so camera-mounted lights / headlamps / flash light the tape brightly while side light is reflected
  away. Approximations: the cone is far wider than real (roughness 0.2, so a light a little off the lens still counts),
  the peak is much lower than a real R_A of 330 (which is ~1000x a white Lambertian), the return does not fall with
  entrance angle, and environment light from behind the camera also returns (correct in spirit). Tested gate: light at
  the camera >= 5x brighter than the same light rotated 90 deg around the normal (same incidence; Cycles ~21x, EEVEE ~120x; plain glossy plastic 1.0x).
- **Knit and woven fabric.** Thread pitch values are textile practice (single jersey 12-16 wales/cm; denim twill ribs
  ~1 mm; birdseye / hi-vis polyester mesh 1-2 mm), not spectrophotometer data. The weave is a product of two sine thread
  profiles (bump only); the twill is a diagonal saw with the weft colour on one rib flank. Both are in metres (apply scale):
  Object space on rigid meshes, UV-metres or `rest_position` on deforming garments (`coords`, colour-and-sockets.md). Sub-millimetre relief aliases at full-body framing: it averages into a slightly darker, rougher read,
  which is what cloth does; `pattern=False` drops it for distant shots.

## RAL powder coat (presets `powder_coat_ral5010`, `powder_coat_ral2001`; fixed colour, tested in `blender-hard-surface-modeling`)
Measured data, not eyeballed: RAL Classic Lab (D50, 2 deg) and LRV as the RAL web shop publishes them (`https://ral-shop.nl/en/kleur/ral-5010`, `/ral-2001`, "official RAL value").
`lab_d50_to_linear()` = Lab -> XYZ(D50) -> Bradford -> D65 -> linear Rec.709 (clip < 0); it reproduces the shop's indicative hex (#00437D, #BF4C1A) to +-1/255.

| preset | RAL | Lab (D50) | LRV | linear base | roughness |
|---|---|---|---|---|---|
| `powder_coat_ral5010` | 5010 Gentian blue | 26.2 / -6.0 / -41.0 | 9.4 | 0.000, 0.056, 0.205 | 0.38 (+-0.03) |
| `powder_coat_ral2001` | 2001 Red orange | 48.1 / 45.2 / 50.8 | 17.9 | 0.520, 0.073, 0.011 | 0.38 (+-0.03) |

Powder coat is a polymer film over steel, so metallic = 0; a 60-80 GU semi-gloss maps to Principled roughness ~0.38 plus a faint orange-peel bump (0.15 mm).
The very saturated blue has a negative linear red (out of the sRGB gamut) that is clipped; judge it under honest light before shipping (AgX desaturates it a little).

## Skin (Principled v2 SSS; tune per character)

| tone | base (linear) | notes |
|---|---|---|
| light | 0.58, 0.35, 0.28 | `Subsurface Weight` 0.5-1, Radius (1.0, 0.35, 0.2) x Scale 0.005-0.04 m |
| medium | 0.38, 0.22, 0.15 | method `RANDOM_WALK_SKIN`, IOR 1.4 |
| dark | 0.17, 0.08, 0.055 | keep above sRGB 30; roughness 0.4-0.55 |

- SSS follows anatomy: strongest on ears, nose, lips, eyelids, fingertips; weak over bone (forehead, shins) - drive `Subsurface Weight` from a mask (vertex colour or map) when the character matters.
- Micro detail goes into **roughness** (pores, vellus hair via `Sheen 0.1-0.2`), not into big bump.
- Judge with a hard backlight (flesh must glow red at ears/nostrils) and with Base Color black (reveals specular/roughness errors).

## Preset table (generated by `material_presets --list --markdown`)

| preset | kind | base colour (linear) | metallic | roughness | extra inputs | note |
|---|---|---|---|---|---|---|
| `steel_brushed` | metal | 0.560, 0.570, 0.580 | 1 | 0.38 | Anisotropic=0.55 | iron F0; anisotropic needs a Tangent/UV direction to show; rough 0.3-0.45 |
| `steel_galvanised` | metal | 0.600, 0.640, 0.660 | 1 | 0.42 |  | zinc-ish F0 dulled by oxide; spangle = colour jitter + roughness noise |
| `steel_stainless` | metal | 0.550, 0.556, 0.554 | 1 | 0.28 |  | chromium F0; rough 0.2-0.35 |
| `aluminium` | metal | 0.913, 0.922, 0.924 | 1 | 0.35 |  | aluminium F0; anodised: rough 0.4-0.5 |
| `chrome` | metal | 0.550, 0.556, 0.554 | 1 | 0.04 |  | mirror; needs something to reflect (HDRI / softbox) |
| `gold` | metal | 1.000, 0.782, 0.344 | 1 | 0.20 |  | gold F0 |
| `copper` | metal | 0.955, 0.638, 0.538 | 1 | 0.25 |  | copper F0 |
| `brass` | metal | 0.910, 0.778, 0.423 | 1 | 0.30 |  | brass F0 |
| `titanium` | metal | 0.542, 0.497, 0.449 | 1 | 0.35 |  | titanium F0 |
| `paint_gloss` | paint | 0.550, 0.040, 0.030 (default; `--color`) | 0 | 0.35 | Coat Weight=1; Coat Roughness=0.04 | automotive: colour layer + clear coat |
| `powder_coat_ral5010` | paint | 0.000, 0.056, 0.205 | 0 | 0.38 | | RAL 5010 gentian blue, Lab 26.2/-6.0/-41.0 (D50), LRV 9.4; powder coat |
| `powder_coat_ral2001` | paint | 0.520, 0.073, 0.011 | 0 | 0.38 | | RAL 2001 red orange, Lab 48.1/45.2/50.8 (D50), LRV 17.9; powder coat |
| `paint_satin` | paint | 0.100, 0.250, 0.550 (default; `--color`) | 0 | 0.45 |  | industrial enamel, slight orange peel |
| `painted_metal` | paint | 0.600, 0.420, 0.030 (default; `--color`) | 0 | 0.50 |  | paint over metal is a DIELECTRIC (metallic 0); wear exposes the metal later |
| `paint_matte` | paint | 0.350, 0.350, 0.330 (default; `--color`) | 0 | 0.72 |  | matte coating |
| `rubber_black` | rubber | 0.025, 0.025, 0.025 | 0 | 0.78 | Specular IOR Level=0.4 | rubber albedo ~sRGB 45; tyre tread/wear needs detail maps |
| `plastic_glossy` | plastic | 0.550, 0.550, 0.550 (default; `--color`) | 0 | 0.22 |  | injection moulded, polished |
| `plastic_abs` | plastic | 0.450, 0.450, 0.430 (default; `--color`) | 0 | 0.38 |  | ABS housing, textured finish |
| `plastic_matte` | plastic | 0.350, 0.350, 0.350 (default; `--color`) | 0 | 0.55 |  | matte / satin polymer |
| `concrete` | mineral | 0.330, 0.330, 0.320 | 0 | 0.86 |  | albedo ~sRGB 160; large-scale tone drift + pitting |
| `asphalt` | mineral | 0.045, 0.045, 0.047 | 0 | 0.90 |  | albedo ~sRGB 60 |
| `glass_clear` | glass | 1.000, 1.000, 1.000 | 0 | 0.00 | Transmission Weight=1; IOR=1.5 | solid glass IOR 1.5; EEVEE needs raytracing for refraction |
| `glass_thin` | glass | 1.000, 1.000, 1.000 | 0 | 0.00 | Transmission Weight=1; IOR=1.5; Thin Wall=True | window pane (no refraction offset); set a thickness-less sheet |
| `glass_frosted` | glass | 1.000, 1.000, 1.000 | 0 | 0.28 | Transmission Weight=1; IOR=1.5 | frosted/etched glass rough 0.2-0.4 |
| `skin_light` | skin | 0.580, 0.350, 0.280 | 0 | 0.48 | Subsurface Weight=0.8; Subsurface Radius=(1.0, 0.35, 0.2); Subsurface Scale=0.02; Subsurface IOR=1.4; IOR=1.4; Sheen Weight=0.15; Sheen Roughness=0.5 | SSS scale 0.005-0.04 m for a head; roughness 0.4-0.7; thin flesh glows under backlight |
| `skin_medium` | skin | 0.380, 0.220, 0.150 | 0 | 0.50 | Subsurface Weight=0.7; Subsurface Radius=(1.0, 0.3, 0.15); Subsurface Scale=0.02; Subsurface IOR=1.4; IOR=1.4; Sheen Weight=0.15; Sheen Roughness=0.5 | medium skin tone |
| `skin_dark` | skin | 0.170, 0.080, 0.055 | 0 | 0.45 | Subsurface Weight=0.5; Subsurface Radius=(1.0, 0.25, 0.12); Subsurface Scale=0.02; Subsurface IOR=1.4; IOR=1.4; Sheen Weight=0.1; Sheen Roughness=0.5 | dark skin tone; keep albedo above sRGB 30 |
| `fabric_cotton` | fabric | 0.300, 0.300, 0.280 (default; `--color`) | 0 | 0.92 | Sheen Weight=0.6; Sheen Roughness=0.45 | sheen fakes fibre scatter; weave detail needs a texture |
| `leather` | fabric | 0.070, 0.035, 0.020 | 0 | 0.55 | Coat Weight=0.2; Coat Roughness=0.3 | grain via noise bump; real grain from a scan is better |
| `wood_raw` | wood | 0.500, 0.330, 0.180 (default; `--color`) | 0 | 0.75 | grain rings 4 mm along X | sawn/sanded softwood; `--color` = earlywood tone (oak/walnut), latewood = x0.55; grain runs along X |
| `wood_varnished` | wood | 0.400, 0.220, 0.090 (default; `--color`) | 0 | 0.50 | Coat Weight=1; Coat Roughness=0.08; Coat IOR=1.5; grain rings 4 mm along X | varnish wets/darkens the wood; gloss lives in the clear coat (satin: Coat Roughness 0.2-0.3) |
| `cardboard` | paper | 0.351, 0.208, 0.110 (default; `--color`) | 0 | 0.50 | flute pitch 7.75 mm along X | corrugated brown kraft (Physically Based); C-flute 7.75 mm pitch telegraphs through the liner; `pattern=False` = flat liner |
| `hi_vis_fabric` | fabric | 0.573, 0.917, 0.031 (default; `--color`) | 0 | 0.65 | Sheen Weight=0.2; Sheen Roughness=0.4; weave pitch 1.5 mm | fluorescent yellow polyester mesh (EN ISO 20471 xy 0.380/0.520, beta 0.78); low sheen keeps saturation |
| `hi_vis_fabric_orange` | fabric | 0.949, 0.121, 0.023 (default; `--color`) | 0 | 0.65 | Sheen Weight=0.2; Sheen Roughness=0.4; weave pitch 1.5 mm | fluorescent orange-red (xy 0.560/0.370); beta 0.29 < 0.40: fluorescence not representable |
| `retroreflective_tape` | retro | 0.400, 0.400, 0.400 | 0 | 0.55 | retro lobe weight 0.6, rough 0.2 | glass-bead tape: grey by day; view-aligned glossy lobe (Normal = Incoming) returns light to a co-located source |
| `cotton_tshirt` | fabric | 0.300, 0.300, 0.300 (default; `--color`) | 0 | 0.90 | Sheen Weight=0.5; Sheen Roughness=0.5; weave pitch 0.7 mm | single-jersey cotton knit (~14 wales/cm); sheen = fibre fuzz |
| `denim` | fabric | 0.035, 0.050, 0.110 (default; `--color`) | 0 | 0.85 | Sheen Weight=0.3; Sheen Roughness=0.5; twill pitch 0.9 mm | 3/1 warp-faced twill: `--color` = indigo warp, ecru weft shows in the twill lines |
| `hard_hat_hdpe` | plastic | 0.800, 0.550, 0.000 (default; `--color`) | 0 | 0.30 | IOR=1.54 | HDPE shell (n 1.54), moulded gloss; rough 0.25-0.35 |
| `emissive` | emissive | 1.000, 0.850, 0.600 (default; `--color`) | 0 | 0.50 | Emission Strength=5 | Emission Strength must be > 0 on 5.x (default is 0) |

`--color "#RRGGBB"` takes **sRGB hex** (what a designer writes) and converts to linear; fixed-colour presets (metals, rubber, concrete ...)
reject a custom colour so that a metal cannot be tinted by accident - paint it with a `paint_*` preset instead.
