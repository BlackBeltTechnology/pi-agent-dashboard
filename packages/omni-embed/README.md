# @blackbelt-technology/pi-dashboard-omni-embed

Local **omni-modal embedding sidecar** for the pi dashboard knowledge base. A small Python service (managed by
[uv](https://docs.astral.sh/uv/)) that turns text, images, PDF pages, audio and video into vectors in one
space using [Ovis-Omni-Embedding-3B](https://huggingface.co/ATH-MaaS/Ovis-Omni-Embedding-3B)
(Qwen2.5-Omni Thinker only — no Talker / token2wav). Nothing leaves your machine.

The sidecar only does inference. It never writes vectors; the kb package owns all storage.

## Install

```sh
# uv is required (the shim prints the install step if it is missing)
curl -LsSf https://astral.sh/uv/install.sh | sh
pi-omni-embed doctor        # uv, ffmpeg, weights, validation
pi-omni-embed pull          # ~11 GB into ~/.pi/omni-embed/hf — the ONLY command that downloads
```

`ffmpeg`/`ffprobe` are needed for audio and video (not for text or images).

## Commands

| Command | What it does |
|---|---|
| `serve` | Start the loopback service; prints one JSON line `{"event":"listening","port":…}`. |
| `pull` | Download the weights. Embedding never downloads. |
| `validate --suite <file>` | Per-modality gate: template conformance, benchmark within ±3 points, smoke ≥90%. |
| `doctor` | Check uv, ffmpeg, weights and validation. |
| `eval build-srt <dir>` | Build a private text→audio golden set from SRT files. Refuses to write inside a git checkout. |

`serve --backend fake` runs a deterministic hash-vector backend (no weights, no torch) for tests.

## Security model

- Binds `127.0.0.1` only; bearer token on every request; token + port in `<state-dir>/sidecar.json` (mode 0600).
- File items are served only under allowlisted roots (`--root`, repeatable; real paths, no symlink or `..` escape).
- Per-item caps: file 1 GiB, audio 600 s, video 300 s, text 128 000 chars (windowed audio/video are capped by the window).
- A modality is usable only after `validate` marked it validated for the loaded model.
- Logs carry counts and timings only — never paths or content.

## Tiers

- **Quick tier** (`requirements-core.txt`, vitest wrapper `src/__tests__/pytest-quick-tier.test.ts` in the CI unit shards): no torch, no weights. `pytest packages/omni-embed/tests`.
- **Deep tier** (`requirements-deep.txt` / `uv run --extra deep`): torch 2.11 + transformers 5.3. Used by `serve`, `pull`, `validate` against the real model. Never installed in CI.

`validate` needs a suite file you provide (public benchmark tasks are not bundled):

```json
{ "image": {
    "benchmark": { "queries": ["…"], "candidates": [{"modality":"image","path":"/abs/a.png"}], "gold": [0], "reported": 77.55 },
    "pairs": [ { "a": "caption", "b": {"modality":"image","path":"/abs/a.png"}, "c": {"modality":"image","path":"/abs/b.png"} } ] } }
```

## Manual-only

Real-model behaviour (peak RSS, benchmark reproduction, real embeddings, throughput) is checked by hand on an
Apple-silicon host; results are recorded in `docs/research/ovis-omni-embedding-kb-eval.md`.
