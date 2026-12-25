# Spec Delta

## MODIFIED Requirements

### Requirement: Declarative redaction spec
The skill SHALL provide a redaction script invoked as `<in> <out> --spec <json>`. The spec SHALL accept:
- `trim {from, to}` in seconds, `speed` (> 0) and `fps`, for cutting a clip in the same pass;
- `crop {top, bottom, left, right}` in pixels;
- `delogo[] {x, y, w, h, from, to}` with times in seconds;
- `blur_when[] {x, y, w, h, detect {x, y, w, h, rgb[3], tol, min_ratio}, pad_s}`.

All box coordinates (`delogo`, `blur_when` target and detect boxes) SHALL be in source-frame pixels, before crop and scale, on the untrimmed source timeline; the script shifts every time window by `trim.from`. The filter order SHALL be: trim → delogo → blur → crop → speed → fps → encode. The script SHALL depend only on Node.js, the `tsx` runner that `npx` provides, and ffmpeg/ffprobe. It SHALL NOT need Python or any npm dependency of the skill package.

Every numeric field SHALL be finite and non-negative. In addition:
- `rgb` SHALL be three integers from 0 to 255;
- `min_ratio` SHALL be in (0, 1];
- `tol` SHALL be in [0, 255];
- every `from` SHALL be less than its `to`;
- every box SHALL lie inside the source frame. A spec violating this SHALL be rejected with a non-zero exit that names the field, and no output SHALL be written.

#### Scenario: Ratio out of range rejected
- **WHEN** a `blur_when` entry has `min_ratio` 1.5
- **THEN** the script exits non-zero naming `blur_when[0].detect.min_ratio`

#### Scenario: Out-of-frame box rejected
- **WHEN** a `delogo` box extends past the frame width
- **THEN** the script exits non-zero naming `delogo[0]` and writes no output

#### Scenario: Boxes are source-frame coordinates
- **WHEN** a spec crops the top 100 px and delogos a box at y = 50
- **THEN** the delogo is applied before the crop, the box region is removed, and validation measures the box against the uncropped frame

#### Scenario: Crop applied
- **WHEN** a 1920×1080 input is processed with `crop {top: 100, bottom: 80}`
- **THEN** the output is 1920×900

#### Scenario: Host without Python
- **WHEN** the script runs from an installed package with no `python3` on `PATH`
- **THEN** it redacts the clip and exits 0

### Requirement: Redaction never fails silently
When a `blur_when` entry resolves to no active window, the script SHALL print a warning naming the entry. With `--strict`, it SHALL exit non-zero instead. The output SHALL be written to a temporary path and renamed on success; on failure, no file SHALL remain at the output path.

#### Scenario: Never-active detector
- **WHEN** a detect colour never appears in the video and `--strict` is set
- **THEN** the script exits non-zero naming the entry and no output file exists

#### Scenario: ffmpeg failure leaves no partial output
- **WHEN** ffmpeg fails mid-encode
- **THEN** no file exists at the output path

#### Scenario: Interrupted encode leaves no partial output
- **WHEN** the script is interrupted while ffmpeg is encoding
- **THEN** ffmpeg has exited, the script exits non-zero, and neither the output file nor the temporary file remains

#### Scenario: Long clip is sampled completely
- **WHEN** the detection pass of a clip produces more than 1 MB of raw frames
- **THEN** every sample is evaluated and a detector active only near the end still produces a blur window
