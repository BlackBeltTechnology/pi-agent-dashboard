# Ideogram 4.6 local imagegen — Research Dossier

Research + feasibility spike + plan. Plan only — no OpenSpec change, no implementation.
Date 2026-12-11. Sources fetched 2026-12-11.

> Status: **research + feasibility spike DONE. Plan only.**
> Goal: run Ideogram 4.6 locally as pluggable image backend next to nano-banana (Gemini / pi-OpenRouter).
> Host: Apple M-series arm64, 48 GB unified, macOS, torch 2.15 MPS, python 3.12 via uv.
> Facts verified unless tagged *unverified* or *inference*.
> Prior dossiers: [ideogram-4.5-video-production.md](ideogram-4.5-video-production.md) (hosted API),
> [ming-image-design-skill.md](ming-image-design-skill.md) (local model, same pluggable-backend conclusion),
> [flux-3-video-production.md](flux-3-video-production.md).

---

## 1. Sources

| Kind | Location |
|---|---|
| Code + docs | `github.com/ideogram-oss/ideogram4.6` — README, `docs/inference.md`, `prompting.md`, `pipeline.md`, `safety.md`, `development.md`, `model_architecture.md` |
| Model page | `https://ideogram.ai/models/4.6-dev` |
| Weights (dev bf16) | `huggingface.co/ideogram-ai/Ideogram-4.6-dev` — 38 GB, diffusers layout, **gated** |
| Weights (fp8) | `huggingface.co/ideogram-ai/Ideogram-4.6-dev-fp8` — 21 GB |
| Weights (nf4) | `huggingface.co/ideogram-ai/Ideogram-4.6-dev-nf4` — 14 GB |
| pi docs | `docs/custom-provider.md` (type `image`, api `media-images`, `images:{generateImages}`), `docs/models.md` "Use image models", `docs/codemode.md` "Generate images" |
| Leaderboard | Rapidata multi-step-edit (self-reported, 2026-12-09) |

---

## 2. Model facts

- Ideogram 4.6 dev = open-weight edit + T2I model.
- Arch: 9.3B single-stream DiT, 34 layers.
- Text encoder: `Qwen3-VL-8B-Instruct`, hidden states taken from 13 layers.
- Objective: flow matching.
- Sampling: 12 steps, **no CFG** (1 forward pass per step).
- Preset: `V4_6_TURBO_12` (mu 1.25, std 2.25, alpha 0.25).
- Rapidata multi-step-edit: #1 (self-reported). Scores 1818 (Ideogram 4.6) vs 1517 (Nano Banana 3 High Thinking) *inference: score→model mapping from brief order*.

### 2.1 Licence

| Part | Licence |
|---|---|
| Weights | Ideogram 4.6 Non-Commercial |
| Commercial use | OK for companies < US$1M annual revenue |
| Code | Apache-2.0 |
| Access | Weights **gated** on HF: accept gate + `hf auth login` or `HF_TOKEN` |

### 2.2 Weight zoo

| Variant | Size | Hardware | Diffusers |
|---|---|---|---|
| bf16 (`Ideogram-4.6-dev`) | 38 GB | all HW | yes |
| fp8 (`-fp8`) | 21 GB | all HW | no |
| nf4 (`-nf4`) | 14 GB | CUDA / ROCm only | no |

- Download sizes include text encoder, VAE, and 2.9 GB magic-prompt LoRA.

### 2.3 CLI features

| Feature | Flag / env | Notes |
|---|---|---|
| T2I size | `--width`, `--height` | multiples of 16; each side ≥ 256; total ≤ 4096×4096; aspect ≤ 6:1 |
| Edit refs | `--reference-image` (repeatable) | refer by position: "image 1" |
| Edit output size | default = first ref size | refs auto-resized to multiple of 32; area ≤ 4096²; ≤ 20480 ref tokens total; each side 256–8192; aspect ≤ 6:1 |
| Seed | `--seed` (default 0) | same seed + inputs = same image |
| Snapback | `--snapback` / `--no-snapback` (default on) | restores unchanged pixels from first ref exactly when output size == first ref size |
| Weights | `--weights-repo` | HF id or local dir; quant auto-detected |
| Device | `--device` | auto: cuda > mps > cpu |
| Preset | `--sampler-preset` | |
| Caption QA | `--warn-on-caption-issues` | |
| Magic prompt | `--magic-prompt-model`, `--magic-prompt-url`, `--no-magic-prompt` | see §2.4 |
| Hive screen | `--hive-text-key` / `HIVE_TEXT_MODERATION_KEY`, `--hive-visual-key` / `HIVE_VISUAL_MODERATION_KEY` | see §2.5 |

### 2.4 Magic prompt

- Rewrites plain prompt → structured JSON caption.
- `--magic-prompt-model qwen3-vl-lora` (default). Local, no API key.
  - Runs on pipeline's own text encoder → saves memory, **slow**.
  - Or vLLM server via `--magic-prompt-url` → fast. Preferred when available.
- `claude-opus-v1` via OpenRouter. Needs `MAGIC_PROMPT_API_KEY`. **Sends prompt + refs to third party.**
- `--no-magic-prompt` sends prompt as written.

### 2.5 Safety

- Optional Hive screening.
- No keys → warnings printed, screening disabled.
- Keys set → sends prompt + refs + output to Hive.

### 2.6 Python / diffusers API

- Diffusers class: `Ideogram46Pipeline`.
  - Needs diffusers from `main`, `transformers>=5.18`, `accelerate`, `opencv-python`.
  - Edit call: `reference_images=[[img]]` per prompt.
  - Memory: `enable_model_cpu_offload`.
- Native API: `Ideogram4_6Pipeline.from_pretrained(config=Ideogram4_6PipelineConfig())`.

### 2.7 Not in open weights

- Negative prompt.
- Style presets.
- CFG.
- Mask inpainting.
- Hosted-API extra edit processing (README: hosted API behaves differently).

---

## 3. Feasibility spike

### 3.1 Platform probe

| Check | Result |
|---|---|
| torch MPS bf16 / fp16 / float8_e4m3fn | place + upcast matmul OK |
| SDPA on MPS | OK |
| `torch.mps.recommended_max_memory` | 37.4 GB |
| bf16 38 GB on Mac | **does not fit** |
| fp8 21 GB on Mac | fits |
| nf4 on Mac | unavailable (CUDA / ROCm only) |

### 3.2 Auth + download

- HF auth OK (user `robsonEXD`), gate accepted.
- fp8 ~20 GB download: ~35 min (5 → 15 MB/s, ramps).
- Dest: `/tmp/ido-spike/weights-fp8` (not committed).

### 3.3 Run 1 — T2I, FAILED

- Cmd: 1024×1024, `--no-magic-prompt`.
- Prompt: "a ginger cat wearing a tiny wizard hat reading a spellbook, sign says OPEN".
- Error: `TypeError: Cannot convert a MPS Tensor to float64` at `src/ideogram4/scheduler.py` `LogitNormalSchedule.__call__`.
- Fix: compute on CPU, move back. Patch: [ideogram-4.6-local-imagegen/scheduler-mps.patch](ideogram-4.6-local-imagegen/scheduler-mps.patch) (3 lines).
- Gotcha: `pip install .` copies into site-packages → patch ignored. Must `pip install -e .`.

### 3.4 Run 2 — T2I after patch, OK

| Metric | Value |
|---|---|
| Wall total | 191 s |
| Model load | ~118 s |
| Generation (12 steps + decode) | ~70 s |
| Peak memory footprint | 39.6 GB |
| Max RSS | ~34–37 GB class |

- Output: [ideogram-4.6-local-imagegen/spike-t2i.jpg](ideogram-4.6-local-imagegen/spike-t2i.jpg).
- Coherent. "OPEN" sign text correct.
- Quirk: draws fake transparency checkerboard background. No native RGBA. Prompt must say "plain" / "solid background".

### 3.5 Run 3 — Edit, FAILED then OK

- Cmd: `--reference-image t2i.png`, prompt "make the wizard hat bright red, keep everything else the same". Default local magic prompt.
- Error 1: `ImportError: Qwen3VLVideoProcessor requires the Torchvision library`.
- Fix: `uv pip install torchvision`. **Missing declared dependency upstream.**
- Result: OK.

| Metric | Value |
|---|---|
| Wall total | 418 s |
| Model load | ~118 s |
| Local magic prompt + edit | ~300 s |
| Peak footprint | 39.8 GB |

- Output: [ideogram-4.6-local-imagegen/spike-edit.jpg](ideogram-4.6-local-imagegen/spike-edit.jpg).
- Hat recolored. Rest identical. Snapback works.

### 3.6 Gate and verdict

| Gate | Target | Measured | Result |
|---|---|---|---|
| Warm image | < 2 min | ~70 s | PASS |
| Cold call | < 2 min | ~190 s | FAIL |

- Consequences:
  - Resident sidecar **mandatory**.
  - Local magic prompt too slow on Mac for batches → **default OFF on Mac**.
  - Alternatives: vLLM server, agent-written JSON caption, hosted.
  - 40 GB peak leaves no room for a second resident model.
- Hive keys not configured → warnings only.
- Verdict:
  - Mac fp8 **viable** for single-image / interactive use.
  - Storyboard batches queue serially (concurrency 1).
  - CUDA / ROCm / Windows **NOT tested**. *inference:* nf4 / fp8 fit 24 GB GPU per README.

---

## 4. Current nano-banana surface (repo audit)

### 4.1 Core

| Symbol / file | Role |
|---|---|
| `packages/nano-banana/src/nano-banana.ts` `generateImage(opts)` | single generation |
| same file `batchGenerate(opts)` | default concurrency 3; skip-existing unless `force` |
| `type Backend = "gemini" \| "pi"`, `isBackend` | backend selector |
| `NANO_BANANA_PKG = "@the-focus-ai/nano-banana@1.0.10"` | pinned, spawned via `npx` (win32: `npx-cli.js` under `process.execPath`, no `cmd.exe`) |
| `buildArgs` | `--prompt`, `--file`, `--output`, `--model`, `--flash` |
| `src/env.ts` `resolveGeminiKey`, `parseEnvFile` | key from env / `.env` / `--api-key` |
| `src/pi-backend.ts` `acquirePiRuntime`, `generateWithPi` | pi `ModelRuntime.generateImages` (pi ≥ 1.0.0) |
| pi backend models | provider `openrouter`; default `google/gemini-2.5-flash-image`; flash `google/gemini-3.1-flash-lite-image`; timeout 180000 |
| `src/bin/nano-banana.ts` | bin `pi-nano-banana "<prompt>" [--file] [--output] [--model] [--flash] [--api-key] [--backend gemini\|pi]`; env `NANO_BANANA_BACKEND` |
| `package.json` `pi.tools` | probes `GEMINI_API_KEY` |
| `.pi/skills/nano-banana-imagegen` | skill |

### 4.2 Consumers

| Consumer | How | Ideogram impact |
|---|---|---|
| `packages/video-production/src/storyboard.ts` | in-process `batchGenerate` from `@blackbelt-technology/pi-dashboard-nano-banana/nano-banana.js`; `src/env.ts` reuses `env.js` | needs 16:9 size; concurrency 1 local |
| `packages/craft-apps/src/region-replace.ts` | spawns `pi-nano-banana` via `resolveNanoBananaLauncher` (bin from pkg.json); reads `NANO_BANANA_BACKEND` (~L597) | edit + snapback fit |
| `packages/craft-apps/src/doc-prepare.ts` | spawns bin (`which pi-nano-banana` else node launcher) for mermaid; frontmatter `nano_banana.enabled`; cache `.mermaid-cache/<md5(style+prompt+source)>.png`; mmdc fallback | cache key gets provider component **only for non-gemini** |
| `packages/document-converter` | `schema.ts` `NanoBananaConfig{enabled,style}`, `schema.json`, `index.ts`, `engine/nano-banana-styles.yaml` (per-style `model`), `engine/VENDOR.md` | public key `nano_banana` stays as alias |
| `packages/anti-slop` skills `anti-slop-image-direction`, `anti-slop-brandkit` + README | hardcode `tsx .../nano-banana.ts` | move to provider-neutral entry |
| craft-apps skills | `photocraft`, `craft-studio`, `craft-brand-kit`, `craft-doc-publish`, `craft-photo-pipeline`; craft-apps `package.json` dep; `README(.agent).md` | update refs |
| `packages/shared/src/recommended-extensions.ts` (~L593) | lists `@blackbelt-technology/pi-dashboard-nano-banana` | keep or add new pkg |
| `packages/electron/scripts/bundle-server.mjs` (~L161) | list `"nano-banana"` for craft-web-plugin `provisionWeb` | new pkg must be added; `bundled-plugins-complete.test.ts` enforces |
| `packages/docs-site/src/features/extras-plugins.ts` | docs listing | update |
| `packages/server/src/vault/vault-import.ts` | mirrors `parseEnvFile` | keep in sync |
| Docs | craft-apps `(.agent).md`, `features.md`, `credential-vault.md`, `models/image-gen*.md`, `electron-session*.md`, `faq.md` (serial test projects incl. nano-banana) | update |
| Specs | `openspec/specs/nano-banana-image-generation-client`, `nano-banana-cli-entrypoint`, `nano-banana-pi-backend` | read-only here; change via OpenSpec |

- pi runtime already supports custom image providers → natural plugin seam (`docs/custom-provider.md`).

---

## 5. Proposed architecture

Decisions taken with user 2026-12-11.

```mermaid
flowchart LR
  subgraph Callers
    SB[video-production storyboard]
    RR[craft-apps region-replace]
    DP[craft-apps doc-prepare mermaid]
    CM[codemode / ctx.modelRegistry.generateImages]
  end

  F[pi-imagegen facade<br/>generateImage / batchGenerate]
  R[provider registry<br/>capability flags]

  SB --> F
  RR --> F
  DP --> F
  CM --> F
  F --> R

  R --> G[gemini<br/>npx nano-banana]
  R --> P[pi runtime<br/>OpenRouter]
  R --> I[ideogram-local]

  I -- HTTP 127.0.0.1 + token --> S[sidecar<br/>Python uv venv<br/>model resident]
  S --> W[(HF weights<br/>fp8 / bf16 / nf4)]
```

### 5.1 Decisions

| # | Decision | Detail |
|---|---|---|
| 1 | Packaging | NEW `packages/imagegen`: facade `generateImage` / `batchGenerate`, provider registry, `pi-imagegen` CLI, `imagegen` skill. `nano-banana` becomes thin shim: gemini + pi become providers. `pi-nano-banana` bin and `nano_banana` frontmatter keep working. Calls naming nano banana ALWAYS get Gemini. |
| 2 | Default provider | STAY GEMINI. Ideogram opt-in. Preference: `IMAGEGEN_PROVIDER` env → settings → `auto`. `auto` = healthy local Ideogram if configured, else Gemini. `auto` selectable, not default. |
| 3 | v1 targets | macOS Apple Silicon (MPS, fp8); Linux NVIDIA CUDA; Windows NVIDIA CUDA; Linux AMD ROCm. Remote GPU box NOT v1. HTTP sidecar keeps door open. |
| 4 | pi registration | provider type `image`, api `media-images`, `images.generateImages`. Codemode + `ctx.modelRegistry.generateImages` get it free. |
| 5 | Sidecar | FastAPI in uv-managed venv. Bind `127.0.0.1` + token. Lazy start. Idle unload. Serialized queue. Endpoints `/health`, `/generate`, `/models`. Per-OS torch build. Refuse unsupported HW (CPU impractical). Weights resumable into HF cache. `HF_TOKEN` from credential vault. Consent step for gate + licence. |
| 6 | Capabilities | flags `{edit, multiRef, seed, sizeControl, concurrency, local, paid}`. Unsupported option → explicit capability error. NEVER silent fallback to paid provider. |
| 7 | Rollback | No migration. Gemini path untouched. Cache key gains provider component only for non-gemini. Rollback = `provider=gemini`. |

### 5.2 Flag mapping

| nano-banana | imagegen / Ideogram |
|---|---|
| `--file` | `--reference-image` |
| aspect ratio | `--width` / `--height`, multiples of 16 |
| `--flash` | fp8 weights |
| `--model` | `--weights-repo` |
| new | `--ref` (repeatable), `--seed`, `--no-snapback`, `--no-magic-prompt`, `--magic-prompt-url` |

### 5.3 Other items

- Scheduler patch: upstream PR **or** vendored copy. Decide (§7 step 5).
- Declare `torchvision` in sidecar deps (upstream omits).
- `Ideogram4_6Pipeline` used via sidecar only.

---

## 6. Risks

| Risk | Note |
|---|---|
| Gated weights + non-commercial licence | consent step; company revenue gate |
| Mac cold start ~190 s, 40 GB peak | no concurrent model on Mac |
| Local magic prompt slow | default OFF on Mac |
| Quality / text parity vs Nano Banana | needs per-consumer A/B |
| Sidecar lifecycle | port, token, idle unload, crash restart |
| No RGBA | transparent assets need post-process or Gemini |
| Hive screening | warnings only without keys |
| CUDA / ROCm / Windows untested | v1 gate unverified |
| `Ideogram46Pipeline` on MPS unverified | diffusers path not run |
| Upstream packaging | missing `torchvision`; scheduler MPS bug |

---

## 7. Next steps

1. OpenSpec proposal via `plan-proposal`. Name: `add-imagegen-providers`. Include `## Discipline Skills`:
   - `security-hardening` — token, loopback, spawn.
   - `observability-instrumentation` — sidecar.
   - `performance-optimization` — load, idle.
2. Spike on CUDA box (nf4 / fp8).
3. A/B vs Gemini: storyboard + mermaid + region-replace.
4. vLLM magic-prompt server option.
5. Decide upstream patch vs vendored scheduler fix.

---

## 8. Open questions

- Ideogram 4.6 vs Gemini text-rendering parity per language (Hungarian diacritics).
- Sidecar cold-start budget acceptable for interactive use on Mac? (current: 190 s)
- Licence threshold check: "< US$1M annual revenue" applies to which entity?
- Rapidata score mapping + method — independent check needed.

---

## 9. Recommendation

- **Adopt as optional local provider**, not replacement. Gemini stays default.
- Mac: fp8 single-image / interactive only. Batches on CUDA box first.
- Proceed to OpenSpec only after CUDA spike (§7 step 2).
- Out of scope now: bf16 on Mac, nf4 on Mac (unavailable), hosted Ideogram 4.6, remote GPU box.
