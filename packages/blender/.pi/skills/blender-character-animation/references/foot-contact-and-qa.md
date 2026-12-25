# Foot contact, foot lock and `anim_qa`

## Contact definition (one definition, two scripts)

`L.contact_flags(points, fps, height=0.05, vspeed=0.25)`: frame is "planted" when the contact bone (toe, else foot) is within `height`
metres of its own minimum over the clip **and** `|vz| < vspeed` m/s. Windows = runs of ≥ `min_frames` (6 at 24 fps), gaps of 1 frame are bridged.
Horizontal speed is excluded on purpose (a skating foot must still count as planted, otherwise the metric can never fail).

Known limits: (1) a swing foot that skims the ground for ≥ 6 frames counts as a contact — give the swing real clearance; (2) the first/last
frame of a window (touch-down/lift-off) carries horizontal speed in procedural/mocap data, so `anim_qa` trims `--trim` (1) edge frames;
(3) the minimum over the clip is the floor: a clip that never touches the floor (flying, climbing) needs `--ground-z` and custom windows.

## `foot_lock`

Per window: anchor = window mean XY of the contact point. Inside the window the ankle target = current ankle + (anchor − contact point) in XY;
outside, the edge correction fades to 0 over `--blend` frames (3) — no jump at the window edge. Two-bone IK on thigh/shin:
knee keeps the side it was bent to, biased 2 cm toward the foot's forward direction so a straight leg never flips; foot keeps its world
rotation; only `rotation_quaternion` keys of thigh/shin/foot are written. If the anchor is out of reach the leg is straightened and the residual
is `miss_cm`. Measured on the synthetic FK walk: slip 6.0 → 0.02 cm (anim_qa definition), pops 0, miss 4.2 cm at the extremes (reported).

`--anchor reach` (used by `cycle_along_path`): start at the mean and project it (half steps, ≤ 100 iterations) into every window frame's
reach disc — ankle target within `sqrt(reach² − dz²)` horizontally of the hip. A stance foot of an in-place cycle played through a turn
sweeps an arc (touch-down 7.5 cm behind + 5.8 cm outside the mean in a 1 m turn); the mean is out of reach where the leg is already
extended → 5.9 cm pelvis drop. Reach anchor: 0.01 cm (1 m turns), 0.19 cm (0.6 m, was 10.5); `anchor_shift_cm` reports how far the
footprint moved (9.5 / 21.8 cm). `--max-pelvis-drop M` caps the drop (rest = leg stretch, `miss_cm`); `pelvis_drop_needed_cm` = uncapped.

### Vertical grounding (`--vertical ground`, default)

Mocap/retarget soles wander vertically (field test: MPFB shoe −3.3 … +0.45 cm per frame; toe-off digs in). `foot_lock` now also solves Z:
* **sole** = lowest foot/toe bone point per side, or with `--sole-mesh Shoes [Body]` the lowest evaluated vertex of the foot region
  (`L.foot_chain_bones`: foot + toe roles + every descendant of the foot bone in the mesh's armature + groups named like a toe of that
  side; vertex kept when the SUMMED chain weight ≥ 0.5; or a mesh bone-parented to them) — an MPFB shoe toe box spread over
  toe1-1..toe5-1 (0.2 each) is part of the sole (it was invisible with one-group ≥ 0.5: 4 cm toe sink read 0, 0.5 cm hover read 3.2 cm;
  now 4.02 / 0.50). `anim_qa` reports `sole.region_verts` per side. Use the mesh when the shoe's heel
  or toe box sticks out beyond the bone points (box-shoe test: bones grounded, heel still 0.73 cm under → mesh mode 0.0).
* **floor** = `--ground-z`, else the rest pose's sole height placed with the object matrix at the first frame (`L.rest_ground_z`).
* inside every contact window the ankle target gets `Δz = floor − sole` (hover and sink); outside windows a sole below the floor is
  lifted (lift-only, continuous); edges fade like XY.
* **pelvis**: where a target is beyond the straight leg's reach (0.995 × thigh+shin), the translate bone is lowered by the missing
  height, dilated ±(blend+1) frames and box-averaged (≥ the need, smooth) → `pelvis_drop_max_cm`; `--no-pelvis` skips it.
* Report: `ground_z`, `contact_before_cm` / `contact_after_cm` {hover, sink}, `pelvis_drop_max_cm`. Measured (test): stance soles at
  −3.0 / +1.5 cm → 0.0 / 0.3 cm (bone points, anim_qa windows), mesh hover 0.0, sink 0.0; uniform 4 cm hover → pelvis −4.6 cm, 0.0 cm.
* `--vertical xy` = old XY-only behaviour (stairs, slopes, uneven terrain — the floor is a single height here).
* Limits: a single floor height; grounding can make an edge frame read as contact, so `slip_after_cm` is measured on the planned windows
  (judge with `anim_qa`, which trims 1 edge frame); planted-yaw drift is still not corrected.

Tuning: shallow double windows → raise `--min-frames`; large `miss_cm` → the anchor is unreachable even with the pelvis drop (stride too
long for the target's legs).

## `anim_qa` gates (defaults) and what to do when they fail

| Metric | Gate | Fix |
|---|---|---|
| `foot_slip_max_cm` | ≤ 2.0 | `foot_lock`; check scale `k`, `--in-place` + `--treadmill`; procedural walk: shorten stride |
| `penetration_cm` | ≤ 1.0 | `foot_lock` (vertical ground); raise `--ground-offset` (walk); check `ground_z` (rest-pose lowest foot/toe point at the first QA frame, or `--ground-z`) |
| `sole.sink_cm` (`--sole-mesh`) | ≤ 1.0 | `foot_lock --sole-mesh ...`; any frame, lowest foot-region vertex vs the rest-pose mesh sole (or `--sole-ground-z`) |
| `sole.contact_hover_cm` (`--sole-mesh`) | ≤ 1.0 | same; inside contact windows (trimmed); also reported: `median_cm`, `frames_floating_gt_1cm` |
| `pop_count` | 0 | step > 35°/frame or > 15° and > 4× both neighbours: bad key, quaternion flip, IK knee flip — inspect `pops[]` (frame, bone, deg) |
| `seam.seam_deg` / `seam_cm` (duplicate) | ≤ 2° / ≤ 1 cm | `make_cycle --blend` larger, re-pick start/end, check root `in_place` |
| `seam.seam_step_ratio` (exclusive) | ≤ 3 | same; ratio = seam step / typical per-frame step |

`contact_cm` {hover, sink} = the same contact check on bone points (reported, not gated). **Ground is frame-independent**: the rest
low point is placed with the armature object's matrix at the FIRST QA frame, so root motion / a vertical pass on the rig object no
longer changes the number with the current scene frame (field test: 3.34 vs 0.90 cm for the same animation).

`--strict` fails with `gate-failed` on any failed gate; `result` always carries the numbers.

Measured by the tests: procedural walk on an S-bend 8.8 m path: slip 0.21 cm, penetration 0.0, pops 0; straight path 0.18 cm; MPFB default
layout walk: slip 0.46 cm; cycle seam 0.04–0.06°, 0.0 cm.

## Not covered

Hand/prop contact QA, self-penetration, joint limit checks (anatomical ranges), root-speed spikes. For rigid props use
`blender-object-animation` `motion_qa`.
