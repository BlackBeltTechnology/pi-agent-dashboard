# Retarget method (what `retarget.py` does and where it stops)

## Formula

All rotations are **world** rotations (3x3, orthonormalised). For every target bone `b` mapped to source bone `s`:

```
D(f)         = R_s(f) · R_s,rest⁻¹                 # how the source bone turned since its rest pose, in world axes
R_b(f)       = Y · D(f) · Y⁻¹ · Q_b · R_b,rest     # target world rotation
basis(b)     = natural(b)⁻¹ · pose(b)               # what gets keyed (pose-bone matrix_basis), parents first
```
* `Y` — rotation about +Z taking the source facing onto the target facing. Facing = `left × up`, left = (left thigh head − right
  thigh head), horizontal. Override with `--yaw-deg`.
* `Q_b` — rest alignment. For limb roles with a next role (`upperarm→forearm→hand`, `thigh→shin→foot`; NOT the clavicle, see below):
  shortest rotation from the target's rest segment direction to `Y·(source rest segment)`. Hands and fingers use the forearm's `Q`;
  hips/spine/neck/head/foot/toe use identity (both skeletons are assumed upright, soles on the floor). A-pose source onto a T-pose
  target therefore shows up as a 45° `Q` on the arms and nothing elsewhere.
* Why world rotations: bone rolls, local axes, parent offsets and object transforms never enter — only rest and pose orientation of the
  two bones. That is also why the end-effector error in the tests is 0.000 for equal proportions.

Check: segment direction after retarget = `Y · (source segment direction at frame f)` — by construction.

## Clavicle / shoulder (`--shoulder-align keep|segment`, default `keep`)

The clavicle (`shoulder` role) gets `Q = identity`: it carries only the source clavicle's **motion** (`D(f)` from its reference pose) on
top of the **target's own** collar slope. Old behaviour (`segment`, ≤ 0.7.0): `Q` = shortest arc between the rest segments clavicle head →
upper-arm head. A CMU skeleton has a raised collar (+15° in T-pose and walk), a 3ds Max Biped / Rocketbox collar slopes **down** (−13° in
its A-pose rest), so `Q` turned the target clavicle by ~28° and lifted the shoulder 5–10 cm → "shrug" (pilot v4: clavicle −12.8° rest →
+17.9° mean in the walk, upper-arm head −9.3 → −3.0 cm vs neck base). The upper-arm direction is unaffected (its own `Q` re-aligns
upperarm→forearm in world terms, error 0.000°). Use `segment` only when source and target collars are meant to be identical.
Diagnose: clavicle elevation (clavicle head → upper-arm head, in the trunk frame) and upper-arm head height vs the neck head, rest vs
walk; the *change* must follow the source's change. Test:.

## Source reference pose (`--source-rest-frame auto|rest|N`)

`R_s,rest` is the source's **reference** pose, which is not always the armature rest. CMU / Hahne BVH: the BVH rest (zero
rotations, bones along the OFFSETs) has the neck/head pitched forward and the hips tilted (~21° relative to the legs on 07_01); the
intended reference is **frame 1**, a corrected T-pose (READMEFIRST). With the rest as reference the copy walks with the head bowed
(measured: head pitch +16° mean on a T-pose target, synthetic test 15.0° → 0.000°).
* `auto` (default): frame `f0` of the action is used when it is a T/A pose (`L.is_reference_pose`: legs straight down ≤ 12°, arms
  sideways within 50° of horizontal) **and** differs from the rest by > 5° (`L.rest_vs_pose_deg`, relative to the hips); that frame is
  then skipped in the output when `--frames` is not given. Reported as `source_rest_frame`, `source_rest_delta_deg`.
* `rest` forces the armature rest; `N` forces frame N. `--target-rest-frame N` does the same for a target whose rest is not its
  reference (the pose is read before the bake overwrites it).
* Posture mismatch after retarget (bowed head, hunched spine) = wrong **source reference**, not trunk `Q`: a shortest-arc `Q` on
  spine/neck/head was tried in the field and gave a constant head pitch (the CMU head bone points at its End Site, not "face up").
  Keep trunk `Q` = identity and fix the reference frame.
* Limb **directions** do not depend on the reference (`Q` re-aligns the reference segments); only twist about the segment and the
  trunk do. A hand that swings across the belly therefore does so in the source too — verified on CMU 07_01/35_01 (right hand never
  crosses the target's midline; target hand 8–15 cm closer to the body centre than the source's because of narrower shoulders). It is
  a proportions/clearance issue (thicker torso, vest), not a retarget bug → `arm_clearance` after the retarget/lock.

## Arm clearance (`arm_clearance`)

Torso capsule per frame: axis hips head → first neck head (else top spine tail), radius `--radius` (torso half-width; default
0.6 × half the shoulder-joint distance) + `--garment` (vest/jacket thickness). Checked (on the REAL limb line forearm head → hand head, never the bone's local Y — FBX Biped/Rocketbox bones are ~90° off, F21): forearm at 25/50/75/100 % + hand tip (hand head + forearm direction × hand-bone length) (elbow and
upper arm sit beside the torso anatomically). Per frame and side the smallest upper-arm abduction θ (rotation about the body's forward
axis at the shoulder, sign = hand away from the axis) with clearance ≥ `--margin` is found (0.5° scan + bisection, ≤ `--max-deg` 40);
θ(t) is dilated + box-smoothed (±`--smooth` 3 frames) so it covers every peak without pops, then keyed on the upper arm. A rotation
about the forward axis keeps every point's forward coordinate → swing phase and amplitude unchanged. Test: 3 cm penetration (+5 mm
garment) → +1.00 cm clearance, abduction 5.4°, swing amplitude identical, pops 0. Limits: a capsule is round (no chest/back depth
difference); an arm hanging through the body's centre line is out of scope (sign undefined); the smoothing is not cyclic — run it on
the baked range of a loop, or check the seam with `anim_qa --seam duplicate`.

## Solve: rest-hierarchy FK vs evaluated pose (`--solve auto|fk|evaluated`)

`fk` turns world rotations into pose bases through the REST hierarchy (`L.fk_pose`, fast, exact for plain deform rigs). Control
rigs whose controls hang off **constrained** parents (Rigify FK controls under `MCH-*_parent` / `ORG-shoulder`) need `evaluated`: each
mapped bone gets `pose_bone.matrix` set on the depsgraph-evaluated pose, parents first, two passes (≈ 0.1 s/frame on a 700-bone
rig). `auto` picks `evaluated` when a mapped bone or an ancestor has constraints. Measured on a generated Rigify rig: DEF arm segment
error 28.8° (`fk`) → 0.000° (`evaluated`). Rigify IK/FK switches (`IK_FK` on `*_parent` bones) are set to FK (1.0) automatically
(`L.rigify_prepare`, reported as `rigify_switches`).

## Root and vertical motion

* `k` = target leg length / source leg length (hip joint → knee → ankle, both sides averaged). Used for all translation.
* Horizontal: `Δxy(f)` = source hips displacement from the first retargeted frame, `Y·k·Δxy` added to the target's rest position of the
  **translate bone** (`translate` in the profile: hips for Mixamo/UE/CMU, `root` for MPFB default, `torso` for Rigify FK).
* Vertical (`--vertical feet`, default): `Δz = k·(h(f) + lift(f) − h_rest)` with `h` = hips height above the lowest ankle, `lift` = lowest
  ankle height above its clip minimum, `h_rest` = hips-to-lowest-ankle height in the source's REST pose. The source origin height never
  matters; jumps are kept. `--vertical delta` uses plain hips Δz from the first frame instead.
* `--in-place` zeroes Δxy only.

## Chain mapping

`spine.N` / `neck.N` chains of different length map proportionally (`round(i·(n_src−1)/(n_tgt−1))`); world rotations do not accumulate along
a chain, so mapping 4 target bones to 1 source bone gives each the same world rotation (no over-rotation, but spine curvature is lost —
that is a limit of the source, not a bug). `follow_hips` bones (MPFB `pelvis.L/R`) copy the hips rotation.

## Limits (be honest in reports)

* Proportion differences change absolute reach: hands/feet agree *relative to the hips scaled by leg length*; if arms are longer than the
  source's, hands overshoot. For contact-critical hands (props, doors) add hand IK after retarget (not provided here).
* No finger-by-finger contact solving, no twist-bone redistribution, no scale/stretch channels, no facial retarget (see lip-sync hook).
* Frame numbers are copied 1:1; resample before retarget if fps differ (`import_mocap --fps 24` interpolates).
* Source rest pose that is not upright / feet-on-floor (e.g. lying) needs a corrective frame first.
* Spine/neck/head use identity `Q`: a source whose REFERENCE posture is hunched is copied hunched (use the right reference frame).

## Verifying a retarget (numbers)

```python
yaw = L.yaw_between(L.facing(src, sr), L.facing(tgt, tr)); ls, lt = L.leg_length(src, sr), L.leg_length(tgt, tr)
err = ((yaw @ (P_s(role) - hips_s)) / ls - (P_t(role) - hips_t) / lt).length      # per role, per frame
```
Check feet, hands, head, forearm and shin this way.
