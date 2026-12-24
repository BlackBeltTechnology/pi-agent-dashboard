# Face keys and expressions

## What ships with MPFB (no extra download)
34 face-unit targets under `<mpfb>/data/targets/expression/units/<african|asian|caucasian>/` (`mouth-open`, `eye-left-closure`, `eyebrows-left-down`,
`mouth-corner-puller`, `nose-left-elevation`, ...). `face_keys.build_arkit_keys` converts them into **27 ARKit-named shape keys** on the basemesh:
`browDown/OuterUp Left|Right, browInnerUp, eyeBlink/Squint/Wide Left|Right, jawOpen, mouthClose, mouthFunnel, mouthPucker, mouthSmile/Frown/UpperUp/LowerDown/Stretch Left|Right, noseSneer Left|Right`.
- Left/right mouth keys are made by masking the symmetric unit with a soft x-mask (8 mm blend over the midline); eye/brow/nose units are already sided.
- Names are ARKit on purpose: MPFB's `FaceService.interpolate_targets` only copies keys with ARKit/viseme names to eyebrows, lashes and hair, so they move with the face.
- It is an **approximation** of ARKit-52. Missing: `cheekPuff cheekSquint* eyeLook* jawLeft/Right/Forward mouthRoll* mouthShrug* mouthDimple* mouthPress* mouthLeft/Right tongueOut`.
- Measured: `jawOpen` 41 mm, `mouthSmile*` 13 mm, `eyeBlink*` 16 mm max vertex displacement. Gate: `jawOpen >= 30 mm`, blink >= 8 mm.

## Native ARKit-52 + visemes (optional packs)
`face_keys --native-arkit` uses `FaceService.load_targets(load_arkit_faceunits=True, load_meta_visemes=True)` when the **faceunits01** (and
visemes) asset packs are installed (MPFB panel -> Assets; needs MPFB "online access" in preferences).
Without the pack the call raises a `FileNotFoundError` with this hint - fall back to the built-in set.

## Expressions
`EXPRESSIONS` (ARKit vocabulary): `neutral smile surprise anger sad blink talk_open`; `VISEMES` (approximate): `sil MBP AH OO EE FV` (prefixed `v_` in timelines).
```json
blender_craft {"skill": "blender-human-character", "script": "face_keys", "backend": "native",
  "args": ["--blend", "blender-out/alex.blend", "--expression", "surprise", "--out", "face.blend"]}
```
Other uses: `--timeline "1:neutral,12:surprise,24:smile"` keys every ARKit key (body + children); `--arkit '{"jawOpen":0.7,"browInnerUp":0.4}'` sets weights.
Timelines write F-curves on the shape-key datablocks (`key_blocks["jawOpen"].value`).
Do not key more than ~0.8 on stacked keys (surprise = brows + wide eyes + jaw) - they add linearly.

## Lip-sync hook
Map phonemes -> viseme dicts and call `key_timeline` at the phoneme times (24 fps: one key per 2-3 frames), hold `MBP` closed 2 frames, add `blink` every 3-5 s
(3 frames close, 3 open), small random brow/head motion. For accurate Meta/Microsoft visemes use the native pack (`viseme_aa`, `viseme_PP`, ...). The `default`
rig also has jaw/lip bones (`jaw`, `oris01..07`) for bone-driven speech; the 3rd-party Lip Sync add-on slot map is `FaceService.VISEMES02_TO_LIPSYNC`.

## Checks
- `unit_displacement(body, key)` > threshold (above); symmetric halves: left-smile key moves x > 0 vertices >= 5x more than x < 0.
- Eyebrows/lashes/hair carry the keys: `any(k.name in ARKIT_MAP for k in o.data.shape_keys.key_blocks)`.
- Render the `head` preview for 3-4 expressions side by side - subtle keys (blink 0.2) are easy to miss in numbers only.
