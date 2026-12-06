# media.ts — index

`kb embed --media` core. `embedMedia` (mediaRoots check, dir scan), `embedMediaFiles` (unchanged-file skip by size+mtime fingerprint, validated modalities only, per-file atomic replace, content-free logs). `parseSrt`, `segmentAudio` (SRT cue windows 30 s, clamp [20,40]; fixed 30 s fallback), `segmentVideo` (16 s @ 2 fps), PDF pages @150 DPI. `MediaProbe` seam (ffprobe / PDF `/Count`); ffprobe absent → `MediaToolMissingError` + doctor hint. See change: add-omni-embedding-retrieval.
