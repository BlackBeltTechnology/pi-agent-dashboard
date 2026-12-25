# Character sheet (JSON) - schema for `make_human`

All keys optional except what you want to differ from default. Unknown keys are rejected; every problem is reported at once
(`SheetError`). Validation is pure Python (`_human_lib.validate_sheet`), so it works without MPFB.

| Key | Type / range | Meaning |
|---|---|---|
| `name` | str | object name of the body (`<name>.<asset>` for parts) |
| `gender` | 0..1 or `"male"`/`"female"` | 0 = female, 1 = male (macro is continuous) |
| `age_years` **or** `age` | 1..90 years **or** macro 0..1 | years map piecewise: macro 0 -> 1 y, 0.1875 -> 11 y, 0.5 -> 25 y, 1 -> 90 y (`_human_lib.age_years_to_macro`) |
| `muscle`, `weight`, `proportions` | 0..1 (0.5 average) | `proportions` 0.5 = ideal; lower = more child/cartoon proportions |
| `height_cm` **or** `height` | 100..250 cm **or** macro 0..1 | `height_cm` is **solved** (bisection, tol 1 mm, ~15 builds x 0.05 s). Unreachable values raise with the reachable range |
| `race` | `{asian, caucasian, african}` weights | normalised to sum 1; selects the face/skin base and the auto skin |
| `cupsize`, `firmness` | 0..1 | female chest macros |
| `rig` | `default default_no_toes game_engine game_engine_with_breast mixamo mixamo_unity cmu_mb openpose rigify.human rigify.human_toes` | which skeleton; weights imported |
| `skin` | `"auto"`/asset name, or `{name, type, <tune keys>}` | `type` ENHANCED_SSS (default, best look in Cycles/EEVEE), ENHANCED, MAKESKIN, GAMEENGINE (export), LAYERED. Extra keys are passed to `tune_skin` (`sss_strength`, `roughness`, ...) |
| `eyes` | `{model: high-poly|low-poly, color: bluegreen|brown|brownlight|deepblue|green|grey|ice|lightblue}` | textured eyes via alternative material |
| `eyebrows`, `eyelashes`, `teeth` | asset name or null | `eyebrow001..012`, `eyelashes01..04`, `teeth_base`, `teeth_shape01..05` |
| `hair` | asset name or null | `afro01 bob01 bob02 braid01 long01 ponytail01 short01..04` (card/proxy hair); use `hair_strands` for real strands |
| `clothes` | list of asset names | `fedora01`, `male_*suit*`, `female_*suit*`, `shoes01..06` ... (see `add_clothes --list`) |
| `ground` | bool (default true) | translate the rig so the lowest point of *all* meshes (shoes included) is z = 0 |

## Height semantics
`height_cm` is the **nude body** height (mesh without hair/shoes). The audit measures the same way (delete-masks off), so a
character in 3 cm heels is still "180 cm". Measured reachable range with other macros at default: female 1.24-2.29 m, male 1.37-2.43 m (height macro 0..1); it shifts with age/proportions.

## Auto skin
`young` (< 35 y), `middleage` (35-60), `old` (>= 60) + dominant race + sex -> e.g. `middleage_caucasian_male`; falls back to the
young variant, then to any installed skin. Installed here: 23 skins (young/middleage/old x african/asian/caucasian x male/female, toon01, specials).

## Result line
Result: `{name, rig, bones, skin, parts{...}, height_m, height_spec_m, ground_dz, solved{height_macro, nude_m}, blend, preview{...}, seconds}`.
The rig object stores `hc_sheet` (the normalised sheet JSON) and `hc_height_cm_spec`, which `human_audit` reads back.

## Variation recipes
- Crowd: loop seeds -> pick gender/age/race/muscle/weight with `random.Random(seed)`; keep `height_cm` from a normal(176 cm male / 163 cm female, sd 7 cm) clipped to 150-200.
- Worker: `male_worksuit01` + `shoes02`; elder: `age_years` 70 + skin `old_*`; child: `age_years` 8 (check `proportions` 0.4-0.5).
