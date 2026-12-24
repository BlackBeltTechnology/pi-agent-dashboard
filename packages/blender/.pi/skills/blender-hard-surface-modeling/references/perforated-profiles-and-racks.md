# Perforated profiles, fasteners, connectors and the pallet-rack assembly

Read when: a part needs real holes/slots in a section (rack upright, perforated channel, vent plate edge), ISO bolts/nuts/washers, an L-shaped
pin, a welded hook-in connector, or a whole parametric pallet rack.

## 1. `perforate` — through-holes without booleans
Works on `profile`, rect/round `tube`, `prism` (needs a wall with a parallel opposite face, i.e. hollow or open sections) and `member`.
```json
{"id":"up","type":"profile","shape":"sigma","width":100,"height":75,"wall":2.5,"lip":18,"bend_radius":3,"span":[8,7400],
 "perforate":[{"face":"+u","shape":"rect","size":[12,26],"pitch":50,"start":130,"count":144},
              {"face":"-v","shape":"round","size":[14],"pitch":50,"start":130,"count":144,"columns":[-30,30],"segments":10}]}
```
- `face` = outward normal of the wall in the 2-D profile frame (`+u -u +v -v`, after `profile_rot_deg`); `edge` n-th outermost flat edge with that normal.
- `s` (column offsets, `columns`) runs along +v for ±u faces and along +u for ±v faces, so opposite faces line up and see-through works.
- `start`/`end` = first/last hole CENTRE from the span start/end; `count` or `z_list` instead of the end margin; `stagger` shifts odd columns by pitch/2.
- Shapes: `rect` (+`corner_radius`), `round` (`size:[d]`), `teardrop` (`[w,h]`, round head + narrow foot), `keyhole` (`[d, slot_w, total_h]`).
- Validation (ValueError): hole outside the flat part of the face (`margin`, default 1 mm), holes closer than `min_web` (0.5 mm), unknown face, solid prism (no opposite wall), face already the back of another perforated wall.
- How: the wall face and its opposite face are each ONE polygon-with-holes (polyfill), hole rims are joined by quads → manifold shell, genus +1 per hole, no self-intersection. `tessellate_polygon` returns garbage beyond ~60 holes in one polygon, so long faces are built as stacked slabs (cut levels between hole rows, every outline edge split at the same levels).
- Check: `H.perforation_plan(spec)` lists every hole (`centre_mm`, `normal`, `z_mm`); hole count = (χ₀ − χ)/2 of the mesh (χ₀ = 0 for closed tubes, 2 for open sections); `build_part` rows carry `holes`, `tris`.
- Perforated parts default to **no bevel** (a Bevel modifier would round every hole rim); add `"bevel": {...}` explicitly or `"smooth_angle": 35` for smooth round holes with sharp folds.
- Budget: a 7.4 m upright with 576 holes ≈ 39 k tris (rect 4-gon slots, 10-gon round holes). Use fewer `segments` for wide shots, instance the part.

## 2. Sheet-metal sections
`"shape": "sigma"` = lipped channel opening to +v (`open: "-v"` mirrors): `width`, `height`, `wall`, `lip` (return lip, centre-line length), `rib_width`/`rib_depth` (web stiffening groove), `bend_radius` (inside radius). `"shape": "omega"` = hat with outward flanges: `width`, `height`, `top_width`, `wall`. Area = wall × centre-line length for sharp bends (tested). Neither nests (`nested_specs` raises).

## 3. Fasteners (`_hsfast_lib`, spec types)
`hex_bolt` (`thread` M8/M10/M12, `length` under head), `hex_nut`, `washer`, `safety_pin` (L-shaped: `diameter leg arm bend_radius head_diameter head_thickness`), `anchor_bolt` (stud + sleeve + washer + nut, floor at z = 0), `bent_rod` (any polyline + `bend_radius`, optional `head`). Sizes: `ISO_FASTENERS` (ISO 4017 s,k; ISO 4032 s,m; ISO 7089 d1,d2,h) with sources in `ISO_FASTENER_SOURCES`; other sizes raise. Axis +Z, head underside z = 0. No thread relief / chamfer (add `bevel` for hero close-ups).

## 4. Connector + beams + pallet rack (`_hsrack_lib`, `pallet_rack`)
- `rack_params(**overrides)` — all dimensions in mm (defaults = typical 7.4 m, 1100 mm deep frame, 2700 mm bay, 4 levels). Beam levels must be multiples of the 50 mm slot pitch; the slot grid is `origin = -hook_slot_below_top mod pitch` so the top hook always sits `hook_slot_below_top` mm below the beam top in a real slot.
- `frame_parts` / `build_frame`: 2 sigma uprights (slot column on both flanges, 2 round-hole columns on the web), K-bracing members butt-welded to gussets that are bolted through the web holes (2 M10 per joint, head outside, washer + nut inside), base plates with 2 anchors each. Materials: 0 frame, 1 zinc, 2 base plate.
- `connector`: welded plate (`plate_ratio` × beam height, default 2.0, top 10 mm above the beam top → extends below the beam), `hooks` (default 3) at slot pitch (shank 0.3 mm above the slot bottom, tooth 0.8 mm behind the wall), pin hole + L-pin in the slot below the last hook. Plate stands 0.2 mm off the flange (no coplanar contact).
- `step_beam_spec` / `box_beam_spec`: hollow box (+ inward decking ledge). `beam_pair_parts` / `build_beam_pair`: front + back beam, 4 connectors, 4 pins, decking boards (top `clear_mm` below the beam top so pallets rest on the beams), Z = 0 at the beam top.
- `row_spacer_bm`, `support_bar_bm`, `column_guard_bm`; `place_rack_hall` = collection instances (frame ×(bays+1), beam pair ×(bays·levels)) — one mesh each, so a hall stays light.
- Verified gates: hooks seat (BVH overlap 0, 0 < gap ≤ 1 mm), pin/plate/bolts clear, bolt axes on web-hole centres (≤ 0.1 mm), every brace end has a gusset + 2 bolts, beam top on the 50 mm grid, audit clean, instances add no mesh data.
- + `assets/pallet_rack_photo_landmarks.json`: `proportion_check` of plate/beam, slot pitch/face, hole-column spacing/face, hole Ø/face against two Commons photos.
  Measured (0.8.0): plate/beam model 2.00 vs photo 2.68 (−25 %, user asked ~2×; gate 30 %), slot pitch/face +4.9 %, hole-column spacing/face +5.5 %, hole Ø/face −11.4 %.

## Pitfalls
- The photos show rect slots on the aisle face too; the model puts rect slots on the beam-facing flanges and round holes on the aisle web (bracing bolts). Add a `web` rect pattern if a hero view needs it.
- Columns closer to a flange than the return lips hide holes in a straight ray test; measure the web with a short ray (±5 mm around the web plane).
- A coplanar plate/flange contact makes BVH overlap tests flaky; keep ≥ 0.05 mm of air.
