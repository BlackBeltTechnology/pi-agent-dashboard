# Geometry Nodes from Python (5.x) — procedural assets & scatter

Verified on Blender 5.3 by `scripts/gn_scatter` and its tests.

## Build a tree
```python
g = bpy.data.node_groups.new("Scatter", "GeometryNodeTree")
g.interface.new_socket("Geometry", in_out="INPUT",  socket_type="NodeSocketGeometry")
g.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
s = g.interface.new_socket("Density", in_out="INPUT", socket_type="NodeSocketFloat"); s.default_value = 50
ident = s.identifier                                   # 'Socket_2' … needed to set the modifier input
nodes, links = g.nodes, g.links.new
```
Socket names confirmed on 5.3: `DistributePointsOnFaces` (Mesh, Selection, Distance Min, Density Max, Density, Density Factor, Seed →
Points, Normal, Rotation; `distribute_method` RANDOM|POISSON), `InstanceOnPoints` (Points, Selection, Instance, Pick Instance,
Instance Index, Rotation, Scale), `ObjectInfo` (Object, As Instance; `transform_space` ORIGINAL|RELATIVE), `CollectionInfo`
(Collection, Separate Children, Reset Children), `CurveToPoints` (`mode` COUNT|LENGTH; Curve, Count, Length → Points, Tangent, Normal,
Rotation), `FunctionNodeRandomValue` (`data_type`; Min, Max, ID, Seed — several same-named sockets, only the enabled one counts:
`gn_scatter.sock()`), `FunctionNodeRotateRotation` (`rotation_space`; Rotation, Rotate By), `FunctionNodeEulerToRotation`,
`RealizeInstances`, `JoinGeometry`, `InputNamedAttribute` (vertex-group mask → Selection).

## ⚠ Modifier inputs changed on 5.x
- `mod["Socket_2"] = value` raises `TypeError: id properties not supported for this type` on 5.3.
- Use `mod.properties.inputs["Socket_2"] = value` for float/int/bool/vector.
- Object / Collection / Material / Image sockets are an IDPropertyGroup `{'value','type'}`: assign `inputs[id]["value"] = obj`.
  **Assigning the object to `inputs[id]` directly corrupts the group and the next `view_layer.update()` hangs forever.**
- `gn_scatter.set_input()` handles both (and ≤ 4.x `mod[id]`).

## Scatter recipe (what `gn_scatter` builds)
Distribute (faces: Random density per m² or Poisson min distance; curve: Curve-to-Points LENGTH = constant spacing) →
Instance on Points (rotation = surface/curve frame × random yaw around its Z, scale = random in [min, max], Pick Instance + random
index for collections) → [Realize Instances] → [Join with the base mesh]. All random nodes take the same `Seed` input with distinct `ID`s.

## Reproducibility and cost
- Same inputs + same `Seed` ⇒ identical instance transforms (tested: md5 of rounded matrices equal; seed+1 differs).
- Keep instances (default) for render and viewport — memory ≈ one copy of the source. `--realize` only for audit/export/booleans.
- Poisson avoids overlaps (use for bolts, rocks, rivets); random density does not.
- Masks: `--vgroup name` reads a vertex group as float → Selection; paint/assign it before scattering.
- The source object stays visible in the scene: `hide_render = True` and move it off to the side (or put it in an excluded collection).

## Procedural assets beyond scatter
Same API pattern for parametric parts: expose dimensions as interface sockets (metres), build with Mesh Primitive/Transform/Boolean
nodes, set inputs through `mod.properties.inputs`. For one-off CAD-like parts the JSON spec + bmesh path (`build_part`) is simpler
and easier to audit; use GN when the *user must change* the parameters later or the count/placement is procedural.
