# Rendering animation: budgets, resume, flicker

## Budget first
`seconds_per_frame × frames / machines`. Measure 3 frames of the *hardest* shot at the final preset (`render_frames
--max-frames 3 --out-dir out/probe`), read `seconds_per_frame`, then scale. Typical lever order when over budget:
resolution % → samples (adaptive threshold up to 0.02–0.03 + denoise) → bounces → EEVEE instead of Cycles → fewer frames (fps 24 → 12 on twos).
Do not cut by raising clamp (dulls highlights) or by turning denoising off (noise flickers).

## Rendering in chunks (`render_frames`)
- Every call starts from an empty output folder: it does not see the frames of an earlier call. Drive the range yourself with `--start`/`--end`.
- `--budget-seconds S` stops cleanly before a frame that would overrun; keep it below `timeoutSec` (a timeout commits nothing). `--max-frames N`; `--dry-run`.
- Continue with `--start` = last entry of `rendered_frames` + 1 while `remaining` > 0. Use one `outputDir` for all chunks: file names never collide.
- `--shard i/n` renders frames with `index % n == i`.
- `render_manifest.json` records the seconds per frame of the last chunk; `eta_seconds` = average × remaining.
- Cycles `use_persistent_data` keeps the BVH between frames (preset sets it); it needs more RAM.

## Flicker and consistency
- Cycles: `use_animated_seed` on (new noise each frame, no "dirty window"); keep denoise on; fixed seed only for single stills.
- Do not animate things that change the denoiser's idea of the image (random per-frame emission).
- EEVEE: temporal reprojection/denoise are tuned for stills; if shadows shimmer raise `shadow_ray_count`/`shadow_step_count`, and
  avoid ray-tracing resolution 1:16 in animation.
- Lighting continuity across shots: pin sun bearing within ~30°, light the wide shot and propagate to coverage, check contact sheets
  with `compare_to_reference` between shots (mean luma outliers > 0.5 stop).
- Motion blur on only if the delivery wants a film look (see `atmosphere-dof-motion.md`).

## Output
- Masters: PNG sequence (8-bit display) or multilayer EXR 16-bit DWAA (`render_preset --exr-multilayer`) for comp/grade.
- Encode with ffmpeg outside Blender: `ffmpeg -framerate 24 -i frame_%04d.png -c:v libx264 -pix_fmt yuv420p -crf 16 out.mp4`
  (even dimensions required). The encode choice (codec, keyframe interval for scrubbing) belongs to the delivery pipeline.
- Apple Silicon: Cycles on Metal GPU via `render_preset --device AUTO`.
