# Framing QA (`framing_check`)

Per frame (honours markers: omit `--camera` to test whichever camera is active), for a set of subject objects (world-space evaluated vertices,
children included; armatures use bone ends; a collection-instance empty - nested instances included, owned by the
top-level empty - contributes its evaluated instance vertices instead of its origin):
| Metric | Meaning | Typical threshold |
|---|---|---|
| `margins.left/right/bottom/top` | gap from projected subject extents to each frame edge, fraction of frame; < 0 = cropped | `--min-margin 0.03` hero, 0.0 allows touching |
| `fully_in_frame`, `in_front` | no vertex outside frame / none behind the camera or inside near clip | must be true for hero shots |
| `height_coverage`, `area_coverage` | visible projected height / area as fraction of frame | `--coverage 0.3,0.9` |
| `thirds_error` | distance of subject centre to nearest power point | < 0.08 "on a third" |
| `headroom` | top margin | 0.05-0.15 for people |
| `occluded_fraction` | MAX over subjects of the share of subject-visible surface samples (2500 split per subject, >= 600 each, area-stratified, deterministic, in frame) hidden from the camera by other geometry; `occlusion_samples` = visible samples in total | `--max-occluded 0.34` (fully visible <= 0.02; half hidden ~0.5) |
| `occlusion_per_subject` | `{subject: {occluded_fraction, samples, by_subjects}}`; subject = each listed object without a listed ancestor, + children. `by_subjects` = share hidden by ANOTHER subject (counts as occlusion unless `--allow-mutual-occlusion`) | `--max-occluded-per Crate=0.5,Robot=0.1` overrides the global limit per subject |
| `clearance_m`, `camera_inside` | camera distance to nearest scene mesh surface (BVH of evaluated meshes + `depsgraph.object_instances`, so collection-instance / GN instances count); 0 + `camera_inside` when the camera is inside a closed mesh | `--clearance 0.3` (metres) |
Output `ok`, `frames_failing`, `worst` (frame with smallest margin) and `per_frame` issues. `--strict` exits 3 when not ok.

Notes: occlusion samples points on the evaluated subject surface (not bbox corners, which often lie inside racks/walls); a sample hidden by the subject itself (back faces, concavities) is not counted, only samples blocked by *other* meshes are. Hidden objects are ignored per `visible_get`.
Clearance catches cameras clipping into walls/props along the path and (normal-sign test, closed meshes) a camera *inside* a mesh (`camera_inside`, verdict issue). Single-sided planes: inside is not detectable, clearance still is.
Why per subject: a pooled figure lets a big subject hide a small one unnoticed (one subject's samples dominate; the
other subject was treated as "self"). Gate on the max; allow mutual hiding only when the shot is meant to stack them.
`frame_objects` uses the same machinery (same per-subject gate, `avoid.occlusion_per_subject`) to search a clear pose (`avoid` report: `satisfied`, `rejected` reason counts `inside_geometry|too_close|occluded|no_fit`, examples). `framing_check` coordinates equal `world_to_camera_view` (verified to 1e-4 for AUTO/
HORIZONTAL/VERTICAL fits, portrait/landscape and lens shift).
