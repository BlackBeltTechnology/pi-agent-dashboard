# Motion QA — numeric gates

Read when: validating any animation before render/export, or when "something looks off".
`scripts/motion_qa run_qa(...)` samples every frame (world matrices from the evaluated scene) and returns `ok` + per-gate numbers.

| Gate | Metric | Default | Measured on the tests |
|---|---|---|---|
| Wheel slip | `Σ|r·Δθ − d| / Σ|d|` per wheel over frame steps (d = signed hub displacement along body forward; **path length**, not net travel), cumulative and worst 10-frame window (ignores windows with < 5 cm path) | ≤ 1 % cum, ≤ 3 % window | bake: 4e-6 %; half-roll 50 % (also on an exact closed loop); 1.5° residual on a 10 m closed loop 0.08 % (net-travel metric said 196 %); reversed roll 200 % |
| Velocity spikes | **jerk** (3rd difference of position) outlier: `|p[i+2] − 3p[i+1] + 3p[i] − p[i−1]|` > median + 6·σ_MAD **and** > 25 % of top per-frame speed; one event → the two frames bounding the jump | none | 20-frame trapezoid ramps, eased move with holds: 0 flags (old 2nd-difference test: 38–44); 1-frame pop, permanent step, 1-frame velocity step: flagged |
| Floor penetration | world-bbox depth below `floor_z` | ≤ 2 mm | rigid-body crates 5e-8 m |
| Obstacle overlap (bbox, coarse) | min-axis bbox overlap with listed obstacles | ≤ 2 mm | 0.4 m overlap detected; blind to shape (fork in pallet pocket = 4 cm "hit", 1 mm pin through a plate = pass) |
| Mesh penetration | `penetration_mesh`: swept-bbox obstacle cull, then `BVHTree.overlap` of evaluated world meshes per frame (bbox pre-filter), pairs from `allowed` skipped; approx. depth per hit | 0 triangle pairs (or `max_depth` m) | fork in pocket 0 hits; pin through decks all frames; wheel↔floor allowed; 1 mover + 1 near + 200 far obstacles × 120 f: 0.18 s → 0.02 s (200 culled, same hits) |
| Loop seam | `loop_check.check_loop`: pos pop ≤ 1 mm, rot pop ≤ 0.1°, seam kink ≤ 1.25 | all | fixed clip kink 0.43; steep end slope 4.25 → fail |
| Mechanism alignment | piston: angle between part axis and anchor line | ≤ 0.01° | 9e-6° |
| IK | effector error to reachable target | ≤ 1 mm | 0.08 mm |
| Stage overlap (telescopes) | `stage_height − slide` | ≥ min_overlap | 0.25 |

## Procedure
1. Evaluate frames sequentially (never random jumps if physics/sim exists). 2. Run the gates for the objects that move. 3. Fix at the source (key timing, easing, constraints) — not by smoothing the output.
4. Re-run; keep the numbers in the report. Pixel-level checks (blur, strobing) belong to the render step.

## Interpreting flags
- Spike on the **first/last** frame of a LINEAR-keyed move = instant velocity step → add ease or a lead-in key.
- Spike mid-clip = teleport/constraint flip/Euler wrap (→ `to_euler('XYZ', prev)`, or switch rotation mode to quaternion for tumbling parts).
- Slip rising with curvature = shared travel value instead of per-wheel (see mechanical-rigs).
- Huge slip (tens of %) on a fast wheel = sampling alias, not slip: the roll angle is unwrapped per frame, so a wheel turning > π rad/frame (r 0.3 m at 24 fps: > 22.6 m/s, easily reached at the peak of a cubic ease-in-out lap) is misread. Check `max |Δθ|`/frame; slow the move or sample sub-frames. (Also a wagon-wheel strobe in the render.)
- `seam_kink` > 1.25 with `pos_pop` = 0: ends match in value but not slope → `make_loop` (snaps end value, Cycles modifier, auto-clamped handles) or fix the end handles.
- Penetration only on contact frames = collision margin / bbox vs rotated geometry; check with the real mesh before "fixing".

## Mesh-level penetration (`penetration_mesh`, `run_qa(mesh_obstacles=…, allowed=…)`)
- `penetration_mesh(objs, obstacles, frames, allowed=(), tol_pairs=0, margin=0.0, cull=True, cull_pad=0.0, stride=1)`: per frame, for every objs × obstacles pair whose world bboxes overlap (fast pre-filter), build/reuse world-space BVHs of the *evaluated* meshes and call `overlap`. Result: `ok`, `hits {"A|B": {frames, max_tri_pairs}}`, `bbox_overlap_checks`, `mesh_checks`, `allowed_skipped`, `obstacles_tested`, `obstacles_culled`, `pairs_culled`, `frames_sampled`, `frames_tested`, `stride`, `timing_s {sweep, mesh, total}`.
- **Allowed contacts**: `("Fork*", "Pallet")`, `("Wheel*", "Floor")` or `"Wheel*:Floor"` (fnmatch globs, either order) are skipped entirely — intended contact (wheels on floor, goods seated on beams) is numerically undecided when surfaces touch exactly. Either list it or model a ≥ 0.5 mm gap; anything not listed must be 0 triangle pairs.
- **Large scenes** (field test: 28 moving parts × 14 obstacles of a warehouse, > 10 min before the fix):
  1. Sweep pass: world bbox per sampled frame of every moving object and every obstacle that *may* move; pairs whose swept boxes (union over frames, padded `margin + cull_pad`) never meet are culled before any BVH work (`obstacles_culled`). Hits are identical to `cull=False` — a culled pair can not pass the per-frame bbox test.
  2. Mesh pass visits only frames where some live pair's boxes overlap (`frames_tested`); moving BVHs are built once per frame (not per pair), static obstacle BVHs once per run (no eviction).
  3. Static = not in `objs`, parent chain without action/driver/NLA (object, data, shape keys), constraints, or time-dependent modifiers (only BEVEL/SUBSURF/MIRROR/SOLIDIFY/… count as static; geometry nodes, armature, hook → dynamic). Safety net: a "static" obstacle whose bbox differs at first vs last frame is re-swept per frame.
  4. `stride=N` (CLI `--mesh-stride N`): tests `frames[::N]` + first + last + keyed frames of the moving objects (and parents): every key of a sparse (hand-keyed) F-curve, only the turning points (local extremes, hold starts/ends) of a dense/baked one — so `stride` also works on a key-per-frame bake (field test: 601-frame bake went 601 → stride-sampled). Faster, can miss contacts shorter than N frames — final QA uses `stride=1`.
  5. Mesh obstacles must be real objects: collection-instance empties have no mesh (realise or pass the instanced objects).
- CLI: `--mesh-obstacles Rack,Pallet --allow 'Fork*:Pallet' --allow 'Wheel*:Floor' [--mesh-stride 2] [--mesh-pad 0.05]`; `run_qa(mesh_stride=, mesh_cull_pad=)`.
- **Depth** (approximate): each hit frame measures the deepest vertex of either mesh inside the other (`BVHTree.find_nearest`, inside when the offset points against the outward face normal; bidirectional). Hit record: `max_depth_m`, `max_depth_frame`. Lower bound: a crossing with no vertex inside (edge through edge, thin blade through a face) reads ~0; needs closed, outward-wound meshes. Measured: 0.4 m box pushed 5 mm / 50 mm into a 1 m box → 0.005 / 0.050 m.
- **`max_depth` gate** (`penetration_mesh(max_depth=)`, `run_qa(mesh_max_depth=)`, CLI `--mesh-max-depth`): hits with `max_depth_m ≤ max_depth` do not fail `ok` (still listed). `max_depth=0.01`: 5 mm push passes, 50 mm fails. Default None = any hit fails.

## Stripped evaluation (`run_qa(strip=True)`, `--strip`, `_oa_lib.sample_matrices(strip_to=)`)
Every `frame_set` evaluates the whole scene; in a production scene (hundreds of animated / modifier-heavy objects) QA takes minutes.
`_oa_lib.stripped_scene(objs)` links only `dependency_closure(objs)` — parents, constraint/modifier/curve-data targets (Follow Path curve, hooks, booleans, geometry-nodes object inputs), driver targets (object, or the objects using a targeted data-block), rigid-body-constraint partners, transitively — into a temporary scene that becomes the window scene for the block. Nothing is copied or deleted; on exit the original scene, view layer and frame are re-activated and re-evaluated and the temporary scene is removed.
- Identical numbers to the unstripped run (test: matrices diff 0, full `run_qa` report equal). Measured: rig + 300 unrelated subsurf+wave meshes, 60 frames: `sample_matrices` 2.8 s → 0.08 s, `run_qa` 7.7–8.8 s → 0.11 s.
- `rep["strip"] = {objects, names, skipped, s}`. Falls back to the full scene (`skipped` = reason) with no window or when a closure object is in a simulation that reads the scene (rigid body, cloth, soft body, fluid, particles, dynamic paint, ocean).
- A dependency the closure can not see (a Python driver reading arbitrary objects, a scene-level driver) would be missing — compare one stripped vs full run when in doubt.

- `wheel_slip` fast wheels: each frame step is sub-sampled (`frame_set(f, subframe)`, n = ceil(predicted roll / (pi/2)), max 64) when the hub travel predicts > pi/2 of roll per frame, so a wheel turning > pi per frame is not aliased (field: 40 % false slip on the closed demo). Pass `body=` whenever the vehicle can reverse or pivot: without it every hub step counts as forward and a reversing hub reads as 2x slip.
