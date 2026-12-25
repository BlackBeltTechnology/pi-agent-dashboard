# Normals & shading on 5.x (no auto smooth)

- `Mesh.use_auto_smooth` **no longer exists** (removed 4.1). "Auto smooth" = *Shade Auto Smooth/Smooth by Angle*: faces smooth
  + `sharp_edge` attribute on edges above the angle. `_hs_lib.smooth_by_angle(mesh, 30)` does exactly that with bmesh
  (no operator, no context).
- Custom (split) normals come from the **Weighted Normal** modifier (`mode='FACE_AREA'`, `weight=50`, `keep_sharp=True`).
  Applying it stores custom normals on the mesh → `mesh.has_custom_normals == True`, which is what the audit reports.
- Order for a baked result: bevel → apply → `smooth_by_angle` → Weighted Normal → apply (`bevel_and_shade`). Doing smooth-by-angle
  before the bevel leaves the new bevel edges flagged wrongly; doing it after the Weighted Normal wipes the custom normals.
- 30° is the default sharp angle; 40–45° for heavily bevelled parts with 1-segment chamfers (45° steps must stay sharp: use 30°),
  lower only if round parts show faceting.
- Flat shading is correct for low-bevel, low-poly assets; for everything photoreal use bevel + Weighted Normal.
- Export: glTF/FBX carry custom normals; triangulate on export, and re-run `mesh_audit --evaluated` after.
- Negative object scale flips normals on export → audit reports it. Apply scale (`obj.data.transform(obj.matrix_basis)` +
  `obj.scale=(1,1,1)` or `bpy.ops.object.transform_apply` under `temp_override`).
- Shading artefacts checklist: dark gradients on flat faces → missing Weighted Normal; creases on cylinders → angle too low;
  black faces → flipped (negative `signed_volume_m3` / `flipped_edges`); shading changes after Decimate → re-run `finish_shading`.
