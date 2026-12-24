# Wear, grime, dust - how `wear_layers` builds believable age

Principle: **layers, not painted colour.** Every effect is a black/white mask that places colour, roughness, metallic and (for scratches)
a bump; the base material is untouched underneath. Masks need contrast (clamped thresholds, not soft fog) or they barely show.

## Layer stack (bottom -> top; later layers sit on earlier ones)

| # | Layer | Mask | Effect | Where it must (not) appear |
|---|---|---|---|---|
| 1 | scratches | Voronoi *distance-to-edge* lines x sparse noise gate | bare-metal colour, roughness 0.3, metallic 1, small bump | everywhere, thin, directionless |
| 2 | edge wear | convex-crease distance field + ragged noise | chip to substrate (`chip`) or burnish (`polish`: roughness 0.12) | **convex edges only**, never flat faces or cavities |
| 3 | cavity dirt | concave-crease distance field + noise | multiply dark brown, roughness 0.85 | concave corners, seams, under lips |
| 4 | grime gradient | Generated Z (bottom-heavy) x noise | multiply grey-brown, roughness 0.8 | lower part of the object (splash, ground contact) |
| 5 | dust | up-facing normal (N.Z) x noise film | light grey-beige, roughness 0.9 | **upward-facing surfaces only**; added last |

## Levels

| level | edge | cavity | scratches | grime | dust | use |
|---|---|---|---|---|---|---|
| `hero-clean` | 0 | 0 | 0 | 0 | 0 | the finish as designed (product/marketing) - the default when the brief says nothing about age |
| `lightly-used` | 0.25 | 0.30 | 0.12 | 0.15 | 0.12 | a few chips on sharp edges, little grime (chip cap 8 %) |
| `field-worn` | 0.60 | 0.60 | 0.35 | 0.40 | 0.35 | working equipment: 30-60 % of convex edges bare (chip cap 20 %) |

Amounts are *coverage* of the chip envelope (0.25 = a few chips along the crease, 1 = every crease chipped, still limited by the cap below).
Override per layer (`--edge 0.4 --dust 0`). Restraint reads as realism: one or two strong cues beat all five at once. Keep age optional, off by default.

## Chips are defined in world units and capped (independent of mesh density and object scale)

| knob | default | meaning |
|---|---|---|
| `--chip-mm` (API `band`, metres) | 3 mm lightly-used / 6 mm field-worn (cavity dirt: 2x) | widest a chip may be |
| thickness limit | 0.5 x thinnest bbox dimension | a 3 mm plate gets <= 1.5 mm chips |
| `--max-chipped` | 0.08 lightly-used / 0.20 field-worn | max fraction of EACH object's surface the chip strips may cover; the width shrinks to `cap x area / (2 x crease length)` |

Crease length is weighted by turn angle (a 90 deg corner counts once whether sharp or a 3-segment bevel), so the limit does not depend on how the
mesh is tessellated. Chip noise runs in metres (object scale folded in) with clusters ~4x chip width and a 12 % fine rim: chips are
clusters along the edge, not salt-and-pepper. Measured (rendering the mask, `_wear_lib.measure_mask`): 3 mm plate and 1 m cube, same preset,
worst case `--edge 1`: 1.1 % / 0.5 % chipped (was 78 % on the plate), triangle count unchanged. Gate: `chip.chipped_fraction_bound <= chip.cap`.

## Mask sources

| source | how | cost | right for |
|---|---|---|---|
| `auto` (default) | `attr` when the mesh already resolves the chip width (or you passed `--densify`), else `live` - or, for an **EEVEE target** (`--engine`, default the scene's render engine), `baked` (one object) / `attr` (several objects share the material); **never subdivides** | 0 tris | everything |
| `attr` | `compute_edge_attrs()` writes FLOAT vertex attributes `bx_edge`, `bx_cavity` = 1 on a crease (>= 20 deg dihedral), falling linearly to 0 at the chip width (Dijkstra along mesh edges); the threshold is calibrated on the real triangles so the cap holds | ~0 at render; engine independent; survives bake/export; needs edges <= chip width | hard-surface props with enough vertices, EEVEE/glTF |
| `live` | Bevel node (edge), AO node (cavity), radius = chip width | +20 % each; Cycles only; stochastic; flat faces must be flat-shaded | thin parts and meshes you must not densify |
| `baked` | the `live` Bevel/AO field baked once (Cycles EMIT, `bake_maps.bake_socket`) into a packed Non-Color UV image `bx_wear_<edge\|cavity>_<obj>`; the Cycles-only nodes are removed. Size auto = texel <= chip width / 2 (256..2048, `--bake-res`), 4 samples (`--bake-samples`); warns when the texel is coarser | 0 tris; one bake (~1-8 s); one object per material (UVs auto-unwrapped if missing) | EEVEE / glTF targets on coarse meshes, finals, animation |
| (export) | `bake_maps --maps curvature ao` | baseline | whole-material bakes for export |

**EEVEE gate**, 0.2 m crate, 12 mm bevels, field-worn edge 1.0): `auto` under EEVEE was `live` -> edge field on the
outline ring 0.0004, EEVEE chip fraction 0.0003 (invisible). Now `baked`: ring 0.245 (Cycles live reference 0.245), face centre 0.0003, EEVEE
chip fraction 0.028 <= cap 0.20. An explicit `live` with an EEVEE target keeps `live` but warns "... invisible in EEVEE". Every source labels its
field node `bx_wear <edge|cavity> field` (probe it with `_wear_lib.render_mask_view`).

**Vertex-density trap:** an attribute interpolates across each face, so a large flat quad whose corners lie on creases reads fully worn. The script never
fixes this silently: `auto` falls back to `live` and says what attr would cost; explicit `attr` on a coarse mesh warns with the tri cost
(`tri_warnings`: "needs ~+N tris") and keeps the cap by raising the threshold (wear nearly vanishes on a bare plate). `--densify <max edge m>` is the
explicit opt-in (grid fill, flat faces stay flat); it reports `tris {before, after, delta}`. `live` + smooth-shaded big faces warns (`warnings`):
the Bevel normal is compared with the flat face normal, so a tilted shading normal reads as wear - use smooth-by-angle / weighted normals.
Hidden internal faces (where parts touch) read as full cavity - delete them. On pre-beveled meshes whose bevel is much wider than the chip, `live`
marks only the facet boundaries; prefer `attr`/baked there.

**Tri-budget guard:** every result carries `tris = {before, after, delta}` (mesh triangles of the file when opened vs when saved).
Gate: `delta == 0` unless you passed `--densify`.

## Recipes (numbers from measured product/lookdev practice)

- **Edge chips on paint**: tiny bright chips on the sharpest convex edges only, bare substrate colour (steel F0 0.56/0.57/0.58), roughness 0.4-0.5, metallic 1 inside the chip.
- **Dust**: up-facing mask `smoothstep(N.Z, 0.55 -> 0.95)` x noise film; colour ~ (0.45, 0.41, 0.35) linear, roughness 0.9, ~3 % film strength; show it with raking light. At macro scale use geometry specks.
- **Fingerprints/smudges** only read against a *reflected softbox*: deposit pulls roughness toward ~0.3; no reflection = invisible.
- **Grime** darkens with Multiply (preserves the base texture); **efflorescence/chalk** lightens with Screen; chain order sets age (decal before grime reads old).
- Order matters for metals: dust and grime set roughness only; do not set `Metallic` fractionally (dust over metal is a dielectric film but a thin one - leave metal at 1 and let colour/roughness carry it).

## Determinism

`--seed N` offsets every noise (4D `W`), so the same seed gives a pixel-identical result and a different seed a different pattern - needed for
regenerating a fleet of assets (each crate gets its own seed) and for frame-stable animation (the masks are in object space, they do not swim).
