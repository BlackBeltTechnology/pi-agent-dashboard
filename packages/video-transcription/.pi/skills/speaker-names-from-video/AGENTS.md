# DOX — packages/video-transcription/.pi/skills/speaker-names-from-video

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `SKILL.md` | NL-triggered skill for `pi-voiceid frames`: scan Meet/Teams video → ask before a cloud model reads `*.tiles.png` → `--names` → check three lines → offer `enroll` (ask first) → `label` on the ORIGINAL SRT, never `--relabel` on `*.video.srt`. Limits: Teams never highlights the recorder; room tiles left out. See change: add-speaker-names-from-video. |
