# Organic materials: skin, eyes, hair, fabric, leather (shading side only)

Modelling, rigging, hair systems and MPFB assets live in `blender-human-character`; this note covers the **material values**.

## Skin
- Start from `skin_light|medium|dark` (`material_presets`): Principled `RANDOM_WALK_SKIN`, `Subsurface Weight` 0.5-0.8, `Subsurface Radius` (1.0, 0.3-0.35, 0.15-0.2), `Subsurface Scale` ~0.02 m for a 1:1 head (0.005-0.04 m; scale with the head size - a 3 m giant needs ~10x).
- Base colour comes from a photo-derived albedo with **lighting removed** (no baked shadows). Use `Subsurface Weight` as a **mask** (ears, nose, lips, eyelids, fingertips high; over bone low).
- Roughness 0.4-0.55 with micro-variation (the preset adds object-space noise); oily zones (T-zone, nose, forehead) lower, lips ~0.4, dry zones (elbows, knuckles) higher. Pores are a *roughness + very small bump* effect: Bump Distance ~0.0004 m.
- `Sheen Weight` 0.1-0.2 imitates vellus hair; `Coat` 0 unless the character is wet/sweaty (0.1-0.2, Coat Roughness 0.2).
- Check: Standard view, neutral grey world, then (a) hard backlight -> red glow at ears/nostrils/fingers, (b) Base Color black -> specular only, no plastic highlights, (c) EEVEE and Cycles agree.
- MPFB's `ENHANCED_SSS` skin material uses the same Principled sockets; tune it with the numbers above (see `blender-human-character`).

## Eyes
- Sclera off-white (not 1.0), slight SSS; iris with real depth (parallax or a separate iris mesh); **cornea** as a separate transmissive layer (IOR 1.376, roughness 0.0-0.02) with *shadow visibility off* (`visible_shadow = False`), otherwise a dark ring appears on the eyeball.
- Wet line / tear meniscus: a thin transmissive strip at the lid margin; eyelashes alpha-cut-out hair cards or curves.

## Hair
- Principled Hair BSDF (Cycles) or Principled BSDF with `Anisotropic` + tangent for hair cards; colour via melanin/roughness parameters, not texture tint. Anisotropic highlight needs a Tangent along the strand (UV map aligned to the strand direction).

## Fabric & leather
- Fabric: albedo 60-200 sRGB, roughness 0.85-0.95, `Sheen Weight` 0.3-0.7 (the `fabric_cotton` preset). Weave detail = tiling normal/bump; real thread scale 0.3-1 mm - repeat the texture accordingly (tile size = real swatch size).
- Leather: dark warm albedo, roughness 0.5-0.6, `Coat Weight` 0.1-0.3 for finished leather; grain via a scanned normal/height set (`apply_pbr_set`) rather than noise.

## Glass & liquids
- `glass_clear` solid (IOR 1.5), `glass_thin` window panes (Thin Wall), `glass_frosted` (rough 0.2-0.4). Water IOR 1.33; liquids need an inner surface (volume) - do not fake with a single plane. Real glass is lightly tinted (green edge) - tint through `Base Color` 0.9-0.95, not through Transmission Color.

Workwear fabrics (hi-vis, cotton jersey, denim twill), retroreflective tape and HDPE hard hats: see "Workwear and PPE" in `pbr-values.md`.
