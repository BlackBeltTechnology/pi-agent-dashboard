# Physics headless: rigid bodies, baking, simulation zones

Read when: something must fall/collide/topple, or a simulation has to become keyframes for export or a deterministic render.

## Rigid bodies (verified on 5.3 headless)
- There is no data-API constructor: `bpy.ops.rigidbody.object_add(type='ACTIVE'|'PASSIVE')` with the object active (+selected) works without a UI and creates `scene.rigidbody_world` (collection `RigidBodyWorld`) on first use.
  `rigid_body_bake.add_rigid_body` wraps it (`_oa_lib.activate`).
- Props: `rb.mass, friction, restitution (bounce), collision_shape (BOX SPHERE CAPSULE CYLINDER CONE CONVEX_HULL MESH COMPOUND), collision_margin, linear_damping, angular_damping, kinematic, enabled`.
  World: `rw.substeps_per_frame` (default 10; `steps_per_second` no longer exists), `rw.solver_iterations`, `rw.time_scale`, `rw.point_cache.frame_start/end`, `scene.gravity`.
- There is **no initial-velocity property**. Give velocity with a kinematic key-framed run-up, then flip `rb.kinematic` off (key `kinematic` and `enabled`), or position objects so gravity does the job.
- Box resting error ≈ 0.06 mm with the default settings (verified: 1 m cube rests at z = 0.50006). Use BOX/CONVEX_HULL for moving objects, MESH only for passive scenery.
- Scale and rotation: apply scale (Ctrl-A equivalent: `obj.data.transform`) before simulation, keep real masses (crate 5–20 kg, pallet 25 kg, car 1500 kg) so contact feels right.
- Deterministic for identical input and substeps (verified: dz = 0 on repeat runs).

## Headless bake to keys
`bpy.ops.rigidbody.bake_to_keyframes` raises in a background session on 5.3 (`RuntimeError: anim.keyframe_insert_by_name.poll() failed, context is incorrect`, verified). Use `rigid_body_bake.bake_to_keys(objs, f0, f1)`:
1. `frame_set(f0)`; step **every** frame sequentially (the solver is stateful; jumping frames desynchronises the cache).
2. record `matrix_world` per frame; 3. remove the rigid body (`rigidbody.object_remove`); 4. write `location` + `rotation_euler` keys (continuity-preserving euler: `m.to_euler('XYZ', prev)`), LINEAR.
Parented objects: set the world matrix (`obj.matrix_world = M`) before keying — plain `.location` is parent-local. Run once; re-running keys on top of existing keys.
Quality gates: penetration ≤ 3 mm below the floor (`rigid_body_bake.penetration`, measured 5e-8), stacked crates rest at expected z, no object sleeping in mid-air, velocity spikes via `motion_qa` limited to impact frames.

## Cloth / soft body (not scripted here — rules of thumb)
Cloth needs a baked point cache before sampling; each unbaked pass re-simulates and diverges. `ptcache.bake` requires `temp_override(point_cache=…)`. FBX/glTF cannot carry cloth deformation; Alembic/USD can. Treat as unverified here.

## Geometry-nodes simulation zones (5.3, verified minimal case)
`nodes.new("GeometryNodeSimulationInput"/"GeometryNodeSimulationOutput")`, `sim_in.pair_with_output(sim_out)` → True; sockets: `Geometry` plus a trailing empty socket for new items; modifiers expose `modifier.bakes[]` and `bake_directory`.
**Sequential only**: evaluating frames 1, 5, 10 without baking advanced the state one *evaluation* at a time (z = 0.1, 0.2, 0.3 for +0.1/step) instead of per frame. So step frame by frame from the start frame or bake the zone before sampling; never `frame_set` to random frames. The bake operator (`object.simulation_nodes_cache_bake`) was not exercised here — unverified.
Use zones for procedural debris/dust/rope/growth where rigid bodies are overkill; keep them out of mechanisms that must be exact (use rigs).

## Choosing
| Need | Tool |
|---|---|
| exact mechanism | constraints/drivers/IK (rigs) |
| falling/bouncing/toppling props | rigid body → bake to keys |
| cloth/tarps/straps | cloth (bake cache first) |
| dust/debris/particles | particles or sim zones; bake |
| something that must loop | not physics — keys + Cycles modifier |
