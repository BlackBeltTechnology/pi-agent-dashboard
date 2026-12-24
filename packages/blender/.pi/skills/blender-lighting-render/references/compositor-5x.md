# Compositor on Blender 5.x (verified on 5.3.0) — what `post_fx` relies on

## Where the tree lives
- `scene.compositing_node_group` = a `CompositorNodeTree` datablock. **5.3 deprecates it** (DeprecationWarning "expected to
  be removed in Blender 6.0": the compositor became a stack of *compositor effects*, `scene.compositor_effects`, each
  with `.node_group`, `.enable_for_render`, `.enable_for_preview`). Assigning the old property still works and creates
  the active effect. `_lr_lib.set_compositor_group()` silences the warning and sets `render.use_compositing = True`.
  A future-proof variant: `eff = scene.compositor_effects.new("name"); eff.node_group = g` (`.new` works ✔, not rendered in tests).
- Output: `g.interface.new_socket("Image", in_out='OUTPUT', socket_type='NodeSocketColor')` + `NodeGroupOutput`.
  `CompositorNodeComposite` is gone.

## Node options are input sockets now
| Node | Sockets (✔ names) |
|---|---|
| `CompositorNodeGlare` | `Type` (MENU: `'Bloom','Ghosts','Streaks','Fog Glow','Simple Star','Sun Beams','Kernel'`), `Quality`, `Threshold`, `Strength`, `Size`, `Smoothness`, `Saturation`, `Tint`, … |
| `CompositorNodeLensdist` | `Type` (MENU `Radial`…), `Distortion`, `Dispersion`, `Jitter`, `Fit` |
| `CompositorNodeBlur` | `Size` (VECTOR), `Type` (MENU `Gaussian`…), `Extend Bounds`, `Separable` |
| `CompositorNodeColorBalance` | `Type` (MENU `Lift/Gamma/Gain`…), **two** `Gain` sockets (VALUE and RGBA) → pick by type: `_lr_lib.sock(node, "Gain", "RGBA")` |
| `CompositorNodeEllipseMask`/`BoxMask` | `Operation` MENU, `Position`, `Size`, `Rotation` |
Set a MENU socket with its display string (`socket.default_value = "Bloom"`); `_lr_lib.set_menu` tries several spellings.
A new Glare node starts as `Streaks`. Present ✔: `Exposure, HueSat, BrightContrast, ColorCorrection, CurveRGB, Denoise, AlphaOver,
Kuwahara, Defocus, BokehBlur, Inpaint, ColorMatte, ImageCoordinates, SceneTime, Switch, Rotate, MapUV, Cryptomatte V2, Group`.
Missing ✔: `Composite, MixRGB, Mix, Math, Value, MapRange, Texture, Vignette, FilmGrain, SunBeams (node; use Glare "Sun Beams")`,
and `CompositorNodeRenderLayers` is spelled **`CompositorNodeRLayers`**.
Use `ShaderNodeMix` (`data_type='RGBA'`, `blend_type`, inputs 6/7 = A/B colour, output `Result`), `ShaderNodeMath`,
`ShaderNodeVectorMath`, `ShaderNodeTexNoise`/`ShaderNodeTexWhiteNoise` inside compositor trees ✔.

## Image Coordinates needs an image
`CompositorNodeImageCoordinates` has an `Image` input that supplies the pixel domain; **unconnected it returns a constant**
(a "vignette" came out flat and "grain" a uniform shift until the node was fed the render). Outputs: `Uniform`, `Normalized`
(0–1), `Pixel` (INT_VECTOR).

## Recipes (all in `post_fx`, numbers ✔)
| Effect | Build | Measured |
|---|---|---|
| Vignette | `Normalized − 0.5` → ×(aspect,1,1) → `LENGTH` → ÷corner → `POWER 2` → ×strength → `1 −` → Mix MULTIPLY | strength 0.5 → corner at 0.547 of centre (linear); centre untouched |
| Film grain | `Pixel` + `SceneTime.Frame` → 4D White Noise → −0.5 → ×(amount/0.2887) → Mix ADD | amount 0.03 → std 0.0301 linear; frame-to-frame correlation ≈ 0 |
| Bloom | Glare `Type=Bloom`, Threshold 1, Strength 0.1–0.4 | halo ring luminance ×1.5+ over no glare |
| Chromatic aberration | `Lensdist.Dispersion` | 0.1 → red/blue centroids 1.25 px apart at 0.8 of the frame width (160 px render); 0 at the centre |
| Mist fog | Mix(image, fog colour) with the `Mist` output (enable `use_pass_mist`, set `world.mist_settings`) | far wall 2× redder than a near one; no shafts |
| Grade | Color Balance gain RGBA, HueSat | gain (1.3,1,0.7) → R/B ×1.5+ |
Keep it light (bloom, vignette, then a correction); stop before it reads as a filter. Grain/vignette are additive/multiplicative in
**scene-linear** (before the view transform), so amounts differ from Photoshop-style display-space numbers. In EEVEE the
compositor runs on the frame result (CPU/GPU); for animation use the same group each frame (grain varies by `SceneTime.Frame`).
