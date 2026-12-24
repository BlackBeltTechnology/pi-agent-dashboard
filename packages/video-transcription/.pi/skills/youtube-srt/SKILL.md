---
name: youtube-srt
description: Download YouTube subtitles (SRT + timestamped TXT) for a channel, playlist or video via yt-dlp, no media download, no API key. Use on "download the srt of this video", "transcripts of channel X for the last N months", "get the captions of this playlist".
---

# YouTube SRT

Fetches captions for any channel, playlist or video, as SRT and as compact text for LLMs.

## Prerequisites

- `yt-dlp` on PATH (`pipx install yt-dlp`; if pipx complains about uv: `pipx install --backend pip yt-dlp`).
- No API keys — YouTube captions are free.

## Fetch subtitles

```bash
S=packages/video-transcription/.pi/skills/youtube-srt/scripts
$S/yt-srt.sh -s now-6months "https://www.youtube.com/@theAIsearch"      # channel, date window
$S/yt-srt.sh "https://www.youtube.com/watch?v=VIDEO_ID"                   # single video
$S/yt-srt.sh -o ~/somewhere -l "de.*,de" -n 50 "https://youtube.com/playlist?list=..."
```

| Flag | Meaning | Default |
|---|---|---|
| `-o DIR` | output dir | `~/Documents/Media/youtube/<@handle>` (or `misc`) |
| `-s SINCE` | lower upload-date bound (`YYYYMMDD`, `now-6months`, `today-30days`) — stops at first older video | none |
| `-l LANGS` | yt-dlp `--sub-langs` | `en.*,en` |
| `-n MAX` | max playlist items scanned | 200 |

Output per video: `<YYYYMMDD>_<id>_<title>.<lang>.srt` + `.txt` (`[mm:ss] line`, rolling
auto-caption duplicates removed, ~4× smaller — feed THIS to LLMs). `index.tsv` = id, date,
duration, url, title. Manual subs preferred, auto-captions fallback; when both `en-orig` and `en`
exist only `en-orig` is kept.

Idempotent: `.archive.txt` skips fetched IDs; IDs whose subtitles failed (HTTP 429) are removed
from the archive and the script prints `WARN: N video(s) without subtitles` → just rerun later.

## Pitfalls

- HTTP 429 from YouTube on bulk runs: built-in `--sleep-subtitles 2`; rerun to fill gaps.
- `--break-on-reject` makes yt-dlp exit non-zero on a date-bounded run — expected, ignored.
- Auto-captions mishear names ("clawed" = Claude, "Quen" = Qwen) — check names before relying on them.
