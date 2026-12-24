# AI model catalog

Sources: [AI Search](https://www.youtube.com/@theAIsearch), [WorldofAI](https://www.youtube.com/@intheworldofai) AI-news videos, 2026-04-05 → 2026-12-11, 307 videos.
Built by the maintainer's `youtube-model-catalog` skill (`~/Documents/.pi/skills/`, not in this repo): auto-captions → per-video LLM extraction → `build-catalog.py`.

1338 models · 520 open-weights · 497 local-runnable.

Caveats: auto-caption ASR → names may be misheard; specs = as claimed in the video, unverified; a model seen in several videos keeps its latest stated facts.

**Start here:** [picks.md](picks.md) — curated best-for-task / best-per-hardware shortlist.

## By function

| Category | Models | Open | Local |
|---|---|---|---|
| [LLMs (general chat / reasoning)](llm.md) | 378 | 127 | 107 |
| [Coding models & agents](coding.md) | 86 | 21 | 21 |
| [Multimodal / omni models](multimodal-omni.md) | 51 | 34 | 27 |
| [Image generation](image-gen.md) | 95 | 42 | 42 |
| [Image editing](image-edit.md) | 34 | 20 | 19 |
| [Video generation](video-gen.md) | 85 | 30 | 30 |
| [Video editing](video-edit.md) | 31 | 22 | 22 |
| [Music generation](music.md) | 19 | 12 | 12 |
| [Text-to-speech & voice cloning](tts-voice.md) | 26 | 17 | 17 |
| [Speech recognition](asr-speech.md) | 18 | 9 | 8 |
| [Realtime voice assistants](realtime-voice.md) | 36 | 4 | 4 |
| [3D generation](3d.md) | 73 | 51 | 50 |
| [World models & interactive worlds](world-model.md) | 61 | 39 | 37 |
| [Avatars & lip-sync](avatar-lipsync.md) | 11 | 5 | 5 |
| [Agents & AI tools](agent.md) | 151 | 28 | 37 |
| [Robotics](robotics.md) | 113 | 23 | 24 |
| [Science & medical](science-medical.md) | 40 | 16 | 15 |
| [Other](embedding-other.md) | 30 | 20 | 20 |

## By hardware

[Local-runnable models by VRAM tier](local-hardware.md)

## Data

`models.jsonl` — merged records, one model per line (`mentions[]` = video id, date, timestamp).

## Regenerate

```bash
Y=packages/video-transcription/.pi/skills/youtube-srt/scripts   # subtitle download, this repo
C=~/Documents/.pi/skills/youtube-model-catalog/scripts          # catalog tools
$Y/yt-srt.sh -s now-6months "https://www.youtube.com/@theAIsearch"   # fetch new transcripts
$Y/yt-srt.sh -s now-6months "https://www.youtube.com/@intheworldofai"   # fetch new transcripts
# run extraction subagents (see SKILL.md) → <out>/extract/*.jsonl
python3 $C/build-catalog.py ~/Documents/Media/youtube/theAIsearch/extract ~/Documents/Media/youtube/intheworldofai/extract docs/models --source "AI Search=https://www.youtube.com/@theAIsearch" --source "WorldofAI=https://www.youtube.com/@intheworldofai"
```
